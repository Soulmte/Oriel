//! Safe removal of removable media.
//!
//! Locks and dismounts the volume before asking the device to eject, so the
//! cache is flushed and no other process is still writing to it. This is the
//! same sequence Explorer runs behind "弹出".

use std::ffi::c_void;
use std::mem::size_of;
use std::thread::sleep;
use std::time::Duration;

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows::Win32::System::Ioctl::{
    FSCTL_DISMOUNT_VOLUME, FSCTL_LOCK_VOLUME, IOCTL_STORAGE_EJECT_MEDIA,
    IOCTL_STORAGE_MEDIA_REMOVAL, PREVENT_MEDIA_REMOVAL,
};
use windows::Win32::System::IO::DeviceIoControl;

use crate::error::{CoreError, Result};
use crate::paths::wide_path;

/// Explorer and the indexer often hold the volume for a few hundred
/// milliseconds after the user stops touching it, so locking is retried.
const LOCK_ATTEMPTS: usize = 10;
const LOCK_RETRY_DELAY: Duration = Duration::from_millis(150);

/// Accepts `E`, `E:` or `E:\` and returns the drive letter.
fn drive_letter(root: &str) -> Result<char> {
    let text = root.trim().trim_end_matches(['\\', '/']);
    let mut chars = text.chars();
    match (chars.next(), chars.next(), chars.next()) {
        (Some(letter), None, None) if letter.is_ascii_alphabetic() => {
            Ok(letter.to_ascii_uppercase())
        }
        (Some(letter), Some(':'), None) if letter.is_ascii_alphabetic() => {
            Ok(letter.to_ascii_uppercase())
        }
        _ => Err(CoreError::bad_request("INVALID_DRIVE", "驱动器号无效")),
    }
}

/// Ejects the media in a removable drive. Fails without ejecting when another
/// process still holds the volume open.
pub fn eject(root: &str) -> Result<()> {
    let letter = drive_letter(root)?;
    let device = format!("\\\\.\\{letter}:");
    let device_wide = wide_path(&device);

    let handle = unsafe {
        CreateFileW(
            PCWSTR(device_wide.as_ptr()),
            GENERIC_READ.0 | GENERIC_WRITE.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )
    }
    .map_err(|error| CoreError::new(500, "EJECT_FAILED", format!("无法打开 {letter}:：{error}")))?;

    let mut locked = false;
    for attempt in 0..LOCK_ATTEMPTS {
        let result =
            unsafe { DeviceIoControl(handle, FSCTL_LOCK_VOLUME, None, 0, None, 0, None, None) };
        if result.is_ok() {
            locked = true;
            break;
        }
        if attempt + 1 < LOCK_ATTEMPTS {
            sleep(LOCK_RETRY_DELAY);
        }
    }
    if !locked {
        close(handle);
        return Err(CoreError::new(
            409,
            "VOLUME_IN_USE",
            format!("{letter}: 正在被其他程序使用，请关闭占用它的窗口后重试"),
        ));
    }

    // Dismount flushes the cache and invalidates open handles. Some devices
    // eject without it, so a failure here is not fatal on its own.
    let _ = unsafe { DeviceIoControl(handle, FSCTL_DISMOUNT_VOLUME, None, 0, None, 0, None, None) };

    let prevent = PREVENT_MEDIA_REMOVAL {
        PreventMediaRemoval: false,
    };
    let _ = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_MEDIA_REMOVAL,
            Some(&prevent as *const PREVENT_MEDIA_REMOVAL as *const c_void),
            size_of::<PREVENT_MEDIA_REMOVAL>() as u32,
            None,
            0,
            None,
            None,
        )
    };

    let ejected = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_EJECT_MEDIA,
            None,
            0,
            None,
            0,
            None,
            None,
        )
    };
    close(handle);

    ejected.map_err(|error| {
        CoreError::new(500, "EJECT_FAILED", format!("弹出 {letter}: 失败：{error}"))
    })?;
    // The drive list is cached for 30 s; the media is gone now.
    crate::drives::invalidate();
    Ok(())
}

fn close(handle: HANDLE) {
    let _ = unsafe { CloseHandle(handle) };
}

#[cfg(test)]
mod tests {
    use super::drive_letter;

    #[test]
    fn drive_roots_and_letters_are_accepted() {
        assert_eq!(drive_letter("e").unwrap(), 'E');
        assert_eq!(drive_letter("E:").unwrap(), 'E');
        assert_eq!(drive_letter("E:\\").unwrap(), 'E');
        assert_eq!(drive_letter(" f: ").unwrap(), 'F');
    }

    #[test]
    fn paths_that_are_not_drive_roots_are_rejected() {
        assert!(drive_letter("").is_err());
        assert!(drive_letter("E:\\folder").is_err());
        assert!(drive_letter("1:").is_err());
        assert!(drive_letter("EF:").is_err());
    }
}

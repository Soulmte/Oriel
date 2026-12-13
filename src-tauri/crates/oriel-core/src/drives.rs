use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::Storage::FileSystem::{
    GetCompressedFileSizeW, GetDiskFreeSpaceExW, GetDriveTypeW, GetFileAttributesW,
    GetLogicalDrives, GetVolumeInformationW, SetVolumeLabelW,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
    KEY_READ, KEY_WOW64_64KEY, REG_VALUE_TYPE,
};

use crate::error::{CoreError, Result};
use crate::paths::{root_of, wide_path};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub path: String,
    pub name: String,
    pub label: String,
    pub total: u64,
    pub free: u64,
    pub used: u64,
    pub kind: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveDetails {
    #[serde(flatten)]
    pub drive: Drive,
    pub filesystem: String,
    pub volume_serial: String,
    pub max_component: u32,
}

const CACHE_TTL: Duration = Duration::from_secs(30);

static CACHE: Mutex<Option<(Instant, Vec<Drive>)>> = Mutex::new(None);

/// Drops the cached list after a mount, unmount or eject so the next read is
/// the real state instead of a 30-second-old snapshot.
pub fn invalidate() {
    if let Ok(mut guard) = CACHE.lock() {
        *guard = None;
    }
}

/// Whether the root is a local fixed drive. Only these are indexed; removable
/// and network drives keep using the live walker.
pub fn is_fixed(root: &str) -> bool {
    drive_kind(root) == "fixed"
}

fn drive_kind(root: &str) -> &'static str {
    let wide = wide_path(root);
    // GetDriveTypeW codes: 2 removable, 3 fixed, 4 network (DRIVE_* live in
    // the WindowsProgramming module, which is not worth an extra feature).
    let kind = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
    match kind {
        3 => "fixed",
        2 => "removable",
        4 => "network",
        _ => "unknown",
    }
}

fn drive_label(root: &str, name: &str) -> String {
    let wide = wide_path(root);
    let mut buffer = [0u16; 256];
    let result = unsafe {
        GetVolumeInformationW(
            PCWSTR(wide.as_ptr()),
            Some(&mut buffer),
            None,
            None,
            None,
            None,
        )
    };
    if result.is_ok() {
        let length = buffer.iter().position(|value| *value == 0).unwrap_or(0);
        if length > 0 {
            return String::from_utf16_lossy(&buffer[..length]);
        }
    }
    if name.to_ascii_uppercase().starts_with('C') {
        "Windows".to_string()
    } else {
        "本地磁盘".to_string()
    }
}

fn wide_to_string(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

/// File-system name, serial and maximum component length of a volume. Network
/// and WSL roots answer this too; a failure leaves the fields empty rather than
/// turning the details sheet into an error.
fn volume_information(root: &str) -> (String, String, u32) {
    let wide = wide_path(root);
    let mut name = [0u16; 256];
    let mut filesystem = [0u16; 64];
    let mut serial = 0u32;
    let mut max_component = 0u32;
    let result = unsafe {
        GetVolumeInformationW(
            PCWSTR(wide.as_ptr()),
            Some(&mut name),
            Some(&mut serial),
            Some(&mut max_component),
            None,
            Some(&mut filesystem),
        )
    };
    if result.is_err() {
        return (String::new(), String::new(), 0);
    }
    (
        wide_to_string(&filesystem),
        format!(
            "{:04X}-{:04X}",
            (serial >> 16) & 0xFFFF,
            serial & 0xFFFF
        ),
        max_component,
    )
}

/// Basic identity of one volume plus its file-system fields. Hardware details
/// (vendor, model, bus) come from the service layer, which owns the WMI call.
pub fn details(path: &str) -> Result<DriveDetails> {
    let root = root_of(path);
    let drive = list(false)
        .into_iter()
        .find(|drive| drive.path.eq_ignore_ascii_case(&root))
        .ok_or_else(|| CoreError::not_found("找不到该磁盘，它可能已被拔出"))?;
    let (filesystem, volume_serial, max_component) = volume_information(&drive.path);
    Ok(DriveDetails {
        drive,
        filesystem,
        volume_serial,
        max_component,
    })
}

/// Renames a local volume label. Only fixed and removable volumes expose one;
/// network shares and WSL roots report their label from the server instead.
pub fn set_label(path: &str, label: &str) -> Result<()> {
    let root = root_of(path);
    let drive = list(false)
        .into_iter()
        .find(|drive| drive.path.eq_ignore_ascii_case(&root))
        .ok_or_else(|| CoreError::not_found("找不到该磁盘，它可能已被拔出"))?;
    if drive.kind != "fixed" && drive.kind != "removable" {
        return Err(CoreError::forbidden(
            "UNSUPPORTED_VOLUME",
            "网络磁盘和 WSL 发行版不支持重命名卷标",
        ));
    }

    let cleaned = label.trim();
    if cleaned.chars().count() > 32 {
        return Err(CoreError::bad_request("INVALID_LABEL", "卷标最多 32 个字符"));
    }
    if cleaned
        .chars()
        .any(|c| c.is_control() || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
    {
        return Err(CoreError::bad_request(
            "INVALID_LABEL",
            "卷标不能包含 \\ / : * ? \" < > |",
        ));
    }

    let wide_root = wide_path(&drive.path);
    let wide_label = wide_path(cleaned);
    let renamed = unsafe {
        SetVolumeLabelW(PCWSTR(wide_root.as_ptr()), PCWSTR(wide_label.as_ptr()))
    };
    if let Err(error) = renamed {
        let code = error.code().0 as u32;
        let message = if code & 0xFFFF == 5 {
            "没有修改卷标的权限，请以管理员身份运行 Oriel 后再试".to_string()
        } else {
            format!("无法重命名卷标：{error}")
        };
        return Err(CoreError::forbidden("VOLUME_LABEL_FAILED", message));
    }
    invalidate();
    Ok(())
}

fn drive_space(root: &str) -> (u64, u64) {    let wide = wide_path(root);
    let mut free_to_caller = 0u64;
    let mut total = 0u64;
    let mut free = 0u64;
    let result = unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(wide.as_ptr()),
            Some(&mut free_to_caller),
            Some(&mut total),
            Some(&mut free),
        )
    };
    if result.is_ok() {
        (total, free)
    } else {
        (0, 0)
    }
}

/// Whether the volume still answers. A USB stick that was pulled keeps its
/// drive letter until Windows tears the volume down, but any access fails.
fn volume_ready(root: &str) -> bool {
    let wide = wide_path(root);
    unsafe { GetFileAttributesW(PCWSTR(wide.as_ptr())) != u32::MAX }
}

pub fn list(force: bool) -> Vec<Drive> {
    if !force {
        if let Ok(guard) = CACHE.lock() {
            if let Some((at, drives)) = guard.as_ref() {
                if at.elapsed() < CACHE_TTL {
                    return drives.clone();
                }
            }
        }
    }

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for index in 0..26u32 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = (b'A' + index as u8) as char;
        let root = format!("{letter}:\\");
        let name = format!("{letter}:");
        let kind = drive_kind(&root);
        // A pulled USB stick keeps its drive letter until Windows tears the
        // volume down (or forever, if a process still holds a handle), but it
        // stops answering. Listing it would leave a ghost row that cannot be
        // opened; the hot-plug poll brings it back when it is reinserted.
        if (kind == "removable" || kind == "unknown") && !volume_ready(&root) {
            continue;
        }
        let (total, free) = drive_space(&root);
        // A mapped drive's own volume label is often empty; the UNC target is
        // what tells the user which server a letter points at.
        let label = if kind == "network" {
            crate::network::remote_name(&name).unwrap_or_else(|| drive_label(&root, &name))
        } else {
            drive_label(&root, &name)
        };
        drives.push(Drive {
            path: root,
            label,
            name,
            total,
            free,
            used: total.saturating_sub(free),
            kind,
        });
    }

    // WSL distros are local volumes to the user; list them beside the disks so
    // the sidebar and home page treat them the same way. Their capacity is the
    // host volume that holds the virtual disk, not WSL's default 1 TB ceiling.
    for distro in wsl_distributions() {
        let root = wsl_root(&distro.name);
        let host_root = root_of(&distro.base_path);
        let (mut total, mut free) = drive_space(&host_root);
        if total == 0 {
            (total, free) = drive_space(&root);
        }
        // WSL has no fixed partition: its footprint is the virtual disk file,
        // while the capacity is the host volume that holds it.
        let used = wsl_disk_usage(&distro.base_path).unwrap_or_else(|| total.saturating_sub(free));
        drives.push(Drive {
            path: root,
            name: distro.name,
            label: "WSL".to_string(),
            total,
            free,
            used,
            kind: "wsl",
        });
    }

    drives.sort_by(|a, b| a.path.cmp(&b.path));

    if let Ok(mut guard) = CACHE.lock() {
        *guard = Some((Instant::now(), drives.clone()));
    }
    drives
}

/// Longest matching drive prefix, used to widen a search to its volume.
pub fn drive_for_path(target: &str) -> Option<String> {
    list(false)
        .into_iter()
        .filter(|drive| {
            target
                .to_ascii_lowercase()
                .starts_with(&drive.path.to_ascii_lowercase())
        })
        .max_by_key(|drive| drive.path.len())
        .map(|drive| drive.path)
}

/// The `\\wsl.localhost\<distro>\` root Windows exposes for a WSL distro.
fn wsl_root(distro: &str) -> String {
    format!("\\\\wsl.localhost\\{distro}\\")
}

/// The on-disk size of a WSL2 distro's `ext4.vhdx`. WSL1 distributions have
/// no such file; the caller falls back to the host volume's usage. Reading the
/// allocated size (not the file length) keeps a sparse 1 TB virtual disk from
/// being reported as 1 TB of used space.
fn wsl_disk_usage(base_path: &str) -> Option<u64> {
    if base_path.is_empty() {
        return None;
    }
    let vhdx = std::path::Path::new(base_path).join("ext4.vhdx");
    let wide = wide_path(&vhdx.to_string_lossy());
    let mut high = 0u32;
    let low = unsafe { GetCompressedFileSizeW(PCWSTR(wide.as_ptr()), Some(&mut high)) };
    if low == 0xFFFF_FFFF {
        return None;
    }
    Some(((high as u64) << 32) | low as u64)
}

/// A registered distro and the folder that holds its virtual disk.
struct WslDistro {
    name: String,
    base_path: String,
}

/// Distros registered for this user. Reading the registry avoids starting WSL
/// just to list it; `BasePath` lets the caller report the host volume's real
/// capacity instead of WSL's virtual 1 TB ceiling.
fn wsl_distributions() -> Vec<WslDistro> {
    let mut distros = Vec::new();
    let subkey = wide_path(WSL_LXSS_KEY);
    let mut root = HKEY::default();
    let opened = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            None,
            KEY_READ | KEY_WOW64_64KEY,
            &mut root,
        )
    };
    if opened != ERROR_SUCCESS {
        return distros;
    }

    let mut index = 0u32;
    loop {
        let mut name = [0u16; 256];
        let mut length = name.len() as u32;
        let status = unsafe {
            RegEnumKeyExW(
                root,
                index,
                Some(PWSTR(name.as_mut_ptr())),
                &mut length,
                None,
                None,
                None,
                None,
            )
        };
        if status != ERROR_SUCCESS {
            break;
        }
        let guid = String::from_utf16_lossy(&name[..length as usize]);
        if let Some(distro) = read_registry_string(&guid, "DistributionName") {
            let base_path = read_registry_string(&guid, "BasePath").unwrap_or_default();
            distros.push(WslDistro {
                name: distro,
                base_path,
            });
        }
        index += 1;
    }

    unsafe {
        let _ = RegCloseKey(root);
    }
    distros
}

/// Reads a `REG_SZ` value from `Lxss\<guid>`. The registry is the source of
/// truth for installed distros, including ones WSL has not started yet.
fn read_registry_string(subkey: &str, name: &str) -> Option<String> {
    let path = wide_path(&format!("{WSL_LXSS_KEY}\\{subkey}"));
    let mut key = HKEY::default();
    let opened = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(path.as_ptr()),
            None,
            KEY_READ | KEY_WOW64_64KEY,
            &mut key,
        )
    };
    if opened != ERROR_SUCCESS {
        return None;
    }

    let value = wide_path(name);
    let mut kind = REG_VALUE_TYPE(0);
    let mut size = 0u32;
    let queried = unsafe {
        RegQueryValueExW(
            key,
            PCWSTR(value.as_ptr()),
            None,
            Some(&mut kind),
            None,
            Some(&mut size),
        )
    };
    if queried != ERROR_SUCCESS || size == 0 || size > 64 * 1024 {
        unsafe {
            let _ = RegCloseKey(key);
        }
        return None;
    }

    let mut buffer = vec![0u8; size as usize];
    let queried = unsafe {
        RegQueryValueExW(
            key,
            PCWSTR(value.as_ptr()),
            None,
            Some(&mut kind),
            Some(buffer.as_mut_ptr()),
            Some(&mut size),
        )
    };
    unsafe {
        let _ = RegCloseKey(key);
    }
    if queried != ERROR_SUCCESS {
        return None;
    }

    let units: Vec<u16> = buffer
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    let end = units
        .iter()
        .position(|value| *value == 0)
        .unwrap_or(units.len());
    let name = String::from_utf16_lossy(&units[..end]).trim().to_string();
    (!name.is_empty()).then_some(name)
}

const WSL_LXSS_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Lxss";

#[cfg(test)]
mod tests {
    use super::wsl_root;

    #[test]
    fn a_distro_root_is_the_wsl_localhost_share() {
        assert_eq!(wsl_root("Ubuntu"), r"\\wsl.localhost\Ubuntu\");
    }
}

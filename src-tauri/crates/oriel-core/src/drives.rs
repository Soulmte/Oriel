use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::Storage::FileSystem::{
    GetCompressedFileSizeW, GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    GetVolumeInformationW,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
    KEY_READ, KEY_WOW64_64KEY, REG_VALUE_TYPE,
};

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

const CACHE_TTL: Duration = Duration::from_secs(30);

static CACHE: Mutex<Option<(Instant, Vec<Drive>)>> = Mutex::new(None);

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

fn drive_space(root: &str) -> (u64, u64) {
    let wide = wide_path(root);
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
        let (total, free) = drive_space(&root);
        let label = drive_label(&root, &name);
        let kind = drive_kind(&root);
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

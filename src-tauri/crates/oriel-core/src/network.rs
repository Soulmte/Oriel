//! Windows network locations: mapped drives, SMB credentials and browsing.
//!
//! Everything goes through the WNet API in `mpr.dll`, so credentials are
//! handled by Windows (and can be persisted in the Credential Manager by the
//! user's own choice) instead of being stored by Oriel.

use std::ffi::c_void;

use serde::Serialize;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{
    ERROR_MORE_DATA, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS, HANDLE, WIN32_ERROR,
};
use windows::Win32::NetworkManagement::WNet::{
    WNetAddConnection2W, WNetCancelConnection2W, WNetCloseEnum, WNetEnumResourceW,
    WNetGetConnectionW, WNetOpenEnumW, CONNECT_TEMPORARY, CONNECT_UPDATE_PROFILE, NETRESOURCEW,
    NET_CONNECT_FLAGS, NET_RESOURCE_SCOPE, RESOURCEUSAGE_CONTAINER, RESOURCEUSAGE_NONE,
    RESOURCE_CONNECTED, RESOURCE_GLOBALNET, RESOURCETYPE_DISK,
};

use crate::error::{CoreError, Result};

/// One drive letter redirected to a remote share.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConnection {
    /// `Z:` for mapped drives, empty for a bare UNC connection.
    pub local: String,
    /// `\\server\share`.
    pub remote: String,
}

/// One node of the network neighbourhood tree.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkNode {
    /// Friendly name (`WORKGROUP`, the server's comment, the share name).
    pub name: String,
    /// `\\server` or `\\server\share`.
    pub remote: String,
    /// `container` while it can be expanded, `share` when it is a leaf.
    pub kind: &'static str,
    pub children: Vec<NetworkNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkTree {
    pub nodes: Vec<NetworkNode>,
    /// True when the walk hit its depth or node budget.
    pub truncated: bool,
}

/// A whole domain can hold thousands of servers and a dead one can stall an
/// enumeration, so the tree stops early instead of hanging the request.
const MAX_NODES: usize = 400;
const MAX_DEPTH: usize = 3;
/// NETRESOURCEW is 8-byte aligned; a `u64` buffer guarantees that.
const BUFFER_WORDS: usize = 2048;

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Reads a NUL-terminated string owned by Windows.
unsafe fn pwstr_text(value: PWSTR) -> String {
    if value.is_null() {
        return String::new();
    }
    let mut length = 0usize;
    while *value.0.add(length) != 0 {
        length += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(value.0, length))
}

/// Handle returned by WNetOpenEnum; always closed, including on early return.
struct EnumHandle(HANDLE);

impl Drop for EnumHandle {
    fn drop(&mut self) {
        unsafe {
            let _ = WNetCloseEnum(self.0);
        }
    }
}

fn open_enum(
    scope: NET_RESOURCE_SCOPE,
    parent: Option<&NETRESOURCEW>,
    container: bool,
) -> Result<EnumHandle> {
    let usage = if container {
        RESOURCEUSAGE_CONTAINER
    } else {
        RESOURCEUSAGE_NONE
    };
    let mut handle = HANDLE::default();
    let result = unsafe {
        WNetOpenEnumW(
            scope,
            RESOURCETYPE_DISK,
            usage,
            parent.map(|resource| resource as *const NETRESOURCEW),
            &mut handle,
        )
    };
    if result != ERROR_SUCCESS {
        return Err(network_error(result));
    }
    Ok(EnumHandle(handle))
}

/// Streams every NETRESOURCEW the enumerator returns. The structs hold
/// pointers into the enumeration buffer, so they are only valid during the
/// callback - that is why this is a callback and not a returned Vec.
fn for_each_resource<F: FnMut(&[NETRESOURCEW])>(handle: &EnumHandle, mut callback: F) {
    // The buffer has to outlive every NETRESOURCEW handed to the callback.
    let mut buffer = vec![0u64; BUFFER_WORDS];
    loop {
        let mut count = u32::MAX;
        let mut size = (buffer.len() * std::mem::size_of::<u64>()) as u32;
        let result = unsafe {
            WNetEnumResourceW(
                handle.0,
                &mut count,
                buffer.as_mut_ptr() as *mut c_void,
                &mut size,
            )
        };
        if result == ERROR_NO_MORE_ITEMS {
            break;
        }
        if result != ERROR_SUCCESS && result != ERROR_MORE_DATA {
            break;
        }
        if count == 0 || count == u32::MAX {
            break;
        }
        let items = unsafe {
            std::slice::from_raw_parts(
                buffer.as_ptr() as *const NETRESOURCEW,
                count as usize,
            )
        };
        callback(items);
        // ERROR_SUCCESS only means this buffer fit; more entries may follow.
    }
}

/// Active network connections, one row per redirected drive letter.
pub fn connections() -> Vec<NetworkConnection> {
    let mut out = Vec::new();
    let Ok(handle) = open_enum(RESOURCE_CONNECTED, None, false) else {
        return out;
    };
    for_each_resource(&handle, |items| {
        for item in items {
            let local = unsafe { pwstr_text(item.lpLocalName) };
            let remote = unsafe { pwstr_text(item.lpRemoteName) };
            if local.is_empty() && remote.is_empty() {
                continue;
            }
            out.push(NetworkConnection { local, remote });
        }
    });
    out
}

/// Remote share behind a local drive letter, e.g. `Z:` -> `\\nas\media`.
pub fn remote_name(local: &str) -> Option<String> {
    let local_wide = wide(local);
    let mut buffer = [0u16; 512];
    let mut length = buffer.len() as u32;
    let result = unsafe {
        WNetGetConnectionW(
            PCWSTR(local_wide.as_ptr()),
            Some(PWSTR(buffer.as_mut_ptr())),
            &mut length,
        )
    };
    if result != ERROR_SUCCESS {
        return None;
    }
    let end = buffer.iter().position(|value| *value == 0).unwrap_or(0);
    let remote = String::from_utf16_lossy(&buffer[..end]);
    (!remote.is_empty()).then_some(remote)
}

/// Accepts `z`, `Z:` or `Z:\` and returns the canonical `Z:`.
fn normalize_local(value: &str) -> Result<String> {
    let text = value.trim().trim_end_matches('\\');
    let text = text.strip_suffix(':').unwrap_or(text).trim();
    let mut chars = text.chars();
    match (chars.next(), chars.next()) {
        (Some(letter), None) if letter.is_ascii_alphabetic() => {
            Ok(format!("{}:", letter.to_ascii_uppercase()))
        }
        _ => Err(CoreError::bad_request(
            "INVALID_DRIVE",
            "驱动器号应形如 Z:",
        )),
    }
}

fn validate_remote(remote: &str) -> Result<String> {
    let text = remote.trim().trim_end_matches('\\');
    if !text.starts_with("\\\\") || text.len() <= 2 {
        return Err(CoreError::bad_request(
            "INVALID_REMOTE",
            r"服务器地址应以 \\ 开头，例如 \\192.168.1.10\共享",
        ));
    }
    if text.chars().any(char::is_control) {
        return Err(CoreError::bad_request(
            "INVALID_REMOTE",
            "服务器地址包含非法字符",
        ));
    }
    Ok(text.to_string())
}

/// Maps (or just authenticates to) an SMB share.
///
/// `persist` keeps the mapping in the user profile so it comes back after a
/// logon; otherwise it lives until logoff. The password is only handed to
/// Windows for this call and is never written anywhere by Oriel.
pub fn connect(
    remote: &str,
    local: Option<&str>,
    username: Option<&str>,
    password: Option<&str>,
    persist: bool,
) -> Result<NetworkConnection> {
    let remote = validate_remote(remote)?;
    let local = match local.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => Some(normalize_local(value)?),
        None => None,
    };

    // The NETRESOURCEW only holds pointers: every buffer must outlive the call.
    let remote_wide = wide(&remote);
    let local_wide = local.as_ref().map(|value| wide(value));
    let username_wide = username.map(|value| wide(value.trim()));
    let password_wide = password.map(wide);

    let resource = NETRESOURCEW {
        dwScope: NET_RESOURCE_SCOPE(0),
        dwType: RESOURCETYPE_DISK,
        dwDisplayType: 0,
        dwUsage: 0,
        lpLocalName: local_wide
            .as_ref()
            .map(|value| PWSTR(value.as_ptr() as *mut u16))
            .unwrap_or(PWSTR::null()),
        lpRemoteName: PWSTR(remote_wide.as_ptr() as *mut u16),
        lpComment: PWSTR::null(),
        lpProvider: PWSTR::null(),
    };

    let flags = if persist {
        CONNECT_UPDATE_PROFILE
    } else {
        CONNECT_TEMPORARY
    };
    let result = unsafe {
        WNetAddConnection2W(
            &resource,
            password_wide
                .as_ref()
                .map(|value| PCWSTR(value.as_ptr()))
                .unwrap_or(PCWSTR::null()),
            username_wide
                .as_ref()
                .map(|value| PCWSTR(value.as_ptr()))
                .unwrap_or(PCWSTR::null()),
            flags,
        )
    };
    if result != ERROR_SUCCESS {
        return Err(network_error(result));
    }

    crate::drives::invalidate();
    Ok(NetworkConnection {
        local: local.unwrap_or_default(),
        remote,
    })
}

/// Drops a mapped connection. `force` ignores open files, at the risk of the
/// caller losing unsaved data, so the UI only passes it after a warning.
pub fn disconnect(local: &str, force: bool) -> Result<()> {
    let local = normalize_local(local)?;
    let local_wide = wide(&local);
    let result = unsafe {
        WNetCancelConnection2W(PCWSTR(local_wide.as_ptr()), NET_CONNECT_FLAGS(0), force)
    };
    // 2250: the connection does not exist. Disconnecting twice is not an error.
    if result == ERROR_SUCCESS || result.0 == 2250 {
        crate::drives::invalidate();
        return Ok(());
    }
    Err(network_error(result))
}

/// Walks the network neighbourhood once, bounded by depth and node count.
pub fn browse() -> NetworkTree {
    let mut budget = MAX_NODES;
    let nodes = walk(None, 0, &mut budget);
    NetworkTree {
        nodes,
        truncated: budget == 0,
    }
}

fn walk(
    parent: Option<&NETRESOURCEW>,
    depth: usize,
    budget: &mut usize,
) -> Vec<NetworkNode> {
    if depth > MAX_DEPTH || *budget == 0 {
        return Vec::new();
    }
    let Ok(handle) = open_enum(RESOURCE_GLOBALNET, parent, parent.is_some()) else {
        return Vec::new();
    };
    let mut nodes = Vec::new();
    for_each_resource(&handle, |items| {
        for item in items {
            if *budget == 0 {
                break;
            }
            *budget -= 1;
            let remote = unsafe { pwstr_text(item.lpRemoteName) };
            if remote.is_empty() {
                continue;
            }
            let comment = unsafe { pwstr_text(item.lpComment) };
            let container = (item.dwUsage & RESOURCEUSAGE_CONTAINER.0) != 0;
            let children = if container && depth < MAX_DEPTH {
                walk(Some(item), depth + 1, budget)
            } else {
                Vec::new()
            };
            nodes.push(NetworkNode {
                name: if comment.is_empty() {
                    remote.clone()
                } else {
                    comment
                },
                remote,
                kind: if container { "container" } else { "share" },
                children,
            });
        }
    });
    nodes
}

fn network_error(result: WIN32_ERROR) -> CoreError {
    let code = result.0;
    let message = match code {
        5 => "拒绝访问：服务器不允许当前账户连接".to_string(),
        53 => "找不到网络路径，请检查地址和网络".to_string(),
        67 => "找不到网络名，请检查共享名称".to_string(),
        85 => "本地驱动器号已被占用".to_string(),
        86 => "用户名或密码不正确".to_string(),
        1219 => "已有其他凭据连接到此服务器，请先断开旧连接".to_string(),
        1326 => "登录失败：用户名或密码错误".to_string(),
        1327 => "账户限制：不能使用空密码".to_string(),
        1385 => "该账户没有从网络登录的权限".to_string(),
        2202 => "用户名无效".to_string(),
        2250 => "网络连接不存在".to_string(),
        2255 => "网络连接被系统策略阻止".to_string(),
        _ => format!("网络操作失败（错误 {code}）"),
    };
    CoreError::new(502, "NETWORK_ERROR", message)
}

#[cfg(test)]
mod tests {
    use super::normalize_local;

    #[test]
    fn drive_letters_normalize_to_uppercase_colon() {
        assert_eq!(normalize_local("z").unwrap(), "Z:");
        assert_eq!(normalize_local("d:").unwrap(), "D:");
        assert_eq!(normalize_local(" E:\\ ").unwrap(), "E:");
    }

    #[test]
    fn invalid_drive_letters_are_rejected() {
        assert!(normalize_local("").is_err());
        assert!(normalize_local("ZZ").is_err());
        assert!(normalize_local("1:").is_err());
    }
}

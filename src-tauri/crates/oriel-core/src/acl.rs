//! Access-control information and the small set of ACL edits the properties
//! sheet exposes: grant, remove, and take ownership.
//!
//! Reading uses the Win32 security APIs so trustee names stay independent of
//! the display language. Edits go through the system `icacls` / `takeown`
//! tools, which already know how to merge inherited and explicit ACEs.

use crate::wide;
use std::ffi::c_void;
use std::mem::size_of;
use std::process::Command;

use serde::Serialize;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{LocalFree, ERROR_ACCESS_DENIED, ERROR_SUCCESS, HLOCAL};
use windows::Win32::Globalization::{MultiByteToWideChar, MULTI_BYTE_TO_WIDE_CHAR_FLAGS};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, GetNamedSecurityInfoW, SE_FILE_OBJECT,
};
use windows::Win32::Security::{
    AclSizeInformation, GetAce, GetAclInformation, LookupAccountSidW, ACL_SIZE_INFORMATION,
    DACL_SECURITY_INFORMATION, GROUP_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION,
    PSECURITY_DESCRIPTOR, PSID, SID_NAME_USE,
};
use windows::Win32::System::WindowsProgramming::GetUserNameW;
use windows::Win32::UI::Shell::IsUserAnAdmin;

use crate::error::{CoreError, Result};

// ACE types: a plain allow (0) or deny (1) entry. Object ACEs are rare for
// files and carry a different layout, so they are skipped.
const ACE_TYPE_ALLOWED: u8 = 0;
const ACE_TYPE_DENIED: u8 = 1;
/// ACE_HEADER is 4 bytes, then the access mask, then the SID starts.
const ACE_SID_OFFSET: usize = 8;
const ACE_FLAG_INHERITED: u8 = 0x10;
const ACE_FLAG_INHERIT_ONLY: u8 = 0x08;

const GENERIC_ALL: u32 = 0x1000_0000;
const GENERIC_EXECUTE: u32 = 0x2000_0000;
const GENERIC_WRITE: u32 = 0x4000_0000;
const GENERIC_READ: u32 = 0x8000_0000;

const FILE_ALL_ACCESS: u32 = 0x001F_01FF;
const FILE_MODIFY: u32 = 0x0013_01BF;
const FILE_READ_EXECUTE: u32 = 0x0012_00A9;
const FILE_READ: u32 = 0x0012_0089;
const FILE_WRITE: u32 = 0x0012_0116;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AclEntry {
    pub trustee: String,
    pub allow: bool,
    pub rights: String,
    pub mask: u32,
    pub inherited: bool,
    /// Applies only to child objects (folders); it does not grant access here.
    pub inherit_only: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AclInfo {
    pub owner: String,
    pub group: String,
    pub elevated: bool,
    pub current_user: String,
    pub directory: bool,
    pub entries: Vec<AclEntry>,
}

pub fn elevated() -> bool {
    unsafe { IsUserAnAdmin().as_bool() }
}

/// The account this service runs as; `icacls` and the UI both use it.
pub fn current_user() -> String {
    let mut buffer = [0u16; 512];
    let mut length = buffer.len() as u32;
    if unsafe { GetUserNameW(Some(PWSTR(buffer.as_mut_ptr())), &mut length) }.is_err() {
        return String::new();
    }
    let end = buffer
        .iter()
        .position(|value| *value == 0)
        .unwrap_or_else(|| (length as usize).min(buffer.len()));
    String::from_utf16_lossy(&buffer[..end])
}

fn sid_string(sid: PSID) -> String {
    if sid.is_invalid() {
        return String::new();
    }
    let mut raw = PWSTR::null();
    if unsafe { ConvertSidToStringSidW(sid, &mut raw) }.is_ok() && !raw.is_null() {
        let text = unsafe { raw.to_string() }.unwrap_or_default();
        unsafe {
            LocalFree(Some(HLOCAL(raw.0 as *mut c_void)));
        }
        text
    } else {
        String::new()
    }
}

fn trustee_name(sid: PSID) -> String {
    if sid.is_invalid() {
        return String::new();
    }
    let mut name = [0u16; 512];
    let mut name_length = name.len() as u32;
    let mut domain = [0u16; 512];
    let mut domain_length = domain.len() as u32;
    let mut kind = SID_NAME_USE::default();
    let looked = unsafe {
        LookupAccountSidW(
            PCWSTR::null(),
            sid,
            Some(PWSTR(name.as_mut_ptr())),
            &mut name_length,
            Some(PWSTR(domain.as_mut_ptr())),
            &mut domain_length,
            &mut kind,
        )
    };
    if looked.is_ok() {
        let name = String::from_utf16_lossy(&name[..name_length as usize]);
        let domain = String::from_utf16_lossy(&domain[..domain_length as usize]);
        if domain.is_empty() {
            return name;
        }
        return format!("{domain}\\{name}");
    }
    // Unresolvable SIDs still identify the entry precisely.
    sid_string(sid)
}

fn rights_label(mask: u32) -> String {
    match mask {
        FILE_ALL_ACCESS => "完全控制".to_string(),
        FILE_MODIFY => "修改".to_string(),
        FILE_READ_EXECUTE => "读取和执行".to_string(),
        FILE_READ => "读取".to_string(),
        FILE_WRITE => "写入".to_string(),
        other if other & GENERIC_ALL != 0 => "完全控制".to_string(),
        other if (other & (GENERIC_READ | GENERIC_EXECUTE)) == (GENERIC_READ | GENERIC_EXECUTE) => {
            "读取和执行".to_string()
        }
        other if other & GENERIC_READ != 0 => "读取".to_string(),
        other if other & GENERIC_WRITE != 0 => "写入".to_string(),
        other if other & GENERIC_EXECUTE != 0 => "执行".to_string(),
        other => format!("0x{other:08X}"),
    }
}

fn read_entries(dacl: *mut windows::Win32::Security::ACL) -> Vec<AclEntry> {
    let mut entries = Vec::new();
    if dacl.is_null() {
        return entries;
    }
    let mut size = ACL_SIZE_INFORMATION::default();
    let loaded = unsafe {
        GetAclInformation(
            dacl,
            &mut size as *mut _ as *mut c_void,
            size_of::<ACL_SIZE_INFORMATION>() as u32,
            AclSizeInformation,
        )
    };
    if loaded.is_err() {
        return entries;
    }
    for index in 0..size.AceCount {
        let mut ace: *mut c_void = std::ptr::null_mut();
        if unsafe { GetAce(dacl, index, &mut ace) }.is_err() || ace.is_null() {
            continue;
        }
        let header = unsafe { &*(ace as *const windows::Win32::Security::ACE_HEADER) };
        if header.AceType != ACE_TYPE_ALLOWED && header.AceType != ACE_TYPE_DENIED {
            continue;
        }
        // Both ACE layouts put the mask right after the header and the SID
        // immediately after the mask.
        let mask = unsafe { *((ace as *const u8).add(4) as *const u32) };
        let sid = PSID(unsafe { (ace as *mut u8).add(ACE_SID_OFFSET) as *mut c_void });
        entries.push(AclEntry {
            trustee: trustee_name(sid),
            allow: header.AceType == ACE_TYPE_ALLOWED,
            rights: rights_label(mask),
            mask,
            inherited: header.AceFlags & ACE_FLAG_INHERITED != 0,
            inherit_only: header.AceFlags & ACE_FLAG_INHERIT_ONLY != 0,
        });
    }
    entries
}

/// Check for explicit permissions on this directory without resolving account names.
/// This describes the ACL, not the user's effective access.
pub fn has_custom_permissions(path: &str) -> bool {
    let target = crate::paths::wide_path(path);
    let mut dacl = std::ptr::null_mut();
    let mut descriptor = PSECURITY_DESCRIPTOR::default();
    let status = unsafe {
        GetNamedSecurityInfoW(
            PCWSTR(target.as_ptr()),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION,
            None,
            None,
            Some(&mut dacl),
            None,
            &mut descriptor,
        )
    };
    if status != ERROR_SUCCESS {
        return false;
    }
    // The descriptor owns the ACL and its entries until LocalFree below.
    let custom = !dacl.is_null()
        && (0..unsafe { (*dacl).AceCount } as u32).any(|index| {
            let mut ace = std::ptr::null_mut();
            if unsafe { GetAce(dacl, index, &mut ace) }.is_err() || ace.is_null() {
                return false;
            }
            let header = unsafe { &*ace.cast::<windows::Win32::Security::ACE_HEADER>() };
            header.AceFlags & (ACE_FLAG_INHERITED | ACE_FLAG_INHERIT_ONLY) == 0
        });
    unsafe {
        LocalFree(Some(HLOCAL(descriptor.0)));
    }
    custom
}

pub fn info(path: &str) -> Result<AclInfo> {
    let target = wide(path);
    let mut owner = PSID::default();
    let mut group = PSID::default();
    let mut dacl: *mut windows::Win32::Security::ACL = std::ptr::null_mut();
    let mut descriptor = PSECURITY_DESCRIPTOR::default();
    let status = unsafe {
        GetNamedSecurityInfoW(
            PCWSTR(target.as_ptr()),
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | GROUP_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            Some(&mut owner),
            Some(&mut group),
            Some(&mut dacl),
            None,
            &mut descriptor,
        )
    };
    if status != ERROR_SUCCESS {
        return Err(if status == ERROR_ACCESS_DENIED {
            CoreError::new(
                403,
                "PERMISSION_DENIED",
                format!("没有权限读取“{path}”的权限设置"),
            )
        } else {
            CoreError::internal(format!("读取权限设置失败（Windows 错误 {}）", status.0))
        });
    }

    let result = AclInfo {
        owner: trustee_name(owner),
        group: trustee_name(group),
        elevated: elevated(),
        current_user: current_user(),
        directory: std::fs::metadata(path)
            .map(|value| value.is_dir())
            .unwrap_or(false),
        entries: read_entries(dacl),
    };
    unsafe {
        LocalFree(Some(HLOCAL(descriptor.0)));
    }
    Ok(result)
}

/// Decode console output. `icacls` / `takeown` write in the OEM code page,
/// which is GBK on Chinese Windows and would turn into mojibake as UTF-8.
fn decode_oem(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let flags = MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0);
    let size = unsafe { MultiByteToWideChar(1, flags, bytes, None) };
    if size <= 0 {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut buffer = vec![0u16; size as usize];
    let written = unsafe { MultiByteToWideChar(1, flags, bytes, Some(&mut buffer)) };
    if written <= 0 {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    String::from_utf16_lossy(&buffer[..written as usize])
}

/// Runs a system tool without flashing a console window.
fn run(program: &str, args: &[String]) -> Result<()> {
    use std::os::windows::process::CommandExt;
    let output = Command::new(program)
        .args(args)
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|error| CoreError::internal(format!("无法运行 {program}：{error}")))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = decode_oem(&output.stderr).trim().to_string();
    let stdout = decode_oem(&output.stdout).trim().to_string();
    let detail = if stderr.is_empty() { stdout } else { stderr };
    let code = output.status.code().unwrap_or(1);
    // 1332: the account name has no SID mapping. Telling the user to elevate
    // would be wrong here; the name itself is the problem.
    if code == 1332 {
        return Err(CoreError::bad_request(
            "UNKNOWN_ACCOUNT",
            "找不到这个账户，请检查名称是否正确",
        ));
    }
    if !elevated() {
        return Err(CoreError::new(
            403,
            "PERMISSION_DENIED",
            format!(
                "需要管理员权限才能完成这个操作。{}",
                if detail.is_empty() {
                    String::new()
                } else {
                    detail
                }
            ),
        ));
    }
    Err(CoreError::bad_request(
        "ACL_FAILED",
        if detail.is_empty() {
            "系统没有应用这次权限修改".to_string()
        } else {
            detail
        },
    ))
}

fn is_directory(path: &str) -> Result<bool> {
    Ok(std::fs::metadata(path).map_err(CoreError::from)?.is_dir())
}

fn permission_string(rights: &str, directory: bool) -> Result<&'static str> {
    Ok(match (rights, directory) {
        ("read", true) => "(OI)(CI)RX",
        ("read", false) => "R",
        ("write", true) => "(OI)(CI)W",
        ("write", false) => "W",
        ("modify", true) => "(OI)(CI)M",
        ("modify", false) => "M",
        ("full", true) => "(OI)(CI)F",
        ("full", false) => "F",
        _ => return Err(CoreError::bad_request("INVALID_RIGHTS", "未知的权限类型")),
    })
}

pub fn grant(path: &str, trustee: &str, rights: &str, recursive: bool) -> Result<AclInfo> {
    let trustee = trustee.trim();
    if trustee.is_empty() || trustee.chars().any(|value| value.is_control()) {
        return Err(CoreError::bad_request(
            "INVALID_TRUSTEE",
            "请输入要授权的账户名",
        ));
    }
    let directory = is_directory(path)?;
    let permission = permission_string(rights, directory)?;
    let mut args = vec![
        path.to_string(),
        "/grant:r".to_string(),
        format!("{trustee}:{permission}"),
    ];
    if recursive && directory {
        args.push("/T".to_string());
    }
    run("icacls.exe", &args)?;
    info(path)
}

pub fn revoke(path: &str, trustee: &str, recursive: bool) -> Result<AclInfo> {
    let trustee = trustee.trim();
    if trustee.is_empty() || trustee.chars().any(|value| value.is_control()) {
        return Err(CoreError::bad_request(
            "INVALID_TRUSTEE",
            "请选择要移除的账户",
        ));
    }
    let directory = is_directory(path)?;
    let mut args = vec![path.to_string(), "/remove".to_string(), trustee.to_string()];
    if recursive && directory {
        args.push("/T".to_string());
    }
    run("icacls.exe", &args)?;
    info(path)
}

/// Makes the current account the owner, then grants it full control so the
/// dialog can keep editing without a second elevation round-trip.
pub fn take_owner(path: &str, recursive: bool) -> Result<AclInfo> {
    if !elevated() {
        return Err(CoreError::new(
            403,
            "PERMISSION_DENIED",
            "取得所有权需要管理员权限",
        ));
    }
    let directory = is_directory(path)?;
    let mut args = vec!["/f".to_string(), path.to_string()];
    if recursive && directory {
        args.push("/r".to_string());
        args.push("/d".to_string());
        args.push("y".to_string());
    }
    run("takeown.exe", &args)?;

    let user = current_user();
    if !user.is_empty() {
        let mut grant = vec![
            path.to_string(),
            "/grant:r".to_string(),
            format!("{user}:F"),
        ];
        if recursive && directory {
            grant.push("/T".to_string());
        }
        // Ownership already changed; a failed follow-up grant is not fatal.
        let _ = run("icacls.exe", &grant);
    }
    info(path)
}

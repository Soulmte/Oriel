//! Windows shell actions that are not plain file-system operations: shortcuts,
//! the "Open with" dialog, SendTo targets, sharing and the read-only bit.
//!
//! They all return a small JSON-friendly value because the service exposes them
//! over HTTP; nothing here shells out to PowerShell.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use windows::core::{GUID, HSTRING, Interface, PCWSTR, PWSTR};
use windows::Win32::Storage::FileSystem::{
    GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_READONLY,
    FILE_FLAGS_AND_ATTRIBUTES,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject,
    IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::{
    IAssocHandler, IEnumAssocHandlers, IShellFolder, IShellLinkW, ShellExecuteW,
    ASSOC_FILTER, ASSOC_FILTER_NONE, ASSOC_FILTER_RECOMMENDED, OPENASINFO,
    OAIF_ALLOW_REGISTRATION, OAIF_EXEC, SHAssocEnumHandlers, SHBindToParent,
    SHOpenWithDialog, SHParseDisplayName,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use crate::{entry, paths, CoreError, Result};

/// CLSID_ShellLink. The windows crate exports it as `ShellLink`; defining the
/// GUID here keeps the call site obvious and avoids a naming surprise.
const SHELL_LINK_CLSID: GUID =
    GUID::from_u128(0x00021401_0000_0000_c000_000000000046);

fn shell_error(action: &str) -> CoreError {
    CoreError::internal(format!("{action}失败：系统没有接受这个操作"))
}

fn executed(result: windows::Win32::Foundation::HINSTANCE) -> bool {
    result.0 as usize > 32
}

/// Create `name - 快捷方式.lnk` next to the target and return its path.
pub fn create_shortcut(target: &str) -> Result<String> {
    let target = paths::normalize(target)?;
    let stat = entry::stat(&target)?;
    let path = Path::new(&target);
    let parent = path
        .parent()
        .ok_or_else(|| CoreError::bad_request("INVALID_PATH", "无法确定快捷方式的位置"))?;
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("快捷方式");
    let stem = if stat.kind == "directory" {
        name
    } else {
        path.file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or(name)
    };

    let mut link_path = parent.join(format!("{stem} - 快捷方式.lnk"));
    let mut index = 2;
    while link_path.exists() && index < 10_000 {
        link_path = parent.join(format!("{stem} - 快捷方式 ({index}).lnk"));
        index += 1;
    }

    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let initialized = hr.is_ok();
    let result = (|| -> windows::core::Result<()> {
        let link: IShellLinkW =
            unsafe { CoCreateInstance(&SHELL_LINK_CLSID, None, CLSCTX_INPROC_SERVER)? };
        let target_h = HSTRING::from(target.as_str());
        let parent_h = HSTRING::from(parent.to_string_lossy().as_ref());
        unsafe {
            link.SetPath(&target_h)?;
            link.SetWorkingDirectory(&parent_h)?;
            link.SetDescription(&HSTRING::from("Oriel 快捷方式"))?;
        }
        let persist: IPersistFile = link.cast()?;
        unsafe {
            persist.Save(&HSTRING::from(link_path.to_string_lossy().as_ref()), true)?;
        }
        Ok(())
    })();
    if initialized {
        unsafe { CoUninitialize() };
    }
    result.map_err(|error| {
        CoreError::internal(format!("创建快捷方式失败：{error}"))
    })?;

    Ok(link_path.to_string_lossy().to_string())
}

/// Toggle FILE_ATTRIBUTE_READONLY without disturbing the other attribute bits.
pub fn set_readonly(targets: &[String], readonly: bool) -> Result<u32> {
    if targets.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "没有选中要操作的项目"));
    }

    let mut changed = 0;
    for raw in targets {
        let target = paths::normalize(raw)?;
        entry::stat(&target)?;
        let target_h = HSTRING::from(target.as_str());
        let attributes = unsafe { GetFileAttributesW(&target_h) };
        if attributes == u32::MAX {
            return Err(CoreError::internal(format!("无法读取属性：{target}")));
        }
        let bits = if readonly {
            attributes | FILE_ATTRIBUTE_READONLY.0
        } else {
            attributes & !FILE_ATTRIBUTE_READONLY.0
        };
        unsafe { SetFileAttributesW(&target_h, FILE_FLAGS_AND_ATTRIBUTES(bits)) }
            .map_err(|error| {
                CoreError::internal(format!("设置属性失败（{target}）：{error}"))
            })?;
        changed += 1;
    }
    Ok(changed)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWithApp {
    /// Enumeration token (`r:<index>` / `a:<index>`), stable for one shell
    /// handler list. Invoking re-enumerates and picks the same slot.
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub recommended: bool,
}

fn com_started() -> bool {
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() }
}

fn take_pwstr(value: PWSTR) -> String {
    if value.is_null() {
        return String::new();
    }
    let text = unsafe { value.to_string() }.unwrap_or_default();
    unsafe { CoTaskMemFree(Some(value.0 as *const _)) };
    text
}

fn enumerate_handlers(
    extension: &str,
    filter: ASSOC_FILTER,
) -> windows::core::Result<Vec<IAssocHandler>> {
    let extension = HSTRING::from(extension);
    let enumerator: IEnumAssocHandlers =
        unsafe { SHAssocEnumHandlers(&extension, filter)? };
    let mut handlers = Vec::new();
    loop {
        let mut slot: Option<IAssocHandler> = None;
        let mut fetched = 0u32;
        // S_FALSE marks the end of the enumeration, not an error.
        let _ = unsafe {
            enumerator.Next(std::slice::from_mut(&mut slot), Some(&mut fetched))
        };
        if fetched == 0 {
            break;
        }
        if let Some(handler) = slot {
            handlers.push(handler);
        }
    }
    Ok(handlers)
}

fn handler_fields(handler: &IAssocHandler) -> Option<(String, String, Option<String>, bool)> {
    let id = take_pwstr(unsafe { handler.GetName() }.ok()?);
    if id.is_empty() {
        return None;
    }
    let ui = take_pwstr(unsafe { handler.GetUIName() }.ok()?);
    let name = if ui.is_empty() {
        id.rsplit(['\\', '/']).next().unwrap_or(&id).to_string()
    } else {
        ui
    };
    let mut icon_ptr = PWSTR::null();
    let mut icon_index = 0i32;
    let icon = if unsafe { handler.GetIconLocation(&mut icon_ptr, &mut icon_index) }.is_ok() {
        let path = take_pwstr(icon_ptr);
        if path.is_empty() { None } else { Some(path) }
    } else {
        None
    };
    let recommended = unsafe { handler.IsRecommended() }.is_ok();
    Some((id, name, icon, recommended))
}

/// Applications registered for this file's extension, recommended ones first.
/// This powers the right-click “打开方式” submenu without an OS dialog.
pub fn open_with_apps(target: &str) -> Result<Vec<OpenWithApp>> {
    let target = paths::normalize(target)?;
    let stat = entry::stat(&target)?;
    if stat.kind != "file" || stat.ext.is_empty() {
        return Ok(Vec::new());
    }

    let initialized = com_started();
    let result = (|| -> windows::core::Result<Vec<OpenWithApp>> {
        let extension = format!(".{}", stat.ext);
        // The shell's own “suggested” set comes from the recommended filter;
        // the unfiltered list (editors and other registered tools) fills the
        // rest of the submenu.
        let recommended_handlers =
            enumerate_handlers(&extension, ASSOC_FILTER_RECOMMENDED).unwrap_or_default();
        let all_handlers =
            enumerate_handlers(&extension, ASSOC_FILTER_NONE).unwrap_or_default();
        let mut seen = HashSet::new();
        let mut apps = Vec::new();
        for (index, handler) in recommended_handlers.iter().enumerate() {
            let Some((identity, name, icon, _)) = handler_fields(handler) else {
                continue;
            };
            if !seen.insert(identity.to_lowercase()) {
                continue;
            }
            apps.push(OpenWithApp {
                id: format!("r:{index}"),
                name,
                icon,
                recommended: true,
            });
        }
        let mut extra = Vec::new();
        for (index, handler) in all_handlers.iter().enumerate() {
            let Some((identity, name, icon, _)) = handler_fields(handler) else {
                continue;
            };
            if !seen.insert(identity.to_lowercase()) {
                continue;
            }
            extra.push(OpenWithApp {
                id: format!("a:{index}"),
                name,
                icon,
                recommended: false,
            });
        }
        extra.sort_by(|left, right| {
            left.name.to_lowercase().cmp(&right.name.to_lowercase())
        });
        apps.extend(extra);
        apps.truncate(30);
        Ok(apps)
    })();
    if initialized {
        unsafe { CoUninitialize() };
    }
    result.map_err(|error| CoreError::internal(format!("读取打开方式失败：{error}")))
}

/// Invoke one of the handlers returned by `open_with_apps`.
pub fn open_with_app(target: &str, handler_id: &str) -> Result<()> {
    let target = paths::normalize(target)?;
    let stat = entry::stat(&target)?;
    if stat.kind != "file" || stat.ext.is_empty() {
        return Err(CoreError::bad_request(
            "INVALID_PATH",
            "只有文件可以指定打开方式",
        ));
    }

    let (filter, index) = if let Some(rest) = handler_id.strip_prefix("r:") {
        (ASSOC_FILTER_RECOMMENDED, rest.parse::<usize>())
    } else if let Some(rest) = handler_id.strip_prefix("a:") {
        (ASSOC_FILTER_NONE, rest.parse::<usize>())
    } else {
        return Err(CoreError::bad_request(
            "INVALID_HANDLER",
            "打开方式的应用标识无效",
        ));
    };
    let index = index.map_err(|_| {
        CoreError::bad_request("INVALID_HANDLER", "打开方式的应用标识无效")
    })?;

    let initialized = com_started();
    let result = (|| -> windows::core::Result<bool> {
        let handlers = enumerate_handlers(&format!(".{}", stat.ext), filter)?;
        let Some(handler) = handlers.into_iter().nth(index) else {
            return Ok(false);
        };

        // Handlers expect the shell's own file data object. Build it the same
        // way Explorer does: bind to the item's parent folder and ask that
        // folder for the child's IDataObject.
        let mut pidl = std::ptr::null_mut();
        unsafe {
            SHParseDisplayName(
                &HSTRING::from(target.as_str()),
                None,
                &mut pidl,
                0,
                None,
            )?
        };
        let mut child = std::ptr::null_mut();
        let parent: IShellFolder =
            unsafe { SHBindToParent(pidl, Some(&mut child)) }?;
        let child_ptr = child as *const _;
        let data: IDataObject = unsafe {
            parent.GetUIObjectOf(
                windows::Win32::Foundation::HWND(std::ptr::null_mut()),
                &[child_ptr],
                None,
            )
        }?;
        let invoked = unsafe { handler.Invoke(&data) };
        unsafe { CoTaskMemFree(Some(pidl as *const _)) };
        invoked?;
        Ok(true)
    })();
    if initialized {
        unsafe { CoUninitialize() };
    }
    match result {
        Ok(true) => Ok(()),
        Ok(false) => Err(CoreError::not_found("找不到这个应用，它可能已被卸载")),
        Err(error) => Err(CoreError::internal(format!("打开方式失败：{error}"))),
    }
}

/// Open the Windows "Open with" picker for a file.
///
/// The legacy `openas` verb is not registered on current Windows releases and
/// makes `ShellExecuteW` fail with SE_ERR_NOASSOC (31), which used to surface
/// as “系统没有接受这个操作”. `SHOpenWithDialog` is the supported entry point;
/// `rundll32 shell32.dll,OpenAs_RunDLL` stays as a fallback for the rare shell
/// where the API is unavailable.
pub fn open_with(target: &str) -> Result<()> {
    let target = paths::normalize(target)?;
    entry::stat(&target)?;

    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let initialized = hr.is_ok();
    let file = HSTRING::from(target.as_str());
    let info = OPENASINFO {
        pcszFile: PCWSTR(file.as_ptr()),
        pcszClass: PCWSTR::null(),
        oaifInFlags: OAIF_ALLOW_REGISTRATION | OAIF_EXEC,
    };
    let result = unsafe { SHOpenWithDialog(None, &info) };
    if initialized {
        unsafe { CoUninitialize() };
    }

    match result {
        Ok(()) => Ok(()),
        // Closing the picker without choosing an app is not an error.
        Err(error)
            if matches!(
                error.code().0 as u32,
                0x8007_04C7 // HRESULT_FROM_WIN32(ERROR_CANCELLED)
                    | 0x8000_4004 // E_ABORT
            ) =>
        {
            Ok(())
        }
        Err(_) => {
            let spawned = std::process::Command::new("rundll32.exe")
                .arg("shell32.dll,OpenAs_RunDLL")
                .arg(&target)
                .spawn();
            match spawned {
                Ok(_) => Ok(()),
                Err(_) => Err(shell_error("打开「打开方式」")),
            }
        }
    }
}

/// Open the Windows sharing surface. Files without a share verb fall back to
/// the regular properties sheet, which is still a useful manual route.
pub fn share(target: &str) -> Result<&'static str> {
    let target = paths::normalize(target)?;
    entry::stat(&target)?;
    let target_h = HSTRING::from(target.as_str());
    let shared = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("share"),
            &target_h,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if executed(shared) {
        return Ok("share");
    }

    let properties = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("properties"),
            &target_h,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if executed(properties) {
        Ok("properties")
    } else {
        Err(shell_error("打开共享"))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendToItem {
    pub name: String,
    pub path: String,
}

/// Entries in `%APPDATA%\Microsoft\Windows\SendTo`, sorted for a menu.
pub fn send_to_items() -> Vec<SendToItem> {
    let Some(appdata) = std::env::var_os("APPDATA") else {
        return Vec::new();
    };
    let directory = PathBuf::from(appdata).join("Microsoft\\Windows\\SendTo");
    let Ok(entries) = std::fs::read_dir(directory) else {
        return Vec::new();
    };

    let mut items: Vec<SendToItem> = entries
        .flatten()
        .filter_map(|child| {
            let path = child.path();
            let file_name = child.file_name().to_string_lossy().to_string();
            if file_name.eq_ignore_ascii_case("desktop.ini") {
                return None;
            }
            let metadata = child.metadata().ok()?;
            if !metadata.is_file() {
                return None;
            }
            // SendTo hides the file-name suffix in Explorer: `.lnk`, but also
            // shell-specific `.DeskLink / .MAPIMail / .ZFSendToTarget`.
            let name = path
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(&file_name)
                .to_string();
            Some(SendToItem {
                name,
                path: path.to_string_lossy().to_string(),
            })
        })
        .collect();

    items.sort_by(|left, right| {
        left.name
            .to_lowercase()
            .cmp(&right.name.to_lowercase())
    });
    items.truncate(50);
    items
}

/// Hand the selected paths to a SendTo target (shortcut or executable).
pub fn send_to(target: &str, selected: &[String]) -> Result<()> {
    if selected.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "没有选中要发送的项目"));
    }
    let target = paths::normalize(target)?;
    if !Path::new(&target).exists() {
        return Err(CoreError::not_found("这个「发送到」目标已不存在"));
    }

    let mut parameters = Vec::with_capacity(selected.len());
    for raw in selected {
        let target = paths::normalize(raw)?;
        entry::stat(&target)?;
        parameters.push(format!("\"{}\"", target.replace('"', "")));
    }

    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR::null(),
            &HSTRING::from(target.as_str()),
            &HSTRING::from(parameters.join(" ")),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if executed(result) {
        Ok(())
    } else {
        Err(shell_error("发送"))
    }
}

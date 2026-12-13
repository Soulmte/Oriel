//! Portable devices (phones, cameras, media players) attached over MTP.
//!
//! Detection goes through the Windows Portable Devices API so Oriel can show
//! the device next to the drives. Browsing an MTP device is owned by the
//! Windows shell, so the UI hands the user over to Explorer for the contents.

use serde::Serialize;
use windows::core::{GUID, PCWSTR, PWSTR};
use windows::Win32::Devices::PortableDevices::IPortableDeviceManager;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED,
};

use crate::error::{CoreError, Result};

/// CLSID_PortableDeviceManager. The windows crate exposes the interface but not
/// the coclass, so the GUID is spelled out here.
const PORTABLE_DEVICE_MANAGER_CLSID: GUID =
    GUID::from_u128(0x0af10cec_2ecd_4b92_9581_34f6ae0637f3);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableDevice {
    /// PnP device id, stable while the device is attached.
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    pub description: String,
}

/// Attached portable devices. An empty list is returned when the WPD service
/// is unavailable; a phone that is not plugged in is simply not an error.
pub fn list() -> Vec<PortableDevice> {
    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
    let mut devices = Vec::new();
    let manager: windows::core::Result<IPortableDeviceManager> =
        unsafe { CoCreateInstance(&PORTABLE_DEVICE_MANAGER_CLSID, None, CLSCTX_INPROC_SERVER) };
    if let Ok(manager) = manager {
        devices = enumerate(&manager);
    }
    if initialized {
        unsafe { CoUninitialize() };
    }
    devices
}

fn enumerate(manager: &IPortableDeviceManager) -> Vec<PortableDevice> {
    let mut count = 0u32;
    if unsafe { manager.GetDevices(std::ptr::null_mut(), &mut count) }.is_err() || count == 0 {
        return Vec::new();
    }

    let mut ids = vec![PWSTR::null(); count as usize];
    if unsafe { manager.GetDevices(ids.as_mut_ptr(), &mut count) }.is_err() {
        return Vec::new();
    }

    let mut out = Vec::new();
    for id in ids.into_iter().take(count as usize) {
        if id.is_null() {
            continue;
        }
        let id_text = unsafe { pwstr_text(id) };
        // USB mass storage is already listed as a drive; WPD reports it too and
        // the sidebar would show the same stick twice.
        if id_text.to_ascii_lowercase().contains("swd#wpdbusenum") {
            unsafe { CoTaskMemFree(Some(id.0 as *const _)) };
            continue;
        }
        let id_wide = wide(&id_text);
        let name = device_text(|buffer, length| unsafe {
            manager.GetDeviceFriendlyName(PCWSTR(id_wide.as_ptr()), buffer, length)
        });
        let manufacturer = device_text(|buffer, length| unsafe {
            manager.GetDeviceManufacturer(PCWSTR(id_wide.as_ptr()), buffer, length)
        });
        let description = device_text(|buffer, length| unsafe {
            manager.GetDeviceDescription(PCWSTR(id_wide.as_ptr()), buffer, length)
        });
        out.push(PortableDevice {
            id: id_text,
            name,
            manufacturer,
            description,
        });
        unsafe { CoTaskMemFree(Some(id.0 as *const _)) };
    }
    out
}

/// WPD string getters use the classic two-call pattern: ask the required
/// length with a null buffer, then fill an owned buffer.
fn device_text<F>(mut call: F) -> String
where
    F: FnMut(PWSTR, &mut u32) -> windows::core::Result<()>,
{
    let mut length = 0u32;
    let _ = call(PWSTR::null(), &mut length);
    if length == 0 {
        return String::new();
    }
    let mut buffer = vec![0u16; length as usize];
    if call(PWSTR(buffer.as_mut_ptr()), &mut length).is_err() {
        return String::new();
    }
    let end = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Opens This PC, where Windows lists the attached device and its storage.
/// Browsing MTP contents is owned by the shell; Oriel only surfaces the device.
pub fn open_in_shell() -> Result<()> {
    std::process::Command::new("explorer.exe")
        .arg("shell:MyComputerFolder")
        .spawn()
        .map(|_| ())
        .map_err(|error| CoreError::internal(format!("无法打开资源管理器：{error}")))
}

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

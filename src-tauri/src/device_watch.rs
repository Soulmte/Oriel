//! Volume arrival/removal notifications.
//!
//! The webview throttles timers in background windows, so polling for a new
//! USB stick can lag until the user moves the mouse. A message-only window
//! registered for device notifications turns the Windows broadcast into a
//! Tauri event the frontend reacts to immediately.

use std::ffi::c_void;
use std::mem::size_of;
use std::sync::OnceLock;

use tauri::{AppHandle, Emitter};
use windows::core::{GUID, PCWSTR};
use windows::Win32::Foundation::{HANDLE, HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
    RegisterDeviceNotificationW, TranslateMessage, DEVICE_NOTIFY_WINDOW_HANDLE,
    DEV_BROADCAST_DEVICEINTERFACE_W, DBT_DEVICEARRIVAL, DBT_DEVICEREMOVECOMPLETE,
    DBT_DEVTYP_DEVICEINTERFACE, DBT_DEVNODES_CHANGED, HWND_MESSAGE, MSG, WINDOW_EX_STYLE,
    WINDOW_STYLE, WM_DEVICECHANGE, WNDCLASSW,
};

/// Frontend listener name; the drives/devices lists reload when it fires.
pub const DRIVES_CHANGED_EVENT: &str = "oriel:drives-changed";

/// GUID_DEVINTERFACE_VOLUME: every mounted volume announces itself here.
const GUID_DEVINTERFACE_VOLUME: GUID =
    GUID::from_u128(0x53f5630d_b6bf_11d0_94f2_00a0c91efb8b);

/// The window procedure has no user data slot here, and the app starts once.
static APP: OnceLock<AppHandle> = OnceLock::new();

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn start(app: AppHandle) {
    let _ = APP.set(app);
    std::thread::spawn(|| unsafe { run() });
}

unsafe fn run() {
    let instance = GetModuleHandleW(None).unwrap_or_default();
    let class_name = wide("OrielDeviceWatch");
    let window_class = WNDCLASSW {
        lpfnWndProc: Some(window_proc),
        hInstance: HINSTANCE(instance.0),
        lpszClassName: PCWSTR(class_name.as_ptr()),
        ..Default::default()
    };
    let _ = RegisterClassW(&window_class);

    let Ok(hwnd) = CreateWindowExW(
        WINDOW_EX_STYLE(0),
        PCWSTR(class_name.as_ptr()),
        PCWSTR(class_name.as_ptr()),
        WINDOW_STYLE(0),
        0,
        0,
        0,
        0,
        Some(HWND_MESSAGE),
        None,
        Some(HINSTANCE(instance.0)),
        None,
    ) else {
        return;
    };

    let filter = DEV_BROADCAST_DEVICEINTERFACE_W {
        dbcc_size: size_of::<DEV_BROADCAST_DEVICEINTERFACE_W>() as u32,
        dbcc_devicetype: DBT_DEVTYP_DEVICEINTERFACE.0,
        dbcc_classguid: GUID_DEVINTERFACE_VOLUME,
        ..Default::default()
    };
    // Keep the registration alive for the lifetime of the loop.
    let _registration = RegisterDeviceNotificationW(
        HANDLE(hwnd.0),
        &filter as *const _ as *const c_void,
        DEVICE_NOTIFY_WINDOW_HANDLE,
    );

    let mut message = MSG::default();
    while GetMessageW(&mut message, None, 0, 0).as_bool() {
        let _ = TranslateMessage(&message);
        DispatchMessageW(&message);
    }
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if message == WM_DEVICECHANGE {
        let event = wparam.0 as u32;
        // Arrival/removal carry the volume; DBT_DEVNODES_CHANGED covers the
        // rest (a phone exposing an MTP node, for example).
        if event == DBT_DEVICEARRIVAL
            || event == DBT_DEVICEREMOVECOMPLETE
            || event == DBT_DEVNODES_CHANGED
        {
            if let Some(app) = APP.get() {
                let _ = app.emit(DRIVES_CHANGED_EVENT, ());
            }
        }
    }
    DefWindowProcW(hwnd, message, wparam, lparam)
}

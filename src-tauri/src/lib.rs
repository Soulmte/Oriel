mod shell;
mod system;
mod device_watch;

use std::path::Path;
use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager, RunEvent};

/// Shells quote `%1` and some programs append a trailing separator, which
/// leaves a stray quote or backslash in argv (`D:\dir\"` arrives as
/// `D:\dir\"` minus the opening quote). Clean it up before probing the disk.
/// Cleans one argv entry into something the shell can open.
///
/// Shells quote `%1`, and Windows argv parsing turns `"E:\"` into `E:"` (the
/// backslash escapes the closing quote). Left alone that becomes `E:`, which is
/// a drive-relative path the service rejects, so the drive root is restored.
fn clean_path_arg(raw: &str) -> Option<String> {
    let mut cleaned = raw.trim().trim_matches('"').trim();
    // `explorer.exe /select,"path"` reaches us through the App Paths entry
    // (see `system::EXPLORER_APP_PATH`); treat the path after the switch as the
    // target. Explorer strips the inner quotes before we see the argument.
    if let Some(rest) = cleaned
        .get(..8)
        .filter(|prefix| prefix.eq_ignore_ascii_case("/select,"))
        .map(|_| &cleaned[8..])
    {
        cleaned = rest.trim().trim_matches('"').trim();
    }
    if cleaned.is_empty() || cleaned.starts_with('-') {
        return None;
    }

    let bytes = cleaned.as_bytes();
    if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Some(format!("{cleaned}\\"));
    }
    Some(cleaned.to_string())
}

fn path_arg(raw: &str) -> Option<system::StartupTarget> {
    let cleaned = clean_path_arg(raw)?;
    let path = Path::new(&cleaned);
    if path.is_dir() {
        return Some(system::StartupTarget {
            path: cleaned,
            select: None,
        });
    }
    // A file target (path link to a document) opens the folder that holds it
    // and selects the document itself.
    if path.is_file() {
        return path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .map(|parent| system::StartupTarget {
                path: parent.to_string_lossy().to_string(),
                select: Some(cleaned.clone()),
            });
    }
    None
}

/// One external launch can carry both a folder and a file. The file target
/// already carries its parent folder, so prefer it over the bare folder.
fn merge_targets(
    targets: impl IntoIterator<Item = system::StartupTarget>,
) -> Option<system::StartupTarget> {
    let mut folder = None;
    for target in targets {
        if target.select.is_some() {
            return Some(target);
        }
        if folder.is_none() {
            folder = Some(target);
        }
    }
    folder
}

fn startup_paths() -> Vec<system::StartupTarget> {
    merge_targets(
        std::env::args()
            .skip(1)
            .filter_map(|arg| path_arg(&arg)),
    )
    .into_iter()
    .collect()
}

/// `ShellExecute("explorer.exe", ...)` arrives here through the App Paths entry
/// (see `system::set_default_file_manager`). `/select,` is ours, handled by
/// `path_arg`; any other Explorer switch belongs to Explorer, so hand it back.
#[cfg(windows)]
fn explorer_passthrough(args: &[String]) -> Option<Vec<String>> {
    if args.is_empty() {
        return None;
    }
    let is_select = |arg: &str| {
        arg.get(..8)
            .map(|prefix| prefix.eq_ignore_ascii_case("/select,"))
            .unwrap_or(false)
    };
    if args.iter().any(|arg| is_select(arg)) {
        return None;
    }
    // A normal launch has paths, never `/` switches; those only come from the
    // `explorer.exe` App Paths entry (`/e`, `/n`, `/root`, `/separate`, ...).
    if args.iter().any(|arg| arg.starts_with('/')) {
        return Some(args.to_vec());
    }
    None
}

#[cfg(windows)]
fn launch_real_explorer(args: &[String]) {
    let explorer = std::env::var_os("SystemRoot")
        .map(|root| Path::new(&root).join("explorer.exe"))
        .unwrap_or_else(|| Path::new(r"C:\Windows\explorer.exe").to_path_buf());
    let _ = std::process::Command::new(explorer).args(args).spawn();
}

#[cfg(test)]
mod tests {
    use super::{clean_path_arg, merge_targets, path_arg, system};
    #[cfg(windows)]
    use super::explorer_passthrough;

    #[test]
    fn a_shell_quoted_drive_root_keeps_its_separator() {
        // `explorer.exe "E:\"` reaches argv as `E:"`.
        assert_eq!(clean_path_arg("E:\"").as_deref(), Some("E:\\"));
        assert_eq!(clean_path_arg("\"E:\\\"").as_deref(), Some("E:\\"));
        assert_eq!(clean_path_arg(" e: ").as_deref(), Some("e:\\"));
    }

    #[test]
    fn switches_and_blank_arguments_are_not_paths() {
        assert_eq!(clean_path_arg("--hidden"), None);
        assert_eq!(clean_path_arg("   "), None);
        assert_eq!(
            clean_path_arg("/select,\"D:\\tmp\\a.txt\"").as_deref(),
            Some("D:\\tmp\\a.txt")
        );
    }

    #[test]
    fn a_file_target_opens_its_folder_and_selects_the_file() {
        let file = std::env::current_exe().unwrap();
        let target = path_arg(&format!("\"{}\"", file.display())).unwrap();
        assert_eq!(target.path, file.parent().unwrap().to_string_lossy());
        assert_eq!(
            target.select.as_deref(),
            Some(file.to_string_lossy().as_ref())
        );
    }

    #[test]
    fn a_folder_target_has_no_selection() {
        let folder = std::env::temp_dir();
        let target = path_arg(&folder.to_string_lossy()).unwrap();
        assert_eq!(target.path, folder.to_string_lossy());
        assert!(target.select.is_none());
    }

    #[test]
    fn a_file_in_the_same_arguments_wins_over_its_folder() {
        let folder = system::StartupTarget {
            path: "C:\\tmp".to_string(),
            select: None,
        };
        let file = system::StartupTarget {
            path: "C:\\tmp".to_string(),
            select: Some("C:\\tmp\\a.txt".to_string()),
        };
        let merged = merge_targets(vec![folder, file]).unwrap();
        assert_eq!(merged.select.as_deref(), Some("C:\\tmp\\a.txt"));
    }

    #[test]
    fn an_explorer_select_switch_selects_the_file() {
        let file = std::env::current_exe().unwrap();
        let target = path_arg(&format!("/select,{}", file.display())).unwrap();
        assert_eq!(target.path, file.parent().unwrap().to_string_lossy());
        assert_eq!(
            target.select.as_deref(),
            Some(file.to_string_lossy().as_ref())
        );
    }

    #[test]
    fn an_explorer_select_switch_is_case_insensitive() {
        let folder = std::env::temp_dir();
        let target = path_arg(&format!("/SELECT,{}", folder.display())).unwrap();
        assert_eq!(target.path, folder.to_string_lossy());
        assert!(target.select.is_none());
    }

    #[cfg(windows)]
    #[test]
    fn explorer_switches_are_handed_back_except_select() {
        let switches = |items: &[&str]| {
            items
                .iter()
                .map(|item| item.to_string())
                .collect::<Vec<_>>()
        };
        assert!(explorer_passthrough(&switches(&["/e,C:\\tmp"])).is_some());
        assert!(explorer_passthrough(&switches(&["/n"])).is_some());
        assert!(explorer_passthrough(&switches(&["/select,C:\\tmp\\a.txt"])).is_none());
        assert!(explorer_passthrough(&switches(&["C:\\tmp"])).is_none());
        assert!(explorer_passthrough(&switches(&[])).is_none());
    }
}

fn elevate_helper_arg() -> Option<u32> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--elevate-helper" {
            return args.next().and_then(|value| value.parse().ok());
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The elevation helper is a second launch of this exe: it waits for the old
    // process to exit and then relaunches Oriel with a UAC prompt. It must not
    // start Tauri, or the single-instance plugin would forward it and quit.
    if let Some(pid) = elevate_helper_arg() {
        system::run_elevate_helper(pid);
        return;
    }

    // A second launch must reach the running window. A non-elevated process
    // cannot wake an elevated one through the single-instance plugin (UIPI), so
    // forward first and escalate the forwarder when needed.
    #[cfg(windows)]
    if let Some(args) = explorer_passthrough(&std::env::args().skip(1).collect::<Vec<_>>()) {
        launch_real_explorer(&args);
        return;
    }
    #[cfg(windows)]
    match system::forward_to_running_instance() {
        system::Forwarded::None => {}
        system::Forwarded::Done => return,
        system::Forwarded::Elevate => {
            system::relaunch_elevated_instance();
            return;
        }
    }

    let hidden = std::env::args().any(|arg| arg == "--hidden" || arg == "-hidden");
    let paths = startup_paths();

    tauri::Builder::default()
        // Opening Oriel again (desktop shortcut, folder handler) must focus the
        // running window instead of starting a second tray/service process.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // Wake the main window first. If the user's preference is to open a
            // new window for external folders, that window is created after the
            // event and should keep the focus, not lose it to the main window.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            let target = merge_targets(
                args.iter()
                    .skip(1)
                    .filter_map(|arg| path_arg(arg)),
            );
            if let Some(target) = target {
                let _ = app.emit("oriel:open-path", target);
            }
        }))
        .plugin(tauri_plugin_drag::init())
        // Remember size, position and maximised state between launches. The
        // window is created hidden and shown in setup, so visibility and
        // decorations must not be restored by the plugin.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            shell::open_properties,
            shell::shell_delete,
            shell::shell_move,
            shell::shell_context_menu,
            shell::shell_verbs,
            shell::shell_invoke_verb,
            system::get_autostart,
            system::get_shell_prefs,
            system::set_close_behavior,
            system::set_autostart,
            system::set_tray_visible,
            system::set_folder_handler,
            system::set_default_file_manager,
            system::open_log_folder,
            system::restart_service,
            system::relaunch_elevated,
            system::take_startup_paths,
            system::install_update
        ])
        .manage(system::TrayHandle(std::sync::Mutex::new(None)))
        .manage(system::CloseBehavior(std::sync::atomic::AtomicBool::new(
            true,
        )))
        .manage(system::StartupPaths(std::sync::Mutex::new(paths)))
        .setup(move |app| {
            // USB sticks and phones: refresh the lists the moment Windows
            // reports the device tree change.
            device_watch::start(app.handle().clone());
            // Preferences are applied before the first frame: a user who hid
            // the tray icon should never see it flash back on launch, and an
            // autostart launch must not steal focus.
            let prefs = system::read_shell_prefs(app.handle());
            app.state::<system::CloseBehavior>()
                .0
                .store(prefs.close_to_tray, Ordering::Relaxed);

            let handle = app.handle().clone();
            std::thread::spawn(move || system::ensure_service(&handle));
            // Fix associations written by 0.1.8 (it put the empty DelegateExecute
            // on the wrong key, so folders still opened in Explorer).
            std::thread::spawn(system::repair_default_handler);
            // Adds verbs introduced after the user enabled the context menu.
            std::thread::spawn(system::repair_folder_handler);

            if prefs.tray {
                let tray = system::build_tray(app.handle())?;
                {
                    let state = app.handle().state::<system::TrayHandle>();
                    let mut slot = state
                        .0
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner());
                    *slot = Some(tray);
                }
            }

            // The window is created hidden so the first paint happens with the
            // fonts and colours already settled. Show it unless this launch
            // came from the autostart entry and a tray icon can bring it back.
            if !(hidden && prefs.tray) {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| system::handle_window_event(window, event))
        .build(tauri::generate_context!())
        .expect("error while building Oriel")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                system::shutdown(app);
            }
        });
}

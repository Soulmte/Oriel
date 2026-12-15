mod device_watch;
mod service;
mod shell;
mod startup;
mod system;

use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    // The elevation helper is a second launch of this exe: it waits for the old
    // process to exit and then relaunches Oriel with a UAC prompt. It must not
    // start Tauri, or the single-instance plugin would forward it and quit.
    if let Some(pid) = startup::elevate_helper_arg(&args) {
        system::run_elevate_helper(pid);
        return;
    }

    // A second launch must reach the running window. A non-elevated process
    // cannot wake an elevated one through the single-instance plugin (UIPI), so
    // forward first and escalate the forwarder when needed.
    #[cfg(windows)]
    if let Some(args) = startup::explorer_passthrough(&args) {
        startup::launch_real_explorer(args);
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

    let hidden = args.iter().any(|arg| arg == "--hidden" || arg == "-hidden");
    let paths = startup::target(&args).into_iter().collect();

    tauri::Builder::default()
        // Opening Oriel again (desktop shortcut, folder handler) must focus the
        // running window instead of starting a second tray/service process.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // Wake the main window first. If the user's preference is to open a
            // new window for external folders, that window is created after the
            // event and should keep the focus, not lose it to the main window.
            system::show_window(app);
            if let Some(target) = startup::target(args.get(1..).unwrap_or_default()) {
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

            service::start(app.handle().clone());
            // Fix associations written by 0.1.8 (it put the empty DelegateExecute
            // on the wrong key, so folders still opened in Explorer).
            std::thread::spawn(system::repair_default_handler);
            // Adds verbs introduced after the user enabled the context menu.
            std::thread::spawn(system::repair_folder_handler);

            if prefs.tray {
                let tray = system::build_tray(app.handle())?;
                {
                    let state = app.handle().state::<system::TrayHandle>();
                    let mut slot = state.0.lock().unwrap_or_else(|poison| poison.into_inner());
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
        .on_window_event(system::handle_window_event)
        .run(tauri::generate_context!())
        .expect("error while running Oriel");
}

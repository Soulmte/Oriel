//! Launch argument parsing shared by first and subsequent launches.
use std::path::Path;

use crate::system;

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
    if let Some(rest) = select_path(cleaned) {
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
    let metadata = path.metadata().ok()?;
    if metadata.is_dir() {
        return Some(system::StartupTarget {
            path: cleaned,
            select: None,
        });
    }
    // A file target (path link to a document) opens the folder that holds it
    // and selects the document itself.
    if metadata.is_file() {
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

pub(super) fn target(args: &[String]) -> Option<system::StartupTarget> {
    merge_targets(args.iter().filter_map(|arg| path_arg(arg)))
}

fn select_path(arg: &str) -> Option<&str> {
    const PREFIX: &str = "/select,";
    arg.get(..PREFIX.len())?
        .eq_ignore_ascii_case(PREFIX)
        .then(|| &arg[PREFIX.len()..])
}

/// `ShellExecute("explorer.exe", ...)` arrives here through the App Paths entry
/// (see `system::set_default_file_manager`). `/select,` is ours, handled by
/// `path_arg`; any other Explorer switch belongs to Explorer, so hand it back.
#[cfg(windows)]
pub(super) fn explorer_passthrough(args: &[String]) -> Option<&[String]> {
    if args.iter().any(|arg| select_path(arg).is_some()) {
        return None;
    }
    // A normal launch has paths, never `/` switches; those only come from the
    // `explorer.exe` App Paths entry (`/e`, `/n`, `/root`, `/separate`, ...).
    if args.iter().any(|arg| arg.starts_with('/')) {
        return Some(args);
    }
    None
}

#[cfg(windows)]
pub(super) fn launch_real_explorer(args: &[String]) {
    let explorer = std::env::var_os("SystemRoot")
        .map(|root| Path::new(&root).join("explorer.exe"))
        .unwrap_or_else(|| Path::new(r"C:\Windows\explorer.exe").to_path_buf());
    let _ = std::process::Command::new(explorer).args(args).spawn();
}

pub(super) fn elevate_helper_arg(args: &[String]) -> Option<u32> {
    let index = args.iter().position(|arg| arg == "--elevate-helper")?;
    args.get(index + 1)?.parse().ok()
}

#[cfg(test)]
mod tests {
    #[cfg(windows)]
    use super::explorer_passthrough;
    use super::{clean_path_arg, merge_targets, path_arg, system};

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

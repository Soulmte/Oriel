//! Write operations: create, rename, copy, move, delete, launch.
//!
//! The transfer loop is chunked so a task can report bytes and react to
//! pause/cancel between 1 MiB blocks instead of after the whole tree.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;

use windows::core::PCWSTR;
use windows::Win32::UI::Shell::{
    SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW,
};

use crate::entry;
use crate::error::{CoreError, Result};
use crate::paths::{self, join, validate_entry_name};

const CHUNK: usize = 1024 * 1024;

/// Cancellation and pause hooks shared by every copy/move.
pub trait Control: Send + Sync {
    fn check(&self) -> Result<()>;
    fn is_paused(&self) -> bool {
        false
    }

    fn checkpoint(&self) -> Result<()> {
        while self.is_paused() {
            self.check()?;
            std::thread::sleep(std::time::Duration::from_millis(120));
        }
        self.check()
    }
}

pub struct Free;

impl Control for Free {
    fn check(&self) -> Result<()> {
        Ok(())
    }
}

fn conflict(name: &str) -> CoreError {
    CoreError::new(409, "CONFLICT", format!("“{name}” 已存在"))
}

pub fn create_folder(parent: &str, name: &str) -> Result<String> {
    let name = validate_entry_name(name)?;
    let stat = entry::stat(parent)?;
    if stat.kind != "directory" {
        return Err(CoreError::bad_request("NOT_A_DIRECTORY", "目标不是文件夹"));
    }
    let destination = join(parent, &name);
    if entry::exists(&destination) {
        return Err(conflict(&name));
    }
    fs::create_dir(&destination)?;
    Ok(destination)
}

pub fn create_file(parent: &str, name: &str, content: &[u8]) -> Result<String> {
    let name = validate_entry_name(name)?;
    let stat = entry::stat(parent)?;
    if stat.kind != "directory" {
        return Err(CoreError::bad_request("NOT_A_DIRECTORY", "目标不是文件夹"));
    }
    let destination = join(parent, &name);
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&destination)
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                conflict(&name)
            } else {
                CoreError::from(error)
            }
        })?;
    file.write_all(content)?;
    Ok(destination)
}

pub fn rename_entry(target: &str, new_name: &str) -> Result<String> {
    let name = validate_entry_name(new_name)?;
    let destination = join(
        &paths::parent_of(target).unwrap_or_else(|| paths::root_of(target)),
        &name,
    );
    if paths::is_same_path(target, &destination) && paths::file_name_of(target) == name {
        return Ok(target.to_string());
    }
    entry::stat(target)?;
    if entry::exists(&destination) && !paths::is_same_path(target, &destination) {
        return Err(conflict(&name));
    }
    fs::rename(target, &destination)?;
    Ok(destination)
}

/// Two-phase batch rename: every source moves to a temporary name first, so
/// swaps (`a → b, b → a`) and case-only changes work on a case-insensitive
/// volume. Everything is validated before the first file is touched.
pub fn batch_rename(items: &[(String, String)]) -> Result<Vec<(String, String)>> {
    if items.is_empty() {
        return Err(CoreError::bad_request("INVALID_NAME", "没有要重命名的项目"));
    }

    let sources: std::collections::HashSet<String> = items
        .iter()
        .map(|(path, _)| path.to_ascii_lowercase())
        .collect();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut moves: Vec<(String, String)> = Vec::new();

    for (path, name) in items {
        let name = validate_entry_name(name)?;
        let parent = paths::parent_of(path)
            .ok_or_else(|| CoreError::invalid_path("不能重命名磁盘根目录"))?;
        let destination = join(&parent, &name);
        if paths::file_name_of(path) == name {
            continue;
        }
        let key = destination.to_ascii_lowercase();
        if !seen.insert(key.clone()) {
            return Err(CoreError::new(
                409,
                "CONFLICT",
                format!("“{name}” 出现了两次，重命名后会互相覆盖"),
            ));
        }
        entry::stat(path)?;
        if !sources.contains(&key) && entry::exists(&destination) {
            return Err(conflict(&name));
        }
        moves.push((path.clone(), destination));
    }

    if moves.is_empty() {
        return Ok(Vec::new());
    }

    let token = format!("{}-{}", std::process::id(), crate::now_millis());
    let mut staged: Vec<(String, String, String)> = Vec::new();
    let mut finalised: Vec<(String, String)> = Vec::new();

    let result = (|| -> Result<()> {
        for (index, (from, to)) in moves.iter().enumerate() {
            let parent = paths::parent_of(from).unwrap_or_default();
            let temp = join(&parent, &format!(".oriel-rename-{token}-{index}"));
            fs::rename(from, &temp)?;
            staged.push((temp, from.clone(), to.clone()));
        }
        for (temp, from, to) in &staged {
            fs::rename(temp, to)?;
            finalised.push((from.clone(), to.clone()));
        }
        Ok(())
    })();

    if let Err(error) = result {
        for (from, to) in finalised.iter().rev() {
            let _ = fs::rename(to, from);
        }
        for (temp, from, _) in staged.iter() {
            let _ = fs::rename(temp, from);
        }
        return Err(error);
    }

    Ok(moves)
}

fn copy_file(
    source: &Path,
    destination: &Path,
    control: &dyn Control,
    on_bytes: &mut dyn FnMut(u64),
) -> Result<()> {
    let mut reader = File::open(source)?;
    let mut writer = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(destination)?;
    let mut buffer = vec![0u8; CHUNK];
    loop {
        control.checkpoint()?;
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        writer.write_all(&buffer[..read])?;
        on_bytes(read as u64);
    }
    writer.flush()?;
    Ok(())
}

/// Recursive copy. Symlinks are copied as files/directories by content, which
/// matches what Explorer does when the target is on another volume.
pub fn copy_tree(
    source: &str,
    destination: &str,
    control: &dyn Control,
    on_bytes: &mut dyn FnMut(u64),
) -> Result<()> {
    control.checkpoint()?;
    let stat = entry::stat(source)?;
    if stat.kind != "directory" {
        return copy_file(Path::new(source), Path::new(destination), control, on_bytes);
    }

    fs::create_dir_all(destination)?;
    for item in entry::enumerate(source)? {
        let from = join(source, &item.name);
        let to = join(destination, &item.name);
        copy_tree(&from, &to, control, on_bytes)?;
    }
    Ok(())
}

/// 同卷提交与恢复都不能覆盖并发创建的文件。
pub fn rename_exclusive(source: &str, destination: &str) -> std::io::Result<()> {
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};
    let from = crate::wide(source);
    let to = crate::wide(destination);
    // Both buffers are NUL-terminated and remain alive for the synchronous call.
    unsafe {
        MoveFileExW(
            PCWSTR(from.as_ptr()),
            PCWSTR(to.as_ptr()),
            MOVE_FILE_FLAGS(0),
        )
    }
    .map_err(|error| std::io::Error::from_raw_os_error(error.code().0 & 0xffff))
}

pub fn move_entry(
    source: &str,
    destination: &str,
    control: &dyn Control,
    on_bytes: &mut dyn FnMut(u64),
) -> Result<()> {
    match fs::rename(source, destination) {
        Ok(()) => Ok(()),
        Err(error) if error.raw_os_error() == Some(17) => {
            // ERROR_NOT_SAME_DEVICE: copy across volumes, then drop the source.
            copy_tree(source, destination, control, on_bytes)?;
            remove_permanent(source)?;
            Ok(())
        }
        Err(error) => Err(CoreError::from(error)),
    }
}

pub fn remove_permanent(target: &str) -> Result<()> {
    paths::assert_safe_to_delete(target)?;
    let stat = entry::stat(target)?;
    if stat.kind == "directory" {
        fs::remove_dir_all(target)?;
    } else {
        fs::remove_file(target)?;
    }
    Ok(())
}

fn wide_list(paths: &[String]) -> Vec<u16> {
    let mut buffer: Vec<u16> = Vec::new();
    for path in paths {
        buffer.extend(path.encode_utf16());
        buffer.push(0);
    }
    buffer.push(0);
    buffer
}

/// Sends the selection to the recycle bin through the shell's own operation
/// queue, which keeps the undo record and the `$I` sidecar in sync.
pub fn delete_to_recycle(paths_to_delete: &[String]) -> Result<u32> {
    for target in paths_to_delete {
        paths::assert_safe_to_delete(target)?;
        entry::stat(target)?;
    }
    let from = wide_list(paths_to_delete);
    let mut operation = SHFILEOPSTRUCTW {
        wFunc: 3, // FO_DELETE
        pFrom: PCWSTR(from.as_ptr()),
        fFlags: (FOF_ALLOWUNDO.0 | FOF_NOCONFIRMATION.0 | FOF_SILENT.0 | FOF_NOERRORUI.0) as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(&mut operation) };
    if code != 0 {
        return Err(CoreError::internal(format!(
            "删除失败（shell 错误码 {code}）"
        )));
    }
    if operation.fAnyOperationsAborted.as_bool() {
        return Err(CoreError::new(499, "CANCELLED", "操作已取消"));
    }
    Ok(paths_to_delete.len() as u32)
}

/// Children of the service must never open a console window of their own;
/// `explorer.exe` is a GUI process, but a console build of the service (dev)
/// would otherwise flash one.
fn hidden(mut command: std::process::Command) -> std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

pub fn open_with_system(target: &str) -> Result<()> {
    // `explorer.exe <url>` hands the link to the default browser. Passing it as
    // a single argument avoids cmd parsing, so `&` in a URL stays harmless.
    if target.starts_with("http://") || target.starts_with("https://") {
        let _ = hidden(std::process::Command::new("explorer.exe"))
            .arg(target)
            .spawn();
        return Ok(());
    }
    entry::stat(target)?;
    let _ = hidden(std::process::Command::new("explorer.exe"))
        .arg(target)
        .spawn();
    Ok(())
}

pub fn reveal_in_system(target: &str) -> Result<()> {
    entry::stat(target)?;
    let _ = hidden(std::process::Command::new("explorer.exe"))
        .arg(format!("/select,{target}"))
        .spawn();
    Ok(())
}

/// Opens a shell in `target`. `shell` is `powershell5` / `powershell7` / `cmd`
/// or `cmd-admin`; PowerShell 7 falls back to the built-in 5 when `pwsh.exe`
/// is not installed.
pub fn open_terminal(target: &str, shell: &str) -> Result<()> {
    entry::stat(target)?;

    let admin = shell == "cmd-admin";
    let program = match shell {
        "cmd" | "cmd-admin" => "cmd.exe",
        "powershell7" if command_exists("pwsh.exe") => "pwsh.exe",
        _ => "powershell.exe",
    };

    if admin {
        return spawn_elevated(program, &format!("/k cd /d \"{target}\""), target);
    }

    // Windows Terminal first: tabs and the user's theme. `-d` is the starting
    // directory, so the shell needs no Set-Location command of its own.
    let started = std::process::Command::new("wt.exe")
        .args(["-d", target, program])
        .spawn();
    if started.is_ok() {
        return Ok(());
    }

    std::process::Command::new(program)
        .current_dir(target)
        .spawn()
        .map_err(|error| CoreError::internal(format!("无法启动 {program}：{error}")))?;
    Ok(())
}

/// `where.exe` exits non-zero when the program is not on PATH.
fn command_exists(program: &str) -> bool {
    std::process::Command::new("where.exe")
        .arg(program)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

/// Starts `program` through the shell's `runas` verb, so Windows shows the UAC
/// prompt and the console runs elevated.
fn spawn_elevated(program: &str, arguments: &str, directory: &str) -> Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    use crate::wide;
    let verb = wide("runas");
    let file = wide(program);
    let params = wide(arguments);
    let dir = wide(directory);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: PCWSTR(verb.as_ptr()),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        lpDirectory: PCWSTR(dir.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    unsafe { ShellExecuteExW(&mut info) }.map_err(|error| {
        CoreError::internal(format!("无法以管理员身份启动命令提示符（{error}）"))
    })?;
    if !info.hProcess.is_invalid() {
        unsafe {
            let _ = CloseHandle(info.hProcess);
        }
    }
    Ok(())
}

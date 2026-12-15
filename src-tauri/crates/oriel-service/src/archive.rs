//! Archive browsing through the 7-Zip command line.
//!
//! `7z l -slt -ba` prints a stable `Key = Value` block per entry for zip, 7z,
//! rar, tar, gz and iso alike, so one parser covers every format.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::LazyLock;

use oriel_core::entry::Entry;
use oriel_core::paths::{extension_of, file_name_of};
use oriel_core::CoreError;

const ARCHIVE_SCHEME: &str = "archive://";
const SEPARATOR: char = '|';
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 7-Zip is a console program. Without this flag every archive listing or
/// Office preview flashes a terminal window over the file manager.
pub(crate) fn seven_zip(tool: &std::path::Path) -> Command {
    let mut command = Command::new(tool);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

static SEVEN_ZIP: LazyLock<Option<PathBuf>> = LazyLock::new(|| {
    find_tool(
        "7z.exe",
        "i",
        &[
            r"C:\Program Files\7-Zip\7z.exe",
            r"C:\Program Files (x86)\7-Zip\7z.exe",
            r"D:\7z\7-Zip\7z.exe",
        ],
    )
});
static RAR: LazyLock<Option<PathBuf>> = LazyLock::new(|| {
    find_tool(
        "rar.exe",
        "/?",
        &[
            r"C:\Program Files\WinRAR\rar.exe",
            r"C:\Program Files (x86)\WinRAR\rar.exe",
        ],
    )
});

fn find_tool(name: &str, probe: &str, candidates: &[&str]) -> Option<PathBuf> {
    if let Some(path) = candidates
        .iter()
        .map(PathBuf::from)
        .find(|path| path.is_file())
    {
        return Some(path);
    }
    if seven_zip(Path::new(name)).arg(probe).output().is_ok() {
        return Some(PathBuf::from(name));
    }
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|dir| dir.join(name))
        .find(|path| path.is_file())
}

pub(crate) fn tool() -> Result<PathBuf, CoreError> {
    SEVEN_ZIP.clone().ok_or_else(|| {
        CoreError::bad_request(
            "SEVEN_ZIP_MISSING",
            "未找到 7-Zip，请安装 7-Zip 或把 7z.exe 放到 PATH 中",
        )
    })
}

fn writer(format: &str) -> Result<Command, CoreError> {
    if format == "rar" {
        let path = RAR.as_deref().ok_or_else(|| {
            CoreError::bad_request(
                "RAR_TOOL_MISSING",
                "创建或修改 RAR 需要安装 WinRAR，并确保 rar.exe 在 PATH 或 WinRAR 安装目录中",
            )
        })?;
        Ok(seven_zip(path))
    } else {
        Ok(seven_zip(&tool()?))
    }
}

fn add_command(format: &str) -> Result<Command, CoreError> {
    let mut command = writer(format)?;
    if format == "rar" {
        command.args(["a", "-r", "-y"]);
    } else {
        command.args(["a", "-y"]).arg(format!("-t{format}"));
    }
    Ok(command)
}

pub fn is_archive_path(target: &str) -> bool {
    target.starts_with(ARCHIVE_SCHEME)
}

pub struct Location {
    pub archive: String,
    pub inner: String,
}

pub fn parse(target: &str) -> Result<Location, CoreError> {
    let body = target
        .strip_prefix(ARCHIVE_SCHEME)
        .ok_or_else(|| CoreError::bad_request("INVALID_ARCHIVE_PATH", "不是归档路径"))?;
    let (archive, raw_inner) = match body.find(SEPARATOR) {
        Some(index) => (&body[..index], &body[index + 1..]),
        None => (body, ""),
    };
    if archive.is_empty() || !archive.contains(':') {
        return Err(CoreError::bad_request(
            "INVALID_ARCHIVE_PATH",
            "归档路径无效",
        ));
    }
    let inner = raw_inner
        .replace('\\', "/")
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .collect::<Vec<_>>()
        .join("\\");
    if inner.split('\\').any(|part| part == "..") {
        return Err(CoreError::bad_request(
            "INVALID_ARCHIVE_PATH",
            "归档内路径不能包含 ..",
        ));
    }
    Ok(Location {
        archive: archive.to_string(),
        inner,
    })
}

pub fn build(archive: &str, inner: &str) -> String {
    format!("{ARCHIVE_SCHEME}{archive}{SEPARATOR}{inner}")
}

#[derive(Clone)]
struct RawEntry {
    path: String,
    size: u64,
    is_dir: bool,
    mtime_ms: i64,
}

fn parse_slt(output: &str) -> Vec<RawEntry> {
    let mut entries = Vec::new();
    let mut path: Option<String> = None;
    let mut size = 0u64;
    let mut is_dir = false;
    let mut mtime = 0i64;

    let flush = |path: &mut Option<String>,
                 size: &mut u64,
                 is_dir: &mut bool,
                 mtime: &mut i64,
                 out: &mut Vec<RawEntry>| {
        if let Some(value) = path.take() {
            out.push(RawEntry {
                path: value,
                size: *size,
                is_dir: *is_dir,
                mtime_ms: *mtime,
            });
        }
        *size = 0;
        *is_dir = false;
        *mtime = 0;
    };

    for line in output.lines() {
        if line.is_empty() {
            flush(&mut path, &mut size, &mut is_dir, &mut mtime, &mut entries);
            continue;
        }
        let Some((key, value)) = line.split_once(" = ") else {
            continue;
        };
        match key {
            "Path" => {
                if path.is_some() {
                    flush(&mut path, &mut size, &mut is_dir, &mut mtime, &mut entries);
                }
                path = Some(value.replace('/', "\\"));
            }
            "Size" => size = value.parse().unwrap_or(0),
            "Modified" => mtime = parse_datetime(value),
            "Folder" => is_dir = value.trim() == "+",
            "Attributes" if value.starts_with('D') => {
                is_dir = true;
            }
            _ => {}
        }
    }
    flush(&mut path, &mut size, &mut is_dir, &mut mtime, &mut entries);
    entries
}

/// `2024-01-31 12:34:56` → epoch milliseconds (treated as local, good enough
/// for a date column).
fn parse_datetime(value: &str) -> i64 {
    let mut parts = value.split(' ');
    let date = parts.next().unwrap_or("");
    let time = parts.next().unwrap_or("");
    let mut fields = date.split('-').filter_map(|part| part.parse::<i64>().ok());
    let (year, month, day) = match (fields.next(), fields.next(), fields.next()) {
        (Some(year), Some(month), Some(day)) => (year, month, day),
        _ => return 0,
    };
    let mut clock = time.split(':').filter_map(|part| part.parse::<i64>().ok());
    let (hour, minute, second) = (
        clock.next().unwrap_or(0),
        clock.next().unwrap_or(0),
        clock.next().unwrap_or(0),
    );
    days_from_civil(year, month, day) * 86_400_000
        + hour * 3_600_000
        + minute * 60_000
        + second * 1000
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let yoe = year - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn list_raw(archive: &str) -> Result<Vec<RawEntry>, CoreError> {
    let tool = tool()?;
    let output = seven_zip(&tool)
        .args(["l", "-slt", "-ba", "-sccUTF-8", archive])
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(CoreError::bad_request(
            "ARCHIVE_UNREADABLE",
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    Ok(parse_slt(archive_listing(&output.stdout)?))
}

fn archive_listing(bytes: &[u8]) -> Result<&str, CoreError> {
    std::str::from_utf8(bytes)
        .map(|text| text.trim_start_matches('\u{feff}'))
        .map_err(|_| CoreError::bad_request("ARCHIVE_ENCODING", "无法识别压缩包内的文件名编码"))
}

fn to_entry(location: &Location, raw: &RawEntry) -> Entry {
    let name = raw
        .path
        .split('\\')
        .next_back()
        .unwrap_or(&raw.path)
        .to_string();
    let path = build(&location.archive, &raw.path);
    Entry {
        ext: if raw.is_dir {
            String::new()
        } else {
            extension_of(&name)
        },
        hidden: name.starts_with('.'),
        name,
        path,
        kind: if raw.is_dir { "directory" } else { "file" },
        size: if raw.is_dir { 0 } else { raw.size },
        mtime_ms: raw.mtime_ms,
        birthtime_ms: raw.mtime_ms,
        readonly: true,
        is_link: false,
        cloud: None,
    }
}

pub fn list(target: &str) -> Result<(String, Option<String>, Vec<Entry>), CoreError> {
    let location = parse(target)?;
    let raw = list_raw(&location.archive)?;
    let prefix = if location.inner.is_empty() {
        String::new()
    } else {
        format!("{}\\", location.inner)
    };

    let mut names: std::collections::BTreeMap<String, Entry> = std::collections::BTreeMap::new();
    for item in &raw {
        if !prefix.is_empty() && !item.path.starts_with(&prefix) {
            continue;
        }
        let rest = &item.path[prefix.len()..];
        if rest.is_empty() {
            continue;
        }
        let mut parts = rest.splitn(2, '\\');
        let first = parts.next().unwrap_or("");
        let remainder = parts.next();
        if first.is_empty() {
            continue;
        }
        if remainder.is_some() {
            let inner = if prefix.is_empty() {
                first.to_string()
            } else {
                format!("{}{}", prefix, first)
            };
            names.entry(first.to_string()).or_insert_with(|| Entry {
                name: first.to_string(),
                path: build(&location.archive, &inner),
                kind: "directory",
                size: 0,
                mtime_ms: item.mtime_ms,
                birthtime_ms: item.mtime_ms,
                ext: String::new(),
                hidden: first.starts_with('.'),
                readonly: true,
                is_link: false,
                cloud: None,
            });
        } else {
            names.insert(first.to_string(), to_entry(&location, item));
        }
    }

    let mut entries: Vec<Entry> = names.into_values().collect();
    entries.sort_by(oriel_core::entry::compare_entries);

    let parent = if location.inner.is_empty() {
        None
    } else {
        let mut parts: Vec<&str> = location.inner.split('\\').collect();
        parts.pop();
        Some(build(&location.archive, &parts.join("\\")))
    };

    Ok((target.to_string(), parent, entries))
}

pub fn stat(target: &str) -> Result<Entry, CoreError> {
    let location = parse(target)?;
    if location.inner.is_empty() {
        let stat = oriel_core::entry::stat(&location.archive)?;
        return Ok(Entry {
            name: file_name_of(&location.archive),
            path: target.to_string(),
            kind: "directory",
            size: 0,
            mtime_ms: stat.mtime_ms,
            birthtime_ms: stat.birthtime_ms,
            ext: String::new(),
            hidden: false,
            readonly: true,
            is_link: false,
            cloud: None,
        });
    }
    let raw = list_raw(&location.archive)?;
    for item in &raw {
        if item.path.eq_ignore_ascii_case(&location.inner) {
            return Ok(to_entry(&location, item));
        }
    }
    Err(CoreError::not_found("归档中没有该项目"))
}

pub fn read_entry(target: &str, limit: u64) -> Result<(Vec<u8>, u64), CoreError> {
    let location = parse(target)?;
    let tool = tool()?;
    let output = seven_zip(&tool)
        .args(["x", "-so", &location.archive, &location.inner])
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(CoreError::bad_request(
            "ARCHIVE_UNREADABLE",
            "无法读取归档中的文件",
        ));
    }
    let size = output.stdout.len() as u64;
    let mut bytes = output.stdout;
    bytes.truncate(limit as usize);
    Ok((bytes, size))
}

pub fn extract(path: &str, target: &str, policy: &str) -> Result<Vec<String>, CoreError> {
    let archive = match path.strip_prefix(ARCHIVE_SCHEME) {
        Some(rest) => rest.split(SEPARATOR).next().unwrap_or(rest).to_string(),
        None => path.to_string(),
    };
    let tool = tool()?;
    let mut command = seven_zip(&tool);
    command.arg("x").arg("-y").arg(format!("-o{target}"));
    match policy {
        "skip" => {
            command.arg("-aos");
        }
        "overwrite" => {
            command.arg("-aoa");
        }
        _ => {
            command.arg("-aou");
        }
    }
    let output = command
        .arg(&archive)
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(CoreError::bad_request(
            "EXTRACT_FAILED",
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    Ok(vec![target.to_string()])
}

fn create_format(value: &str) -> Result<&'static str, CoreError> {
    match value.trim().to_ascii_lowercase().as_str() {
        "zip" | "" => Ok("zip"),
        "7z" => Ok("7z"),
        "tar" => Ok("tar"),
        "rar" => Ok("rar"),
        _ => Err(CoreError::bad_request(
            "INVALID_FORMAT",
            "只支持 ZIP、7z、TAR 和 RAR",
        )),
    }
}

fn password_needed(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("wrong password")
        || lower.contains("enter password")
        || lower.contains("cannot open encrypted archive")
        || lower.contains("break signaled")
        || lower.contains("密码")
}

fn command_failed(message: &str) -> CoreError {
    if password_needed(message) {
        password_required(true)
    } else {
        CoreError::bad_request("ARCHIVE_FAILED", message.trim().to_string())
    }
}

fn password_required(wrong: bool) -> CoreError {
    if wrong {
        CoreError::bad_request("ARCHIVE_PASSWORD_INCORRECT", "压缩包密码不正确")
    } else {
        CoreError::bad_request("ARCHIVE_PASSWORD_REQUIRED", "压缩包已加密，请输入密码")
    }
}

/// Finds an encrypted entry (if any). Encrypted headers make even the listing
/// fail without a password; that case is surfaced as a password error too.
/// The returned path is used to verify a supplied password cheaply by testing
/// just that entry, instead of hashing or extracting the whole archive.
fn encrypted_entry(archive: &str, password: &str) -> Result<Option<String>, CoreError> {
    let tool = tool()?;
    let mut command = seven_zip(&tool);
    command.args(["l", "-slt", "-ba", "-sccUTF-8"]);
    if !password.is_empty() {
        command.arg(format!("-p{password}"));
    }
    let output = command
        .arg(archive)
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        let text = format!(
            "{}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        if password_needed(&text) {
            return Err(password_required(!password.is_empty()));
        }
        return Err(CoreError::bad_request(
            "ARCHIVE_UNREADABLE",
            text.trim().to_string(),
        ));
    }
    let stdout = archive_listing(&output.stdout)?.replace("\r\n", "\n");
    for block in stdout.split("\n\n") {
        if !block.lines().any(|line| line.trim() == "Encrypted = +") {
            continue;
        }
        for line in block.lines() {
            if let Some((key, value)) = line.split_once(" = ") {
                if key == "Path" {
                    return Ok(Some(value.replace('/', "\\")));
                }
            }
        }
    }
    Ok(None)
}

/// 7-Zip accepts a wrong password when adding files to an existing archive and
/// happily writes an entry that can never be read. Test one encrypted entry
/// first so a typo is rejected before the archive changes.
fn verify_password(archive: &str, entry: &str, password: &str) -> Result<(), CoreError> {
    let tool = tool()?;
    let output = seven_zip(&tool)
        .args([
            "t",
            "-bso0",
            "-bd",
            &format!("-p{password}"),
            archive,
            entry,
        ])
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(password_required(true));
    }
    Ok(())
}

fn with_extension(name: &str, format: &str) -> String {
    let lower = name.to_ascii_lowercase();
    for extension in [".zip", ".7z", ".tar", ".rar"] {
        if lower.ends_with(extension) {
            if extension == format!(".{format}") {
                return name.to_string();
            }
            let stem = &name[..name.len() - extension.len()];
            return format!("{stem}.{format}");
        }
    }
    format!("{name}.{format}")
}

pub fn create(
    sources: &[String],
    target: &str,
    name: &str,
    format: &str,
    password: &str,
    encrypt_names: bool,
) -> Result<String, CoreError> {
    let name = oriel_core::paths::validate_entry_name(name)?;
    let format = create_format(format)?;
    if password.is_empty() && encrypt_names {
        return Err(CoreError::bad_request(
            "INVALID_BODY",
            "勾选加密文件名时需要填写密码",
        ));
    }
    if format == "tar" && !password.is_empty() {
        return Err(CoreError::bad_request(
            "INVALID_FORMAT",
            "TAR 不支持密码加密，请改用 ZIP 或 7z",
        ));
    }

    let destination = oriel_core::paths::join(target, &with_extension(&name, format));
    let mut command = add_command(format)?;
    if !password.is_empty() {
        let flag = if format == "rar" && encrypt_names {
            "-hp"
        } else {
            "-p"
        };
        command.arg(format!("{flag}{password}"));
        match format {
            "zip" => {
                command.arg("-mem=AES256");
            }
            "7z" if encrypt_names => {
                command.arg("-mhe=on");
            }
            _ => {}
        }
    }
    let output = command
        .arg(&destination)
        .args(sources)
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() && !(format == "rar" && Path::new(&destination).exists()) {
        return Err(CoreError::bad_request(
            "ARCHIVE_FAILED",
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }

    if !Path::new(&destination).exists() {
        return Err(CoreError::internal("压缩包没有创建成功"));
    }
    Ok(destination)
}

fn edit_command(archive: &str, password: &str, add: bool) -> Result<Command, CoreError> {
    let format = extension_of(&file_name_of(archive));
    let encrypted = encrypted_entry(archive, password)?;
    if let Some(entry) = encrypted.as_deref() {
        if password.is_empty() {
            return Err(password_required(false));
        }
        verify_password(archive, entry, password)?;
    }
    let mut command = if add {
        add_command(&format)?
    } else {
        let mut command = writer(&format)?;
        command.args(["d", "-r", "-y"]);
        command
    };
    if encrypted.is_some() {
        command.arg(format!("-p{password}"));
    }
    command.arg(archive);
    Ok(command)
}

fn run_edit(command: &mut Command, items: &[String]) -> Result<u32, CoreError> {
    let output = command
        .args(items)
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(command_failed(&String::from_utf8_lossy(&output.stderr)));
    }
    Ok(items.len() as u32)
}

/// Delete entries addressed by their virtual `archive://…|inner` paths.
pub fn delete_entries(paths: &[String], password: &str) -> Result<u32, CoreError> {
    if paths.is_empty() {
        return Err(CoreError::bad_request(
            "INVALID_BODY",
            "没有选中要删除的归档项目",
        ));
    }
    let mut grouped: HashMap<String, Vec<String>> = HashMap::new();
    for value in paths {
        let location = parse(value)?;
        if location.inner.is_empty() {
            return Err(CoreError::bad_request(
                "INVALID_ARCHIVE_PATH",
                "不能删除整个归档本身",
            ));
        }
        grouped
            .entry(location.archive)
            .or_default()
            .push(location.inner);
    }

    let mut removed = 0u32;
    for (archive, inners) in grouped {
        let mut command = edit_command(&archive, password, false)?;
        removed += run_edit(&mut command, &inners)?;
    }
    Ok(removed)
}

fn copy_into_staging(source: &Path, destination: &Path) -> Result<(), CoreError> {
    let metadata =
        fs::symlink_metadata(source).map_err(|error| CoreError::internal(error.to_string()))?;
    if metadata.file_type().is_symlink() {
        return Ok(());
    }
    if metadata.is_dir() {
        fs::create_dir_all(destination).map_err(|error| CoreError::internal(error.to_string()))?;
        for child in fs::read_dir(source)
            .map_err(|error| CoreError::internal(error.to_string()))?
            .flatten()
        {
            copy_into_staging(&child.path(), &destination.join(child.file_name()))?;
        }
        return Ok(());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| CoreError::internal(error.to_string()))?;
    }
    if fs::hard_link(source, destination).is_err() {
        fs::copy(source, destination).map_err(|error| CoreError::internal(error.to_string()))?;
    }
    Ok(())
}

/// Add files/folders to an existing archive. A temporary staging directory
/// gives 7-Zip the relative paths it needs for the requested inner folder.
pub fn add(target: &str, sources: &[String], password: &str) -> Result<u32, CoreError> {
    if sources.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "没有要添加的文件"));
    }
    let location = parse(target)?;
    let archive = location.archive;
    if !Path::new(&archive).exists() {
        return Err(CoreError::not_found("压缩包不存在"));
    }
    let mut command = edit_command(&archive, password, true)?;
    let stamp = oriel_core::now_millis();
    let staging =
        std::env::temp_dir().join(format!("oriel-archive-{}-{stamp}", std::process::id()));
    fs::create_dir_all(&staging).map_err(|error| CoreError::internal(error.to_string()))?;

    let result = (|| -> Result<u32, CoreError> {
        let mut relative: Vec<String> = Vec::new();
        for source in sources {
            let source_path = Path::new(source);
            let Some(name) = source_path.file_name().and_then(|value| value.to_str()) else {
                continue;
            };
            let rel = if location.inner.is_empty() {
                name.to_string()
            } else {
                format!("{}\\{}", location.inner, name)
            };
            let destination = staging.join(&rel);
            copy_into_staging(source_path, &destination)?;
            relative.push(rel);
        }
        if relative.is_empty() {
            return Err(CoreError::bad_request("INVALID_BODY", "没有可添加的项目"));
        }

        run_edit(command.current_dir(&staging), &relative)
    })();

    let _ = fs::remove_dir_all(&staging);
    result
}

//! Archive browsing through the 7-Zip command line.
//!
//! `7z l -slt -ba` prints a stable `Key = Value` block per entry for zip, 7z,
//! rar, tar, gz and iso alike, so one parser covers every format.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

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

static SEVEN_ZIP: LazyLock<Mutex<Option<Option<PathBuf>>>> = LazyLock::new(|| Mutex::new(None));
static RAR: LazyLock<Mutex<Option<Option<PathBuf>>>> = LazyLock::new(|| Mutex::new(None));

fn find_rar_tool() -> Option<PathBuf> {
    for candidate in [
        "C:\\Program Files\\WinRAR\\rar.exe",
        "C:\\Program Files (x86)\\WinRAR\\rar.exe",
    ] {
        if std::path::Path::new(candidate).is_file() {
            return Some(PathBuf::from(candidate));
        }
    }
    if seven_zip(std::path::Path::new("rar.exe")).arg("/?").output().is_ok() {
        return Some(PathBuf::from("rar.exe"));
    }
    if let Ok(paths) = std::env::var("PATH") {
        for dir in paths.split(';') {
            let candidate = PathBuf::from(dir).join("rar.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn rar_tool() -> Result<PathBuf, CoreError> {
    if let Ok(cache) = RAR.lock() {
        if let Some(cached) = cache.as_ref() {
            return cached.clone().ok_or_else(missing_rar);
        }
    }
    let found = find_rar_tool();
    if let Ok(mut cache) = RAR.lock() {
        *cache = Some(found.clone());
    }
    found.ok_or_else(missing_rar)
}

fn missing_rar() -> CoreError {
    CoreError::bad_request(
        "RAR_TOOL_MISSING",
        "创建或修改 RAR 需要安装 WinRAR，并确保 rar.exe 在 PATH 或 WinRAR 安装目录中",
    )
}

fn find_tool() -> Option<PathBuf> {
    let candidates = [
        "C:\\Program Files\\7-Zip\\7z.exe",
        "C:\\Program Files (x86)\\7-Zip\\7z.exe",
        "D:\\7z\\7-Zip\\7z.exe",
    ];
    for candidate in candidates {
        if std::path::Path::new(candidate).is_file() {
            return Some(PathBuf::from(candidate));
        }
    }
    if seven_zip(std::path::Path::new("7z.exe")).arg("i").output().is_ok() {
        return Some(PathBuf::from("7z.exe"));
    }
    if let Ok(paths) = std::env::var("PATH") {
        for dir in paths.split(';') {
            let candidate = PathBuf::from(dir).join("7z.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub(crate) fn tool() -> Result<PathBuf, CoreError> {
    if let Ok(cache) = SEVEN_ZIP.lock() {
        if let Some(cached) = cache.as_ref() {
            return cached.clone().ok_or_else(|| missing_tool());
        }
    }
    let found = find_tool();
    if let Ok(mut cache) = SEVEN_ZIP.lock() {
        *cache = Some(found.clone());
    }
    found.ok_or_else(missing_tool)
}

fn missing_tool() -> CoreError {
    CoreError::bad_request(
        "SEVEN_ZIP_MISSING",
        "未找到 7-Zip，请安装 7-Zip 或把 7z.exe 放到 PATH 中",
    )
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
        return Err(CoreError::bad_request("INVALID_ARCHIVE_PATH", "归档路径无效"));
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

    let flush = |path: &mut Option<String>, size: &mut u64, is_dir: &mut bool, mtime: &mut i64, out: &mut Vec<RawEntry>| {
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
        let line = line.trim_end();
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
            "Attributes" => {
                if value.starts_with('D') {
                    is_dir = true;
                }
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
        .args(["l", "-slt", "-ba", archive])
        .output()
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if !output.status.success() {
        return Err(CoreError::bad_request(
            "ARCHIVE_UNREADABLE",
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    Ok(parse_slt(&String::from_utf8_lossy(&output.stdout)))
}

fn to_entry(location: &Location, raw: &RawEntry) -> Entry {
    let name = raw.path.split('\\').last().unwrap_or(&raw.path).to_string();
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
        return Err(CoreError::bad_request("ARCHIVE_UNREADABLE", "无法读取归档中的文件"));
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
    command.args(["l", "-slt", "-ba"]);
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
    let stdout = String::from_utf8_lossy(&output.stdout);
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
        .args(["t", "-bso0", "-bd", &format!("-p{password}"), archive, entry])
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
    if format == "rar" {
        let tool = rar_tool()?;
        let mut command = seven_zip(&tool);
        command.arg("a").arg("-r").arg("-y");
        if !password.is_empty() {
            command.arg(if encrypt_names {
                format!("-hp{password}")
            } else {
                format!("-p{password}")
            });
        }
        command.arg(&destination);
        for source in sources {
            command.arg(source);
        }
        let output = command
            .output()
            .map_err(|error| CoreError::internal(error.to_string()))?;
        if !output.status.success() && !Path::new(&destination).exists() {
            return Err(CoreError::bad_request(
                "ARCHIVE_FAILED",
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }
    } else {
        let tool = tool()?;
        let mut command = seven_zip(&tool);
        command.arg("a").arg("-y").arg(format!("-t{format}"));
        if !password.is_empty() {
            command.arg(format!("-p{password}"));
            if format == "zip" {
                command.arg("-mem=AES256");
            }
            if format == "7z" && encrypt_names {
                command.arg("-mhe=on");
            }
        }
        command.arg(&destination);
        for source in sources {
            command.arg(source);
        }
        let output = command
            .output()
            .map_err(|error| CoreError::internal(error.to_string()))?;
        if !output.status.success() {
            return Err(CoreError::bad_request(
                "ARCHIVE_FAILED",
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }
    }

    if !Path::new(&destination).exists() {
        return Err(CoreError::internal("压缩包没有创建成功"));
    }
    Ok(destination)
}

/// Delete entries addressed by their virtual `archive://…|inner` paths.
pub fn delete_entries(paths: &[String], password: &str) -> Result<u32, CoreError> {
    if paths.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "没有选中要删除的归档项目"));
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
        let format = extension_of(&file_name_of(&archive));
        let probe = encrypted_entry(&archive, password)?;
        let encrypted = probe.is_some();
        if let Some(entry) = probe.as_deref() {
            if password.is_empty() {
                return Err(password_required(false));
            }
            verify_password(&archive, entry, password)?;
        }
        if format == "rar" {
            let tool = rar_tool()?;
            let mut command = seven_zip(&tool);
            command.arg("d").arg("-r").arg("-y");
            if encrypted {
                command.arg(format!("-p{password}"));
            }
            command.arg(&archive);
            for inner in &inners {
                command.arg(inner);
            }
            let output = command
                .output()
                .map_err(|error| CoreError::internal(error.to_string()))?;
            if !output.status.success() {
                return Err(command_failed(&String::from_utf8_lossy(&output.stderr)));
            }
        } else {
            let tool = tool()?;
            let mut command = seven_zip(&tool);
            command.arg("d").arg("-r").arg("-y");
            if encrypted {
                command.arg(format!("-p{password}"));
            }
            command.arg(&archive);
            for inner in &inners {
                command.arg(inner);
            }
            let output = command
                .output()
                .map_err(|error| CoreError::internal(error.to_string()))?;
            if !output.status.success() {
                return Err(command_failed(&String::from_utf8_lossy(&output.stderr)));
            }
        }
        removed += inners.len() as u32;
    }
    Ok(removed)
}

fn copy_into_staging(source: &Path, destination: &Path) -> Result<(), CoreError> {
    let metadata = fs::symlink_metadata(source)
        .map_err(|error| CoreError::internal(error.to_string()))?;
    if metadata.file_type().is_symlink() {
        return Ok(());
    }
    if metadata.is_dir() {
        fs::create_dir_all(destination)
            .map_err(|error| CoreError::internal(error.to_string()))?;
        for child in fs::read_dir(source)
            .map_err(|error| CoreError::internal(error.to_string()))?
            .flatten()
        {
            copy_into_staging(&child.path(), &destination.join(child.file_name()))?;
        }
        return Ok(());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| CoreError::internal(error.to_string()))?;
    }
    if fs::hard_link(source, destination).is_err() {
        fs::copy(source, destination)
            .map_err(|error| CoreError::internal(error.to_string()))?;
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
    let format = extension_of(&file_name_of(&archive));
    let probe = encrypted_entry(&archive, password)?;
    let encrypted = probe.is_some();
    if let Some(entry) = probe.as_deref() {
        if password.is_empty() {
            return Err(password_required(false));
        }
        verify_password(&archive, entry, password)?;
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let staging = std::env::temp_dir().join(format!(
        "oriel-archive-{}-{stamp}",
        std::process::id()
    ));
    fs::create_dir_all(&staging)
        .map_err(|error| CoreError::internal(error.to_string()))?;

    let result = (|| -> Result<u32, CoreError> {
        let mut added = 0u32;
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
            added += 1;
        }
        if relative.is_empty() {
            return Err(CoreError::bad_request("INVALID_BODY", "没有可添加的项目"));
        }

        if format == "rar" {
            let tool = rar_tool()?;
            let mut command = seven_zip(&tool);
            command.current_dir(&staging).arg("a").arg("-r").arg("-y");
            if encrypted {
                command.arg(format!("-p{password}"));
            }
            command.arg(&archive);
            for item in &relative {
                command.arg(item);
            }
            let output = command
                .output()
                .map_err(|error| CoreError::internal(error.to_string()))?;
            if !output.status.success() {
                return Err(command_failed(&String::from_utf8_lossy(&output.stderr)));
            }
        } else {
            let tool = tool()?;
            let mut command = seven_zip(&tool);
            command
                .current_dir(&staging)
                .arg("a")
                .arg("-y")
                .arg(format!("-t{format}"));
            if encrypted {
                command.arg(format!("-p{password}"));
            }
            command.arg(&archive);
            for item in &relative {
                command.arg(item);
            }
            let output = command
                .output()
                .map_err(|error| CoreError::internal(error.to_string()))?;
            if !output.status.success() {
                return Err(command_failed(&String::from_utf8_lossy(&output.stderr)));
            }
        }
        Ok(added)
    })();

    let _ = fs::remove_dir_all(&staging);
    result
}

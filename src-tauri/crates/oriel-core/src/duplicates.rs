//! Duplicate-file detection: enumerate files, group by size, then hash only
//! the size collisions. Empty files are ignored because every empty file would
//! otherwise become an uninteresting duplicate group.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::{paths, CoreError, Result};

const MAX_FILES: usize = 250_000;
const CHUNK: usize = 1 << 20;

#[derive(Clone)]
struct FileMeta {
    path: PathBuf,
    name: String,
    size: u64,
    mtime_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub mtime_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub size: u64,
    pub files: Vec<DuplicateFile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateReport {
    pub groups: Vec<DuplicateGroup>,
    pub scanned: usize,
    pub candidates: usize,
    pub truncated: bool,
}

fn skip_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "$recycle.bin"
            | "system volume information"
            | ".git"
            | ".svn"
            | ".hg"
            | "node_modules"
    )
}

fn modified_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .ok()
        .and_then(|meta| meta.modified().ok())
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn collect(roots: &[String], truncated: &mut bool) -> (Vec<FileMeta>, usize) {
    let mut stack: Vec<PathBuf> = roots.iter().map(PathBuf::from).collect();
    let mut seen_dirs: HashSet<PathBuf> = HashSet::new();
    let mut seen_files: HashSet<PathBuf> = HashSet::new();
    let mut files: Vec<FileMeta> = Vec::new();
    let mut scanned = 0usize;

    while let Some(directory) = stack.pop() {
        if files.len() >= MAX_FILES {
            *truncated = true;
            break;
        }
        if !seen_dirs.insert(directory.clone()) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&directory) else {
            continue;
        };
        for child in entries.flatten() {
            let path = child.path();
            let Ok(metadata) = fs::symlink_metadata(&path) else {
                continue;
            };
            if metadata.file_type().is_symlink() {
                continue;
            }
            if metadata.is_dir() {
                let name = child.file_name().to_string_lossy().to_string();
                if !skip_dir(&name) {
                    stack.push(path);
                }
                continue;
            }
            if !metadata.is_file() {
                continue;
            }
            scanned += 1;
            let size = metadata.len();
            if size == 0 || !seen_files.insert(path.clone()) {
                continue;
            }
            files.push(FileMeta {
                name: child.file_name().to_string_lossy().to_string(),
                path,
                size,
                mtime_ms: modified_ms(&child.path()),
            });
            if files.len() >= MAX_FILES {
                *truncated = true;
                break;
            }
        }
    }

    (files, scanned)
}

fn hash_file(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; CHUNK];
    loop {
        let read = file.read(&mut buffer).ok()?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Some(format!("{:x}", hasher.finalize()))
}

/// Find duplicate files under `roots`. The result is bounded to keep a runaway
/// whole-disk scan from exhausting memory.
pub fn find(roots: &[String]) -> Result<DuplicateReport> {
    if roots.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "没有选择要扫描的位置"));
    }
    let mut normalized = Vec::with_capacity(roots.len());
    for root in roots {
        normalized.push(paths::normalize(root)?);
    }

    let mut truncated = false;
    let (files, scanned) = collect(&normalized, &mut truncated);

    let mut by_size: HashMap<u64, Vec<FileMeta>> = HashMap::new();
    for file in files {
        by_size.entry(file.size).or_default().push(file);
    }

    let candidates: Vec<FileMeta> = by_size
        .into_values()
        .filter(|group| group.len() > 1)
        .flatten()
        .collect();
    let candidate_count = candidates.len();

    let hashed: Vec<(u64, String, FileMeta)> = candidates
        .into_par_iter()
        .filter_map(|file| {
            hash_file(&file.path).map(|hash| (file.size, hash, file))
        })
        .collect();

    let mut grouped: HashMap<(u64, String), Vec<FileMeta>> = HashMap::new();
    for (size, hash, file) in hashed {
        grouped.entry((size, hash)).or_default().push(file);
    }

    let mut groups: Vec<DuplicateGroup> = grouped
        .into_iter()
        .filter(|(_, files)| files.len() > 1)
        .map(|((size, hash), mut files)| {
            // Oldest first: the original copy is usually the one to keep, and
            // the page uses the first file as the default keeper.
            files.sort_by(|left, right| {
                left.mtime_ms
                    .cmp(&right.mtime_ms)
                    .then_with(|| left.path.cmp(&right.path))
            });
            DuplicateGroup {
                hash,
                size,
                files: files
                    .into_iter()
                    .map(|file| DuplicateFile {
                        path: file.path.to_string_lossy().to_string(),
                        name: file.name,
                        size: file.size,
                        mtime_ms: file.mtime_ms,
                    })
                    .collect(),
            }
        })
        .collect();

    groups.sort_by(|left, right| {
        let left_waste = left.size.saturating_mul(left.files.len() as u64 - 1);
        let right_waste = right
            .size
            .saturating_mul(right.files.len() as u64 - 1);
        right_waste.cmp(&left_waste)
    });

    Ok(DuplicateReport {
        groups,
        scanned,
        candidates: candidate_count,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::find;
    use std::fs;
    use std::time::{Duration, SystemTime};

    #[test]
    fn groups_list_the_oldest_copy_first() {
        let root = std::env::temp_dir().join(format!(
            "oriel-duplicates-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        let older = root.join("older.txt");
        let newer = root.join("newer.txt");
        fs::write(&older, b"same bytes").unwrap();
        fs::write(&newer, b"same bytes").unwrap();

        let now = SystemTime::now();
        let older_time = now - Duration::from_secs(7_200);
        let newer_time = now - Duration::from_secs(3_600);
        for (path, time) in [(&older, older_time), (&newer, newer_time)] {
            let file = fs::OpenOptions::new().write(true).open(path).unwrap();
            file.set_times(fs::FileTimes::new().set_modified(time))
                .unwrap();
        }

        let report = find(&[root.to_string_lossy().to_string()]).unwrap();
        assert_eq!(report.groups.len(), 1);
        assert_eq!(report.groups[0].files[0].name, "older.txt");
        assert_eq!(report.groups[0].files[1].name, "newer.txt");

        fs::remove_dir_all(&root).ok();
    }
}

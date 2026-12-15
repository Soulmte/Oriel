use std::sync::Arc;

use oriel_core::entry;
use oriel_core::fsops::{self, Control};
use oriel_core::paths::{self, join};
use oriel_core::CoreError;

use super::{new_id, register, RetrySpec, Task, TaskState, TransferItem, TransferSnapshot};

fn unique_path(directory: &str, name: &str) -> String {
    let ext = match name.rfind('.') {
        Some(index) if index > 0 => name[index..].to_string(),
        _ => String::new(),
    };
    let stem = &name[..name.len() - ext.len()];
    for index in 1..1000 {
        let candidate = join(directory, &format!("{stem} ({index}){ext}"));
        if !entry::exists(&candidate) {
            return candidate;
        }
    }
    join(
        directory,
        &format!("{stem} ({}){ext}", oriel_core::now_millis()),
    )
}

fn resolve_destination(source: &str, target: &str, policy: &str) -> Option<String> {
    let name = paths::file_name_of(source);
    let destination = join(target, &name);
    if !entry::exists(&destination) {
        return Some(destination);
    }
    match policy {
        "overwrite" => Some(destination),
        "skip" => None,
        _ => Some(unique_path(target, &name)),
    }
}

fn estimate_bytes(items: &[TransferItem], control: &dyn Control) -> Result<u64, CoreError> {
    fn walk(target: &str, control: &dyn Control) -> Result<u64, CoreError> {
        control.checkpoint()?;
        let Ok(stat) = entry::stat(target) else {
            return Ok(0);
        };
        if stat.kind != "directory" {
            return Ok(stat.size);
        }
        let mut total = 0u64;
        for item in entry::enumerate(target).unwrap_or_default() {
            if item.is_link() {
                continue;
            }
            let size = if item.is_dir() {
                walk(&join(target, &item.name), control)?
            } else {
                item.size
            };
            total = total.saturating_add(size);
        }
        Ok(total)
    }
    items.iter().try_fold(0u64, |total, item| {
        Ok(total.saturating_add(walk(&item.source, control)?))
    })
}

fn remove_if_exists(target: &str) {
    if entry::exists(target) {
        let _ = fsops::remove_permanent(target);
    }
}

fn run(
    kind: &'static str,
    sources: Vec<String>,
    target: String,
    policy: &'static str,
    state: Arc<TaskState>,
) {
    state.start();

    let mut items: Vec<_> = sources
        .into_iter()
        .map(|source| TransferItem {
            source,
            status: "pending",
            destination: None,
            replaced: false,
            snapshot: None,
        })
        .collect();

    if kind == "copy" {
        match estimate_bytes(&items, state.as_ref()) {
            Ok(total) => state.set(|task| task.bytes_total = total),
            Err(error) => {
                finish(&state, "cancelled", Some(error.message), items);
                return;
            }
        }
    }

    for item in &mut items {
        let source = &item.source;
        if let Err(error) = state.checkpoint() {
            item.status = "cancelled";
            finish(&state, "cancelled", Some(error.message), items);
            return;
        }
        state.set(|task| {
            task.current = Some(paths::file_name_of(source));
        });

        let destination = match resolve_destination(source, &target, policy) {
            Some(destination) => destination,
            None => {
                item.status = "skipped";
                state.set(|task| task.done += 1);
                continue;
            }
        };

        let replacing = policy == "overwrite" && entry::exists(&destination);
        item.destination = Some(destination.clone());
        item.replaced = replacing;
        let result = transfer_one(source, &destination, &target, kind, replacing, &state);
        if let Err(error) = result {
            let status = if error.status == 499 {
                "cancelled"
            } else {
                "failed"
            };
            item.status = if error.code == "CHECK_TRANSFER" {
                "review"
            } else {
                status
            };
            finish(&state, status, Some(error.message), items);
            return;
        }
        item.status = "completed";
        item.snapshot = entry::stat(&destination)
            .ok()
            .map(|entry| TransferSnapshot {
                kind: entry.kind,
                size: entry.size,
                mtime_ms: entry.mtime_ms,
                birthtime_ms: entry.birthtime_ms,
            });
        state.set(|task| {
            task.created.push(destination);
            task.done += 1;
        });
    }
    finish(&state, "done", None, items);
}

fn transfer_one(
    source: &str,
    destination: &str,
    target: &str,
    kind: &str,
    replacing: bool,
    state: &TaskState,
) -> Result<(), CoreError> {
    let source_path = std::fs::canonicalize(source)?;
    if std::fs::canonicalize(target)?.starts_with(&source_path)
        || (replacing && source_path.starts_with(std::fs::canonicalize(destination)?))
    {
        return Err(CoreError::internal(
            "无法将项目传输到自身或替换其上级目录".to_string(),
        ));
    }
    // A private staging directory keeps cleanup away from pre-existing files.
    let work = join(target, &format!(".oriel-{}", new_id()));
    std::fs::create_dir(&work)?;
    let staged = join(&work, "new");
    let backup = join(&work, "old");
    let moving = kind == "move";
    let mut cross_volume = false;
    let copy = || fsops::copy_tree(source, &staged, state, &mut |bytes| state.add_bytes(bytes));
    let result = if moving {
        match fsops::rename_exclusive(source, &staged) {
            Ok(()) => Ok(()),
            Err(error) if error.raw_os_error() == Some(17) => {
                cross_volume = true;
                copy()
            }
            Err(error) => Err(CoreError::from(error)),
        }
    } else {
        copy()
    };
    if let Err(mut error) = result {
        if !moving || cross_volume {
            remove_if_exists(&staged);
        }
        if std::fs::remove_dir(&work).is_err() {
            error.message.push_str(&format!("，请检查暂存目录 {work}"));
        }
        return Err(error);
    }
    let commit = || -> std::io::Result<()> {
        if replacing {
            fsops::rename_exclusive(destination, &backup)?;
        }
        if let Err(error) = fsops::rename_exclusive(&staged, destination) {
            if replacing {
                fsops::rename_exclusive(&backup, destination)?;
            }
            return Err(error);
        }
        Ok(())
    };
    if let Err(error) = commit() {
        if moving && !cross_volume {
            let _ = fsops::rename_exclusive(&staged, source);
        } else {
            remove_if_exists(&staged);
        }
        let mut message = format!("无法提交文件：{error}");
        if std::fs::remove_dir(&work).is_err() {
            message.push_str(&format!("，请检查恢复目录 {work}"));
        }
        return Err(CoreError::internal(message));
    }
    if cross_volume {
        if let Err(error) = fsops::remove_permanent(source) {
            return Err(CoreError::new(
                500,
                "CHECK_TRANSFER",
                format!(
                    "目标已写入 {destination}，源文件清理失败，请核对源目录和暂存目录 {work}：{}",
                    error.message
                ),
            ));
        }
    }
    if replacing {
        remove_if_exists(&backup);
    }
    let _ = std::fs::remove_dir(work);
    Ok(())
}

fn finish(
    state: &TaskState,
    status: &'static str,
    error: Option<String>,
    items: Vec<TransferItem>,
) {
    state.set(|task| {
        task.items = items;
        task.status = status;
        task.current = None;
        task.error = error;
    });
}

pub fn create_transfer(kind: &str, sources: Vec<String>, target: String, policy: &str) -> Task {
    let kind: &'static str = if kind == "move" { "move" } else { "copy" };
    let policy: &'static str = match policy {
        "overwrite" => "overwrite",
        "skip" => "skip",
        "keep-both" => "keep-both",
        _ => "rename",
    };
    let retry = RetrySpec {
        target: target.clone(),
        policy,
    };
    let (task, state) = register(kind, sources.len(), None, Some(retry));
    std::thread::spawn(move || run(kind, sources, target, policy, state));

    task
}

pub fn find_conflicts(sources: &[String], target: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for source in sources {
        let destination = join(target, &paths::file_name_of(source));
        if entry::exists(&destination) {
            out.push((source.clone(), destination));
        }
    }
    out
}

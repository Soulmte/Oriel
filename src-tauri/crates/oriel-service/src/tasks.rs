//! Background copy/move queue.
//!
//! A transfer returns a task id immediately and streams progress over the
//! event channel. Cancellation and pause are checked between 1 MiB blocks, and
//! an overwrite stages the new tree so a failed copy never destroys the
//! existing entry.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::broadcast;

use oriel_core::fsops::Control;
use oriel_core::CoreError;

mod download;
mod transfer;

pub use download::create_download;
pub use transfer::{create_transfer, find_conflicts};

const PROGRESS_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferItem {
    source: String,
    status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    destination: Option<String>,
    replaced: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<TransferSnapshot>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferSnapshot {
    kind: &'static str,
    size: u64,
    mtime_ms: i64,
    birthtime_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub revision: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<TransferItem>,
    pub id: String,
    pub kind: &'static str,
    pub status: &'static str,
    pub total: usize,
    pub done: usize,
    pub current: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub created: Vec<String>,
    pub bytes_done: u64,
    pub bytes_total: u64,
}

pub struct TaskState {
    retry: Option<RetrySpec>,
    task: Mutex<Task>,
    cancelled: AtomicBool,
    paused: AtomicBool,
    last_publish: Mutex<Instant>,
}

impl TaskState {
    fn snapshot(&self) -> Task {
        self.task
            .lock()
            .map(|task| task.clone())
            .unwrap_or_else(|_| Task {
                id: String::new(),
                kind: "copy",
                status: "failed",
                total: 0,
                done: 0,
                current: None,
                error: Some("任务状态不可用".to_string()),
                revision: 0,
                items: Vec::new(),
                created: Vec::new(),
                bytes_done: 0,
                bytes_total: 0,
            })
    }

    fn publish(&self) {
        let task = self.snapshot();
        if !task.id.is_empty() {
            let _ = EVENTS.send(task);
        }
    }

    fn add_bytes(&self, bytes: u64) {
        if let Ok(mut task) = self.task.lock() {
            task.bytes_done = task.bytes_done.saturating_add(bytes);
            task.revision += 1;
        }
        let should_publish = self
            .last_publish
            .lock()
            .map(|mut at| {
                if at.elapsed() >= PROGRESS_INTERVAL {
                    *at = Instant::now();
                    true
                } else {
                    false
                }
            })
            .unwrap_or(false);
        if should_publish {
            self.publish();
        }
    }

    fn update(&self, job: impl FnOnce(&mut Task)) -> bool {
        let Ok(mut task) = self.task.lock() else {
            return false;
        };
        if matches!(task.status, "done" | "failed" | "cancelled") {
            return false;
        }
        job(&mut task);
        task.revision += 1;
        let event = task.clone();
        drop(task);
        let _ = EVENTS.send(event);
        true
    }

    fn start(&self) {
        self.set(|task| {
            if task.status == "queued" {
                task.status = "running";
            }
        });
    }

    fn set(&self, job: impl FnOnce(&mut Task)) {
        self.update(job);
    }
}

impl Control for TaskState {
    fn check(&self) -> Result<(), CoreError> {
        if self.cancelled.load(Ordering::Relaxed) {
            return Err(CoreError::new(499, "CANCELLED", "已取消"));
        }
        Ok(())
    }

    fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }
}

// Source paths live in the final item results. Keep only the retry options here.
struct RetrySpec {
    target: String,
    policy: &'static str,
}

static REGISTRY: LazyLock<Mutex<HashMap<String, Arc<TaskState>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static EVENTS: LazyLock<broadcast::Sender<Task>> = LazyLock::new(|| {
    let (sender, _) = broadcast::channel(256);
    sender
});

pub fn subscribe() -> broadcast::Receiver<Task> {
    EVENTS.subscribe()
}

fn register(
    kind: &'static str,
    total: usize,
    current: Option<String>,
    retry: Option<RetrySpec>,
) -> (Task, Arc<TaskState>) {
    let task = Task {
        id: new_id(),
        kind,
        total,
        current,
        status: "queued",
        done: 0,
        error: None,
        revision: 0,
        items: Vec::new(),
        created: Vec::new(),
        bytes_done: 0,
        bytes_total: 0,
    };
    let state = Arc::new(TaskState {
        retry,
        task: Mutex::new(task.clone()),
        cancelled: AtomicBool::new(false),
        paused: AtomicBool::new(false),
        last_publish: Mutex::new(Instant::now()),
    });
    if let Ok(mut registry) = REGISTRY.lock() {
        registry.insert(task.id.clone(), Arc::clone(&state));
    }
    let _ = EVENTS.send(task.clone());
    (task, state)
}

fn lookup(id: &str) -> Option<Arc<TaskState>> {
    REGISTRY.lock().ok()?.get(id).cloned()
}

pub fn get(id: &str) -> Option<Task> {
    Some(lookup(id)?.snapshot())
}

pub fn cancel(id: &str) -> bool {
    let Some(state) = lookup(id) else {
        return false;
    };
    state.cancelled.store(true, Ordering::Relaxed);
    state.paused.store(false, Ordering::Relaxed);
    true
}

fn set_paused(id: &str, paused: bool) -> bool {
    let Some(state) = lookup(id) else {
        return false;
    };
    state.update(|task| {
        state.paused.store(paused, Ordering::Relaxed);
        task.status = if paused { "paused" } else { "running" };
    })
}

pub fn pause(id: &str) -> bool {
    set_paused(id, true)
}

pub fn resume(id: &str) -> bool {
    set_paused(id, false)
}

pub fn retry(id: &str) -> Option<Task> {
    let state = lookup(id)?;
    let retry = state.retry.as_ref()?;
    let task = state.task.lock().ok()?;
    if !matches!(task.status, "failed" | "cancelled") {
        return None;
    }
    let sources: Vec<_> = task
        .items
        .iter()
        .filter(|item| matches!(item.status, "failed" | "cancelled" | "pending"))
        .map(|item| item.source.clone())
        .collect();
    let kind = task.kind;
    drop(task);
    if sources.is_empty() {
        return None;
    }
    Some(create_transfer(
        kind,
        sources,
        retry.target.clone(),
        retry.policy,
    ))
}

fn new_id() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let count = COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
    format!("{:x}-{:x}", oriel_core::now_millis(), count)
}

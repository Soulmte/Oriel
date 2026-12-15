//! Persistent name index (Phase 1).
//!
//! A SQLite FTS5 table stores visible file names and paths, one row per entry.
//! Whole-volume searches with three or more characters per token can then be
//! answered from the index; everything else (short tokens, hidden entries,
//! folder-scoped searches) keeps using the live walker.
//!
//! The index is built lazily the first time a volume is searched, then kept in
//! sync with a recursive `ReadDirectoryChangesW` watcher. It deliberately
//! ignores hidden entries so a stale index can never leak them into a default
//! search.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::entry::{self, Entry};
use crate::paths::{extension_of, join};
use crate::search::Query;

const SCHEMA_VERSION: &str = "3";
const BATCH_ROWS: usize = 2_000;
const SKIP_NAMES: [&str; 5] = [
    "$recycle.bin",
    "system volume information",
    "$winreagent",
    "config.msi",
    "$windows.~bt",
];

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeStatus {
    pub root: String,
    /// missing | building | ready | error
    pub state: String,
    pub scanned: u64,
    pub indexed: u64,
    pub updated_ms: i64,
    pub error: Option<String>,
    pub watching: bool,
}

pub struct IndexQueryResult {
    pub entries: Vec<Entry>,
    pub truncated: bool,
}

struct ManagerState {
    statuses: HashMap<String, VolumeStatus>,
    building: HashSet<String>,
    watchers: HashMap<String, RecommendedWatcher>,
}

pub struct IndexManager {
    db_path: PathBuf,
    state: Mutex<ManagerState>,
    events: mpsc::Sender<IndexEvent>,
}

enum IndexEvent {
    Upsert(Vec<String>),
    Remove(Vec<String>),
    Rename(String, String),
}

static MANAGER: LazyLock<IndexManager> = LazyLock::new(IndexManager::new);

pub fn manager() -> &'static IndexManager {
    &MANAGER
}

fn db_path() -> PathBuf {
    if let Ok(path) = std::env::var("ORIEL_INDEX_PATH") {
        let text = path.trim();
        if !text.is_empty() {
            return PathBuf::from(text);
        }
    }
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    base.join("Oriel").join("search-index.db")
}

fn open_db(path: &Path) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;
    connection.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA synchronous=NORMAL;
         PRAGMA temp_store=MEMORY;
         PRAGMA busy_timeout=4000;",
    )?;
    Ok(connection)
}

fn init_schema(connection: &mut Connection) -> rusqlite::Result<()> {
    let tx = connection.transaction()?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    )?;
    let version: Option<String> = tx
        .query_row("SELECT value FROM meta WHERE key='schema'", [], |row| {
            row.get(0)
        })
        .optional()?;
    let rebuild = version.as_deref() != Some(SCHEMA_VERSION);
    if rebuild {
        tx.execute_batch(
            "DROP TABLE IF EXISTS entries_fts;
             DROP TABLE IF EXISTS entries;
             DROP TABLE IF EXISTS volumes;",
        )?;
    }
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS volumes (
            volume TEXT PRIMARY KEY,
            root TEXT NOT NULL,
            state TEXT NOT NULL,
            scanned INTEGER NOT NULL DEFAULT 0,
            indexed INTEGER NOT NULL DEFAULT 0,
            updated_ms INTEGER NOT NULL DEFAULT 0,
            error TEXT
         );
         CREATE TABLE IF NOT EXISTS entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            volume TEXT NOT NULL,
            path TEXT NOT NULL COLLATE NOCASE UNIQUE,
            name TEXT NOT NULL,
            ext TEXT NOT NULL,
            kind INTEGER NOT NULL,
            size INTEGER NOT NULL,
            mtime_ms INTEGER NOT NULL,
            readonly INTEGER NOT NULL DEFAULT 0,
            is_link INTEGER NOT NULL DEFAULT 0
         );
         CREATE INDEX IF NOT EXISTS entries_volume ON entries(volume);
         CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
            name, tokenize='trigram'
         );",
    )?;
    if rebuild {
        tx.execute(
            "INSERT OR REPLACE INTO meta(key, value) VALUES('schema', ?1)",
            [SCHEMA_VERSION],
        )?;
    }
    tx.commit()
}

/// Normalized lookup key: forward slashes, lower case, no trailing separator.
pub fn path_key(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

fn volume_root(root: &str) -> Option<String> {
    let root = root.trim_end_matches(['\\', '/']);
    if root.len() == 2 && root.as_bytes()[1] == b':' {
        Some(format!("{root}\\"))
    } else if root.len() >= 3 && root.as_bytes()[1] == b':' {
        Some(format!("{}\\", &root[..2]))
    } else {
        None
    }
}

fn volume_key(root: &str) -> Option<String> {
    let root = root.trim_end_matches(['\\', '/']);
    if root.len() >= 2 && root.as_bytes()[1] == b':' {
        Some(root[..2].to_ascii_lowercase())
    } else {
        None
    }
}

#[cfg(test)]
fn parent_dir(path: &str) -> Option<String> {
    let trimmed = path.trim_end_matches(['\\', '/']);
    if trimmed.len() <= 2 && trimmed.as_bytes().get(1) == Some(&b':') {
        return None;
    }
    let index = trimmed.rfind(['\\', '/'])?;
    if index == 2 && trimmed.as_bytes().get(1) == Some(&b':') {
        return Some(format!("{}\\", &trimmed[..2]));
    }
    Some(trimmed[..index].to_string())
}

struct IndexRow {
    volume: String,
    path: String,
    name: String,
    ext: String,
    is_dir: bool,
    size: u64,
    mtime_ms: i64,
    readonly: bool,
}

// Both the scanner and watcher exclude links. Preserve row IDs on updates.
fn write_rows(connection: &mut Connection, rows: &[IndexRow]) -> rusqlite::Result<()> {
    if rows.is_empty() {
        return Ok(());
    }
    let tx = connection.transaction()?;
    {
        let mut entry = tx.prepare_cached(
            "INSERT INTO entries (volume, path, name, ext, kind, size, mtime_ms, readonly, is_link)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)
             ON CONFLICT(path) DO UPDATE SET
                volume=excluded.volume, path=excluded.path, name=excluded.name,
                ext=excluded.ext, kind=excluded.kind, size=excluded.size,
                mtime_ms=excluded.mtime_ms, readonly=excluded.readonly, is_link=0
             RETURNING id",
        )?;
        let mut fts =
            tx.prepare_cached("INSERT OR REPLACE INTO entries_fts(rowid, name) VALUES (?1, ?2)")?;
        for row in rows {
            let id: i64 = entry.query_row(
                params![
                    row.volume,
                    row.path,
                    row.name,
                    row.ext,
                    row.is_dir,
                    row.size,
                    row.mtime_ms,
                    row.readonly
                ],
                |result| result.get(0),
            )?;
            fts.execute(params![id, row.name])?;
        }
    }
    tx.commit()
}

struct BuildStats {
    scanned: u64,
    indexed: u64,
}

fn build_volume(manager: &IndexManager, root: &str) -> Result<(), String> {
    let mut connection = open_db(&manager.db_path).map_err(|error| error.to_string())?;
    let key = volume_key(root).ok_or_else(|| "不是本地磁盘".to_string())?;

    // Drop the previous contents; FTS rows are keyed by entries.id.
    {
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "DELETE FROM entries_fts WHERE rowid IN
                    (SELECT id FROM entries WHERE volume = ?1)",
                params![key],
            )
            .map_err(|error| error.to_string())?;
        transaction
            .execute("DELETE FROM entries WHERE volume = ?1", params![key])
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "INSERT INTO volumes(volume, root, state, scanned, indexed, updated_ms, error)
                 VALUES (?1, ?2, 'building', 0, 0, 0, NULL)
                 ON CONFLICT(volume) DO UPDATE SET
                    root=excluded.root, state='building', scanned=0,
                    indexed=0, updated_ms=0, error=NULL",
                params![key, root],
            )
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())?;
    }

    let mut stack = vec![root.to_string()];
    let mut stats = BuildStats {
        scanned: 0,
        indexed: 0,
    };
    let mut pending = Vec::with_capacity(BATCH_ROWS);

    while let Some(directory) = stack.pop() {
        let entries = match entry::enumerate(&directory) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for raw in entries {
            stats.scanned += 1;
            if raw.is_hidden() || raw.is_link() {
                continue;
            }
            let path = join(&directory, &raw.name);
            let is_dir = raw.is_dir();
            if is_dir
                && !SKIP_NAMES
                    .iter()
                    .any(|skip| raw.name.eq_ignore_ascii_case(skip))
            {
                stack.push(path.clone());
            }
            let Some(volume) = volume_key(&path) else {
                continue;
            };
            pending.push(IndexRow {
                volume,
                path,
                ext: if is_dir {
                    String::new()
                } else {
                    extension_of(&raw.name)
                },
                name: raw.name,
                is_dir,
                size: raw.size,
                mtime_ms: raw.mtime_ms,
                readonly: raw.attributes & 0x1 != 0,
            });
            stats.indexed += 1;
            if pending.len() >= BATCH_ROWS {
                write_rows(&mut connection, &pending).map_err(|error| error.to_string())?;
                pending.clear();
                manager.update_progress(&key, stats.scanned, stats.indexed);
            }
        }
    }
    if !pending.is_empty() {
        write_rows(&mut connection, &pending).map_err(|error| error.to_string())?;
    }

    let now = crate::now_millis();
    connection
        .execute(
            "UPDATE volumes SET state='ready', scanned=?1, indexed=?2,
                updated_ms=?3, error=NULL WHERE volume=?4",
            params![stats.scanned as i64, stats.indexed as i64, now, key],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

impl IndexManager {
    fn new() -> Self {
        let path = db_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let (events, receiver) = mpsc::channel::<IndexEvent>();
        let db = path.clone();
        std::thread::spawn(move || process_events(db, receiver));

        let mut statuses = HashMap::new();
        if let Ok(mut connection) = open_db(&path) {
            if init_schema(&mut connection).is_ok() {
                if let Ok(mut statement) = connection.prepare(
                    "SELECT volume, root, state, scanned, indexed, updated_ms, error FROM volumes",
                ) {
                    if let Ok(rows) = statement.query_map([], |row| {
                        Ok(VolumeStatus {
                            root: row.get(1)?,
                            state: row.get(2)?,
                            scanned: row.get::<_, i64>(3)?.max(0) as u64,
                            indexed: row.get::<_, i64>(4)?.max(0) as u64,
                            updated_ms: row.get(5)?,
                            error: row.get(6)?,
                            watching: false,
                        })
                    }) {
                        for status in rows.flatten() {
                            // An interrupted build left partial rows; force a
                            // fresh build next time instead of trusting it.
                            let mut status = status;
                            if status.state == "building" {
                                status.state = "error".to_string();
                                status.error =
                                    Some("上次索引未完成，将在下次搜索时重建".to_string());
                            }
                            statuses.insert(path_key(&status.root), status);
                        }
                    }
                }
            }
        }

        let manager = Self {
            db_path: path,
            state: Mutex::new(ManagerState {
                statuses,
                building: HashSet::new(),
                watchers: HashMap::new(),
            }),
            events,
        };
        manager.start_existing_watchers();
        manager
    }

    fn start_existing_watchers(&self) {
        let roots: Vec<String> = self
            .state
            .lock()
            .map(|state| {
                state
                    .statuses
                    .values()
                    .filter(|status| status.state == "ready")
                    .map(|status| status.root.clone())
                    .collect()
            })
            .unwrap_or_default();
        for root in roots {
            self.start_watcher(&root);
        }
    }

    fn update_progress(&self, volume: &str, scanned: u64, indexed: u64) {
        if let Ok(mut state) = self.state.lock() {
            for status in state.statuses.values_mut() {
                let Some(key) = volume_key(&status.root) else {
                    continue;
                };
                if key == volume {
                    status.scanned = scanned;
                    status.indexed = indexed;
                }
            }
        }
    }

    pub fn statuses(&self) -> Vec<VolumeStatus> {
        let mut list: Vec<VolumeStatus> = self
            .state
            .lock()
            .map(|state| {
                let watching: HashSet<String> = state.watchers.keys().cloned().collect();
                state
                    .statuses
                    .values()
                    .cloned()
                    .map(|mut status| {
                        status.watching = watching.contains(&path_key(&status.root));
                        status
                    })
                    .collect()
            })
            .unwrap_or_default();
        list.sort_by(|left, right| left.root.cmp(&right.root));
        list
    }

    pub fn status_for(&self, root: &str) -> Option<VolumeStatus> {
        let key = path_key(root);
        self.state
            .lock()
            .ok()
            .and_then(|state| state.statuses.get(&key).cloned())
    }

    fn start_watcher(&self, root: &str) {
        let key = path_key(root);
        {
            let state = match self.state.lock() {
                Ok(state) => state,
                Err(_) => return,
            };
            if state.watchers.contains_key(&key) {
                return;
            }
        }
        let sender = self.events.clone();
        let watcher = notify::recommended_watcher(move |result: Result<Event, notify::Error>| {
            let Ok(event) = result else {
                return;
            };
            let paths: Vec<String> = event
                .paths
                .iter()
                .map(|path| path.to_string_lossy().to_string())
                .collect();
            match &event.kind {
                EventKind::Remove(_) => {
                    let _ = sender.send(IndexEvent::Remove(paths));
                }
                EventKind::Modify(notify::event::ModifyKind::Name(_)) if paths.len() >= 2 => {
                    let _ = sender.send(IndexEvent::Rename(paths[0].clone(), paths[1].clone()));
                }
                EventKind::Access(_) => {}
                _ => {
                    let _ = sender.send(IndexEvent::Upsert(paths));
                }
            }
        });
        let Ok(mut watcher) = watcher else {
            return;
        };
        if watcher
            .watch(Path::new(root), RecursiveMode::Recursive)
            .is_err()
        {
            return;
        }
        if let Ok(mut state) = self.state.lock() {
            state.watchers.insert(key, watcher);
        }
    }

    /// Start a background build if this volume does not have a usable index.
    /// Returns `true` when the search may retry the index immediately.
    pub fn ensure_build(&'static self, root: &str) -> bool {
        if volume_key(root).is_none() {
            return false;
        }
        let Some(volume_root) = volume_root(root) else {
            return false;
        };
        if !crate::drives::is_fixed(&volume_root) {
            return false;
        }
        let key = path_key(root);
        {
            let Ok(mut state) = self.state.lock() else {
                return false;
            };
            if state.building.contains(&key) {
                return false;
            }
            if let Some(status) = state.statuses.get(&key) {
                if status.state == "ready" {
                    return true;
                }
            }
            state.building.insert(key.clone());
            state.statuses.insert(
                key.clone(),
                VolumeStatus {
                    root: volume_root.clone(),
                    state: "building".to_string(),
                    scanned: 0,
                    indexed: 0,
                    updated_ms: 0,
                    error: None,
                    watching: false,
                },
            );
        }

        let build_root = volume_root;
        let manager: &'static IndexManager = self;
        std::thread::spawn(move || {
            let result = build_volume(manager, &build_root);
            if let Ok(mut state) = manager.state.lock() {
                state.building.remove(&key);
                match &result {
                    Ok(()) => {
                        if let Some(status) = state.statuses.get_mut(&key) {
                            status.state = "ready".to_string();
                            status.updated_ms = crate::now_millis();
                            status.error = None;
                        }
                    }
                    Err(error) => {
                        if let Some(status) = state.statuses.get_mut(&key) {
                            status.state = "error".to_string();
                            status.error = Some(error.clone());
                        }
                    }
                }
            }
            if result.is_ok() {
                manager.start_watcher(&build_root);
            }
        });
        false
    }

    pub fn rebuild(&'static self, root: &str) {
        let key = path_key(root);
        if let Ok(mut state) = self.state.lock() {
            state.statuses.remove(&key);
        }
        self.ensure_build(root);
    }

    /// Try the index for a whole-volume search. `None` means “use the walker”.
    pub fn fast_query(
        &'static self,
        root: &str,
        query_text: &str,
        show_hidden: bool,
        limit: usize,
    ) -> Option<IndexQueryResult> {
        if show_hidden {
            return None;
        }
        let parsed = Query::parse(query_text)?;
        let tokens = parsed.tokens();
        // Path fallback only applies to multi-token queries; those keep using
        // the walker. Single-token searches are purely name-based, which is
        // exactly what the FTS index stores.
        if tokens.len() != 1 || tokens[0].chars().count() < 3 {
            return None;
        }
        let volume = volume_key(root)?;
        let key = path_key(root);
        let ready = self
            .state
            .lock()
            .ok()
            .and_then(|state| state.statuses.get(&key).map(|status| status.state.clone()))
            .is_some_and(|state| state == "ready");
        if !ready {
            return None;
        }

        let connection = open_db(&self.db_path).ok()?;
        let match_expression = format!("\"{}\"", tokens[0].replace('"', "\"\""));
        let candidate_limit = limit.saturating_mul(4).clamp(2_000, 80_000) as i64;
        let mut statement = connection
            .prepare(
                "SELECT e.path, e.name, e.kind, e.size, e.mtime_ms, e.ext,
                        e.readonly, e.is_link
                 FROM entries_fts
                 JOIN entries e ON e.id = entries_fts.rowid
                 WHERE entries_fts MATCH ?1 AND e.volume = ?2
                 LIMIT ?3",
            )
            .ok()?;
        let rows = statement
            .query_map(params![match_expression, volume, candidate_limit], |row| {
                let path: String = row.get(0)?;
                let name: String = row.get(1)?;
                let kind: i64 = row.get(2)?;
                let size: i64 = row.get(3)?;
                let mtime_ms: i64 = row.get(4)?;
                let ext: String = row.get(5)?;
                let readonly: i64 = row.get(6)?;
                let is_link: i64 = row.get(7)?;
                Ok(Entry {
                    name,
                    path,
                    kind: if kind == 1 { "directory" } else { "file" },
                    size: size.max(0) as u64,
                    mtime_ms,
                    birthtime_ms: mtime_ms,
                    ext,
                    hidden: false,
                    readonly: readonly != 0,
                    is_link: is_link != 0,
                    cloud: None,
                })
            })
            .ok()?;

        let mut names = Vec::new();
        let mut seen = HashSet::new();
        let mut candidates = 0usize;
        for entry in rows.flatten() {
            candidates += 1;
            if !parsed.filters_match(
                entry.kind == "directory",
                entry.size,
                entry.mtime_ms,
                &entry.ext,
            ) {
                continue;
            }
            if !seen.insert(path_key(&entry.path)) {
                continue;
            }
            if parsed.name_matches(&entry.name) {
                names.push(entry);
            }
        }

        let truncated = candidates as i64 >= candidate_limit || names.len() > limit;
        names.truncate(limit);
        Some(IndexQueryResult {
            entries: names,
            truncated,
        })
    }
}

fn remove_prefix(connection: &mut Connection, path: &str) -> rusqlite::Result<()> {
    let path = path.trim_end_matches(['\\', '/']);
    let prefix = format!("{path}\\");
    let transaction = connection.transaction()?;
    {
        let mut ids = transaction.prepare(
            "SELECT id FROM entries
             WHERE path = ?1 COLLATE NOCASE
                OR substr(path, 1, length(?2)) = ?2 COLLATE NOCASE",
        )?;
        let rows = ids.query_map(params![path, prefix], |row| row.get::<_, i64>(0))?;
        let mut delete_fts = transaction.prepare("DELETE FROM entries_fts WHERE rowid = ?1")?;
        let mut delete_entry = transaction.prepare("DELETE FROM entries WHERE id = ?1")?;
        for id in rows.flatten() {
            delete_fts.execute(params![id])?;
            delete_entry.execute(params![id])?;
        }
    }
    transaction.commit()
}

fn upsert_path(connection: &mut Connection, path: &str) -> rusqlite::Result<()> {
    if !Path::new(path).exists() {
        return remove_prefix(connection, path);
    }
    let stat = match entry::stat(path) {
        Ok(stat) => stat,
        Err(_) => return Ok(()),
    };
    if stat.hidden || stat.is_link {
        return remove_prefix(connection, path);
    }
    let Some(volume) = volume_key(path) else {
        return Ok(());
    };
    write_rows(
        connection,
        &[IndexRow {
            volume,
            path: path.to_owned(),
            name: stat.name,
            ext: stat.ext,
            is_dir: stat.kind == "directory",
            size: stat.size,
            mtime_ms: stat.mtime_ms,
            readonly: stat.readonly,
        }],
    )
}

fn reindex_tree(connection: &mut Connection, root: &str) -> rusqlite::Result<()> {
    // Upsert rather than plain insert: watcher events and a rename may race,
    // and the same path can legitimately be visited twice.
    upsert_path(connection, root)?;
    let mut stack = vec![root.to_string()];
    while let Some(directory) = stack.pop() {
        let entries = match entry::enumerate(&directory) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for raw in entries {
            let path = join(&directory, &raw.name);
            if raw.is_dir() && !raw.is_link() && !raw.is_hidden() {
                stack.push(path.clone());
            }
            upsert_path(connection, &path)?;
        }
    }
    Ok(())
}

fn apply_events(db: &Path, events: Vec<IndexEvent>) -> Result<(), String> {
    let mut connection = open_db(db).map_err(|error| error.to_string())?;
    for event in &events {
        let result = match event {
            IndexEvent::Upsert(paths) => paths
                .iter()
                .try_for_each(|path| upsert_path(&mut connection, path)),
            IndexEvent::Remove(paths) => paths
                .iter()
                .try_for_each(|path| remove_prefix(&mut connection, path)),
            IndexEvent::Rename(old, new) => (|| -> rusqlite::Result<()> {
                remove_prefix(&mut connection, old)?;
                if Path::new(new).exists() {
                    if entry::stat(new).is_ok_and(|stat| stat.kind == "directory") {
                        reindex_tree(&mut connection, new)?;
                    } else {
                        upsert_path(&mut connection, new)?;
                    }
                }
                Ok(())
            })(),
        };
        if let Err(error) = result {
            eprintln!("oriel search index watcher: {error}");
        }
    }
    Ok(())
}

fn process_events(db: PathBuf, receiver: mpsc::Receiver<IndexEvent>) {
    while let Ok(first) = receiver.recv() {
        let mut batch = vec![first];
        // Coalesce bursts: copies and deletes otherwise produce hundreds of
        // separate transactions.
        std::thread::sleep(Duration::from_millis(250));
        while let Ok(event) = receiver.try_recv() {
            batch.push(event);
        }
        if let Err(error) = apply_events(&db, batch) {
            eprintln!("oriel search index watcher: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_keys_are_stable() {
        assert_eq!(
            path_key("C:\\Users\\Test\\File.TXT"),
            "c:/users/test/file.txt"
        );
        assert_eq!(path_key("C:\\"), "c:");
    }

    #[test]
    fn parent_and_volume_helpers() {
        assert_eq!(
            parent_dir("C:\\Users\\File.txt").as_deref(),
            Some("C:\\Users")
        );
        assert_eq!(parent_dir("C:\\File.txt").as_deref(), Some("C:\\"));
        assert_eq!(volume_key("C:\\Users").as_deref(), Some("c:"));
        assert_eq!(volume_root("C:\\Users").as_deref(), Some("C:\\"));
    }
}

//! Name search with metadata filters.
//!
//! The walker asks Windows for a whole directory in one `FindFirstFileEx` call,
//! fans the work out over a few threads, and streams name matches as soon as
//! they are seen. Path-only matches are streamed on a separate event so the UI
//! can render them while still ranking name hits first.
//!
//! Free text combines with filters: `kind:image`, `ext:pdf,png`,
//! `size:>10mb`, `date:>2025-01-01`, `date:2024-06` and ranges such as
//! `size:1mb..10mb` / `date:2025-01-01..2025-02-01`.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use crate::entry::{enumerate, Entry};
use crate::paths::{extension_str, join, root_of};

pub const SEARCH_RESULT_LIMIT: usize = 500;
/// The streaming route can afford a deeper list than the one-shot helper.
pub const STREAM_RESULT_LIMIT: usize = 20_000;
pub const MAX_SCAN_ENTRIES: usize = 5_000_000;
pub const SEARCH_BUDGET: Duration = Duration::from_millis(10_000);
/// Maximum time a found entry may sit in a worker's buffer before streaming.
const MATCH_FLUSH_INTERVAL: Duration = Duration::from_millis(60);

/// Folders that are never worth walking and usually deny access anyway.
const SKIP_NAMES: [&str; 4] = [
    "$recycle.bin",
    "system volume information",
    "$winreagent",
    "config.msi",
];

const IMAGE_EXTS: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "tif", "tiff", "heic", "heif", "avif",
    "ico",
];
const VIDEO_EXTS: &[&str] = &[
    "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "mpg", "mpeg", "3gp",
];
const AUDIO_EXTS: &[&str] = &[
    "mp3", "wav", "flac", "aac", "ogg", "m4a", "wma", "opus", "aiff", "mid", "midi",
];
const DOCUMENT_EXTS: &[&str] = &[
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "markdown", "rtf", "odt",
    "ods", "odp", "csv", "json", "xml", "html", "htm", "epub",
];
const ARCHIVE_EXTS: &[&str] = &["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "iso", "cab"];

#[derive(Clone)]
pub struct SearchOptions {
    pub show_hidden: bool,
    pub limit: usize,
    pub budget: Duration,
    /// When searching a whole volume, walk this folder before the rest of the
    /// root. The current folder's results then arrive first without being
    /// scanned twice.
    pub priority: Option<String>,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            show_hidden: false,
            limit: SEARCH_RESULT_LIMIT,
            budget: SEARCH_BUDGET,
            priority: None,
        }
    }
}

pub struct SearchSummary {
    pub entries: Vec<Entry>,
    pub scanned: usize,
    pub truncated: bool,
    pub timed_out: bool,
    /// The walker hit its safety cap before covering the whole scope.
    pub scan_capped: bool,
    /// The result list hit the caller's limit.
    pub limit_reached: bool,
    /// Path-only matches exceeded the limit and were dropped.
    pub path_overflow: bool,
}

pub enum SearchEvent {
    Matches(Vec<Entry>),
    /// Lower-priority matches found through folder names; streamed separately
    /// so the UI can render them while still ranking name hits first.
    PathMatches(Vec<Entry>),
    Progress(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Image,
    Video,
    Audio,
    Document,
    Archive,
    Folder,
    File,
}

impl Kind {
    fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "image" | "img" | "pic" | "photo" | "图片" | "图像" => Some(Self::Image),
            "video" | "movie" | "视频" => Some(Self::Video),
            "audio" | "music" | "音频" | "音乐" => Some(Self::Audio),
            "document" | "doc" | "文档" => Some(Self::Document),
            "archive" | "zip" | "压缩包" | "归档" => Some(Self::Archive),
            "folder" | "dir" | "directory" | "文件夹" => Some(Self::Folder),
            "file" | "文件" => Some(Self::File),
            _ => None,
        }
    }

    fn extensions(self) -> &'static [&'static str] {
        match self {
            Self::Image => IMAGE_EXTS,
            Self::Video => VIDEO_EXTS,
            Self::Audio => AUDIO_EXTS,
            Self::Document => DOCUMENT_EXTS,
            Self::Archive => ARCHIVE_EXTS,
            Self::Folder | Self::File => &[],
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct SizeRange {
    min: Option<u64>,
    max: Option<u64>,
}

#[derive(Clone, Copy, Debug)]
struct DateRange {
    from: Option<i64>,
    /// Exclusive upper bound, in milliseconds since the Unix epoch.
    to: Option<i64>,
}

/// Metadata conditions parsed out of the query string.
#[derive(Clone, Debug, Default)]
pub struct Filters {
    kinds: Vec<Kind>,
    exts: Vec<String>,
    size: Option<SizeRange>,
    date: Option<DateRange>,
}

impl Filters {
    pub fn is_empty(&self) -> bool {
        self.kinds.is_empty() && self.exts.is_empty() && self.size.is_none() && self.date.is_none()
    }

    /// `ext` is only consulted when the query actually filters by extension.
    fn needs_ext(&self) -> bool {
        !self.exts.is_empty()
            || self
                .kinds
                .iter()
                .any(|kind| !matches!(kind, Kind::Folder | Kind::File))
    }

    fn matches(&self, is_dir: bool, size: u64, mtime_ms: i64, ext: &str) -> bool {
        if !self.kinds.is_empty() {
            let kind_ok = self.kinds.iter().any(|kind| match kind {
                Kind::Folder => is_dir,
                Kind::File => !is_dir,
                _ => {
                    !is_dir
                        && kind
                            .extensions()
                            .iter()
                            .any(|known| known.eq_ignore_ascii_case(ext))
                }
            });
            if !kind_ok {
                return false;
            }
        }

        if !self.exts.is_empty() {
            if is_dir
                || !self
                    .exts
                    .iter()
                    .any(|item| item.eq_ignore_ascii_case(ext))
            {
                return false;
            }
        }

        if let Some(range) = &self.size {
            if is_dir {
                return false;
            }
            if range.min.is_some_and(|min| size < min) {
                return false;
            }
            if range.max.is_some_and(|max| size > max) {
                return false;
            }
        }

        if let Some(range) = &self.date {
            if range.from.is_some_and(|from| mtime_ms < from) {
                return false;
            }
            if range.to.is_some_and(|to| mtime_ms >= to) {
                return false;
            }
        }

        true
    }
}

/// Free-text part of the query; an empty matcher accepts every entry.
struct Matcher {
    ascii: bool,
    needles: Vec<String>,
}

impl Matcher {
    fn new(text: &str) -> Self {
        let needles: Vec<String> = text
            .to_lowercase()
            .split_whitespace()
            .filter(|token| !token.is_empty())
            .map(|token| token.to_string())
            .collect();
        let ascii = needles.iter().all(|token| token.is_ascii());
        Self { ascii, needles }
    }

    /// Folder components can only satisfy a token when there are 2+ tokens.
    fn path_fallback(&self) -> bool {
        self.needles.len() > 1
    }

    fn matches(&self, name: &str) -> bool {
        if self.needles.is_empty() {
            return true;
        }
        if self.ascii {
            self.needles
                .iter()
                .all(|needle| contains_ascii_ci(name, needle))
        } else if name.is_ascii() {
            // An ASCII file name cannot contain a non-ASCII needle; avoid the
            // lower-case allocation for the common case.
            self.needles
                .iter()
                .all(|needle| needle.is_ascii() && contains_ascii_ci(name, needle))
        } else {
            let lower = name.to_lowercase();
            self.needles
                .iter()
                .all(|needle| lower.contains(needle.as_str()))
        }
    }

    fn touches_dir(&self, dir_lower: &str) -> bool {
        self.path_fallback()
            && self
                .needles
                .iter()
                .any(|needle| dir_lower.contains(needle.as_str()))
    }

    /// `2024 报告` should find `2024\报告.docx`: with two or more tokens the
    /// folder names may satisfy some of them, so match against the whole path.
    fn matches_path(&self, dir_lower: &str, name: &str) -> bool {
        let name_lower = (!name.is_ascii()).then(|| name.to_lowercase());
        self.needles.iter().all(|needle| {
            if dir_lower.contains(needle.as_str()) {
                return true;
            }
            match name_lower {
                Some(ref lower) => lower.contains(needle.as_str()),
                None => needle.is_ascii() && contains_ascii_ci(name, needle),
            }
        })
    }
}

/// A parsed search expression: free text plus metadata filters.
pub struct Query {
    matcher: Matcher,
    filters: Filters,
}

impl Query {
    /// Returns `None` for blank input (nothing to search for).
    pub fn parse(input: &str) -> Option<Self> {
        let mut words: Vec<String> = Vec::new();
        let mut filters = Filters::default();
        let mut saw_filter = false;

        for token in input.split_whitespace() {
            let Some((key, value)) = token.split_once(':') else {
                words.push(token.to_string());
                continue;
            };
            match key.to_ascii_lowercase().as_str() {
                "kind" => {
                    if let Some(kind) = Kind::parse(value) {
                        filters.kinds.push(kind);
                        saw_filter = true;
                    } else {
                        // `kind:json` is a common way to mean `ext:json`; only
                        // fall back to literal text when it is not a plausible
                        // extension.
                        let ext = value.trim().trim_start_matches('.').to_ascii_lowercase();
                        if !ext.is_empty() && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
                            filters.exts.push(ext);
                            saw_filter = true;
                        } else {
                            words.push(token.to_string());
                        }
                    }
                }
                "ext" => {
                    let mut any = false;
                    for part in value.split(|c| c == ',' || c == ';') {
                        let ext = part.trim().trim_start_matches('.').to_ascii_lowercase();
                        if !ext.is_empty() {
                            filters.exts.push(ext);
                            any = true;
                        }
                    }
                    if any {
                        saw_filter = true;
                    } else {
                        words.push(token.to_string());
                    }
                }
                "size" => {
                    if let Some(range) = parse_size_filter(value) {
                        filters.size = Some(range);
                        saw_filter = true;
                    } else {
                        words.push(token.to_string());
                    }
                }
                "date" => {
                    if let Some(range) = parse_date_filter(value) {
                        filters.date = Some(range);
                        saw_filter = true;
                    } else {
                        words.push(token.to_string());
                    }
                }
                _ => words.push(token.to_string()),
            }
        }

        if words.is_empty() && !saw_filter {
            return None;
        }
        Some(Self {
            matcher: Matcher::new(&words.join(" ")),
            filters,
        })
    }

    /// Lower-cased free-text tokens, for the optional FTS candidate source.
    pub fn tokens(&self) -> &[String] {
        &self.matcher.needles
    }

    pub fn filters_match(
        &self,
        is_dir: bool,
        size: u64,
        mtime_ms: i64,
        ext: &str,
    ) -> bool {
        self.filters.matches(is_dir, size, mtime_ms, ext)
    }

    pub fn name_matches(&self, name: &str) -> bool {
        self.matcher.matches(name)
    }

    pub fn path_matches(&self, dir_lower: &str, name: &str) -> bool {
        self.matcher.matches_path(dir_lower, name)
    }
}

fn contains_ascii_ci(haystack: &str, needle_lower: &str) -> bool {
    let hay = haystack.as_bytes();
    let needle = needle_lower.as_bytes();
    if needle.is_empty() {
        return true;
    }
    if needle.len() > hay.len() {
        return false;
    }
    'outer: for start in 0..=hay.len() - needle.len() {
        for offset in 0..needle.len() {
            let value = hay[start + offset];
            let folded = if value.is_ascii_uppercase() {
                value + 32
            } else {
                value
            };
            if folded != needle[offset] {
                continue 'outer;
            }
        }
        return true;
    }
    false
}

fn parse_size_filter(value: &str) -> Option<SizeRange> {
    let value = value.trim().to_ascii_lowercase();
    if value.is_empty() {
        return None;
    }

    if let Some((left, right)) = value.split_once("..") {
        let a = parse_size_value(left)?;
        let b = parse_size_value(right)?;
        return Some(SizeRange {
            min: Some(a.min(b)),
            max: Some(a.max(b)),
        });
    }

    if let Some(rest) = value.strip_prefix(">=") {
        return Some(SizeRange {
            min: Some(parse_size_value(rest)?),
            max: None,
        });
    }
    if let Some(rest) = value.strip_prefix('>') {
        let min = parse_size_value(rest)?;
        return Some(SizeRange {
            min: Some(min.saturating_add(1)),
            max: None,
        });
    }
    if let Some(rest) = value.strip_prefix("<=") {
        return Some(SizeRange {
            min: None,
            max: Some(parse_size_value(rest)?),
        });
    }
    if let Some(rest) = value.strip_prefix('<') {
        let max = parse_size_value(rest)?;
        return Some(SizeRange {
            min: None,
            max: Some(max.saturating_sub(1)),
        });
    }
    if let Some(rest) = value.strip_prefix('=') {
        let exact = parse_size_value(rest)?;
        return Some(SizeRange {
            min: Some(exact),
            max: Some(exact),
        });
    }

    let exact = parse_size_value(&value)?;
    Some(SizeRange {
        min: Some(exact),
        max: Some(exact),
    })
}

fn parse_size_value(text: &str) -> Option<u64> {
    let text = text.trim().to_ascii_lowercase();
    if text.is_empty() {
        return None;
    }

    let (number, multiplier) = if let Some(rest) = text.strip_suffix("tb") {
        (rest, 1u64 << 40)
    } else if let Some(rest) = text.strip_suffix('t') {
        (rest, 1u64 << 40)
    } else if let Some(rest) = text.strip_suffix("gb") {
        (rest, 1u64 << 30)
    } else if let Some(rest) = text.strip_suffix('g') {
        (rest, 1u64 << 30)
    } else if let Some(rest) = text.strip_suffix("mb") {
        (rest, 1u64 << 20)
    } else if let Some(rest) = text.strip_suffix('m') {
        (rest, 1u64 << 20)
    } else if let Some(rest) = text.strip_suffix("kb") {
        (rest, 1u64 << 10)
    } else if let Some(rest) = text.strip_suffix('k') {
        (rest, 1u64 << 10)
    } else if let Some(rest) = text.strip_suffix('b') {
        (rest, 1)
    } else {
        (text.as_str(), 1)
    };

    let value: f64 = number.trim().parse().ok()?;
    if !value.is_finite() || value < 0.0 {
        return None;
    }
    Some((value * multiplier as f64) as u64)
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    // Howard Hinnant's civil-date algorithm, days since 1970-01-01.
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let month_prime = (month + 9) % 12;
    let day_of_year = (153 * month_prime + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        2 => 28,
        _ => 0,
    }
}

/// Offset from UTC to the current local time, in milliseconds (China is +8h).
fn local_offset_ms() -> i64 {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
        let mut info = TIME_ZONE_INFORMATION::default();
        let id = GetTimeZoneInformation(&mut info);
        if id == u32::MAX {
            return 0;
        }
        let extra = if id == 2 {
            info.DaylightBias as i64
        } else if id == 1 {
            info.StandardBias as i64
        } else {
            0
        };
        let bias = info.Bias as i64 + extra;
        // Bias is minutes with the opposite sign: UTC = local + bias.
        -bias * 60_000
    }
    #[cfg(not(windows))]
    {
        0
    }
}

fn local_day_start_ms(year: i64, month: i64, day: i64) -> i64 {
    days_from_civil(year, month, day) * 86_400_000 - local_offset_ms()
}

/// Parses `YYYY`, `YYYY-MM` or `YYYY-MM-DD` into a half-open local period.
fn parse_date_period(text: &str) -> Option<(i64, i64)> {
    let cleaned = text.trim().replace('/', "-").replace('.', "-");
    let parts: Vec<&str> = cleaned
        .split('-')
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    let year: i64 = parts[0].parse().ok()?;
    if !(1900..=2999).contains(&year) {
        return None;
    }

    if parts.len() == 1 {
        let from = local_day_start_ms(year, 1, 1);
        let to = local_day_start_ms(year + 1, 1, 1);
        return Some((from, to));
    }

    let month: i64 = parts[1].parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    if parts.len() == 2 {
        let from = local_day_start_ms(year, month, 1);
        let (next_year, next_month) = if month == 12 {
            (year + 1, 1)
        } else {
            (year, month + 1)
        };
        let to = local_day_start_ms(next_year, next_month, 1);
        return Some((from, to));
    }

    let day: i64 = parts[2].parse().ok()?;
    if day < 1 || day > days_in_month(year, month) {
        return None;
    }
    let from = local_day_start_ms(year, month, day);
    Some((from, from + 86_400_000))
}

fn parse_date_filter(value: &str) -> Option<DateRange> {
    let value = value.trim();
    if value.is_empty() {
        return None;
    }

    if let Some((left, right)) = value.split_once("..") {
        let (from, _) = parse_date_period(left)?;
        let (_, to) = parse_date_period(right)?;
        return Some(DateRange {
            from: Some(from),
            to: Some(to),
        });
    }

    // `>=` / `<=` have to be checked before their single-character forms.
    if let Some(rest) = value.strip_prefix(">=") {
        let (from, _) = parse_date_period(rest)?;
        return Some(DateRange {
            from: Some(from),
            to: None,
        });
    }
    if let Some(rest) = value.strip_prefix('>') {
        let (_, to) = parse_date_period(rest)?;
        return Some(DateRange {
            from: Some(to),
            to: None,
        });
    }
    if let Some(rest) = value.strip_prefix("<=") {
        let (_, to) = parse_date_period(rest)?;
        return Some(DateRange {
            from: None,
            to: Some(to),
        });
    }
    if let Some(rest) = value.strip_prefix('<') {
        let (from, _) = parse_date_period(rest)?;
        return Some(DateRange {
            from: None,
            to: Some(from),
        });
    }
    if let Some(rest) = value.strip_prefix('=') {
        let (from, to) = parse_date_period(rest)?;
        return Some(DateRange {
            from: Some(from),
            to: Some(to),
        });
    }

    let (from, to) = parse_date_period(value)?;
    Some(DateRange {
        from: Some(from),
        to: Some(to),
    })
}

fn same_directory(left: &str, right: &str) -> bool {
    left.trim_end_matches(['\\', '/'])
        .eq_ignore_ascii_case(right.trim_end_matches(['\\', '/']))
}

struct Shared {
    queue: Mutex<VecDeque<String>>,
    scanned: AtomicUsize,
    name_found: AtomicUsize,
    path_found: AtomicUsize,
    path_overflow: AtomicBool,
    scan_capped: AtomicBool,
    timed_out: AtomicBool,
    stop: AtomicBool,
    query: Query,
    root: String,
    /// Folder already seeded at the front of the queue; the root walk skips
    /// this subtree so it is not scanned twice.
    priority: Option<String>,
    show_hidden: bool,
    limit: usize,
    deadline: Instant,
    cancel: Option<Arc<AtomicBool>>,
}

impl Shared {
    fn should_stop(&self) -> bool {
        if self.stop.load(Ordering::Relaxed) {
            return true;
        }
        if self.name_found.load(Ordering::Relaxed) >= self.limit {
            return true;
        }
        if Instant::now() > self.deadline {
            self.timed_out.store(true, Ordering::Relaxed);
            return true;
        }
        if self
            .cancel
            .as_ref()
            .is_some_and(|token| token.load(Ordering::Relaxed))
        {
            return true;
        }
        false
    }
}

/// Runs one search, streaming name matches through `on_event`. Path-only
/// matches follow on their own event so the UI can render them while keeping
/// the name-first ranking.
pub fn run_search(
    root: &str,
    query: &str,
    options: SearchOptions,
    cancel: Option<Arc<AtomicBool>>,
    mut on_event: impl FnMut(SearchEvent),
) -> SearchSummary {
    let Some(parsed) = Query::parse(query) else {
        return SearchSummary {
            entries: Vec::new(),
            scanned: 0,
            truncated: false,
            timed_out: false,
            scan_capped: false,
            limit_reached: false,
            path_overflow: false,
        };
    };

    let deadline = Instant::now() + options.budget;
    let priority = options
        .priority
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty() && !same_directory(value, root))
        .map(|value| value.trim_end_matches('\\').to_string());
    let mut queue = VecDeque::new();
    if let Some(priority) = priority.as_deref() {
        queue.push_back(priority.to_string());
    }
    queue.push_back(root.to_string());

    let shared = Arc::new(Shared {
        queue: Mutex::new(queue),
        scanned: AtomicUsize::new(0),
        name_found: AtomicUsize::new(0),
        path_found: AtomicUsize::new(0),
        path_overflow: AtomicBool::new(false),
        scan_capped: AtomicBool::new(false),
        timed_out: AtomicBool::new(false),
        stop: AtomicBool::new(false),
        query: parsed,
        root: root.to_string(),
        priority,
        show_hidden: options.show_hidden,
        limit: options.limit.max(1),
        deadline,
        cancel,
    });

    let (sender, receiver) = mpsc::channel::<SearchEvent>();
    // Directory enumeration is I/O bound; a moderate pool often beats one
    // thread per core on a single SSD. The environment override is for
    // benchmarking and power users.
    let workers = std::env::var("ORIEL_SEARCH_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .filter(|value| *value > 0)
        .unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map(|value| value.get())
                .unwrap_or(4)
                .clamp(2, 16)
        });

    let mut handles = Vec::with_capacity(workers);
    for _ in 0..workers {
        let shared = Arc::clone(&shared);
        let sender = sender.clone();
        handles.push(std::thread::spawn(move || worker(shared, sender)));
    }
    drop(sender);

    let mut name_entries: Vec<Entry> = Vec::new();
    let mut path_entries: Vec<Entry> = Vec::new();
    let limit = options.limit.max(1);
    for event in receiver {
        match event {
            SearchEvent::Matches(batch) => {
                if batch.is_empty() {
                    continue;
                }
                name_entries.extend(batch.iter().cloned());
                on_event(SearchEvent::Matches(batch));
            }
            SearchEvent::PathMatches(batch) => {
                if batch.is_empty() {
                    continue;
                }
                // Keep a bounded copy for the summary; the live event still
                // reaches the UI so path matches show up during the walk.
                let room = limit.saturating_sub(path_entries.len());
                if room > 0 {
                    path_entries.extend(batch.iter().take(room).cloned());
                }
                on_event(SearchEvent::PathMatches(batch));
            }
            SearchEvent::Progress(scanned) => on_event(SearchEvent::Progress(scanned)),
        }
    }

    for handle in handles {
        let _ = handle.join();
    }

    // Name hits always come first; path hits fill whatever room is left.
    let mut entries = name_entries;
    let remaining = limit.saturating_sub(entries.len());
    if remaining > 0 && !path_entries.is_empty() {
        path_entries.truncate(remaining);
        entries.extend(path_entries);
    }

    let scanned = shared.scanned.load(Ordering::Relaxed);
    let cancelled = shared
        .cancel
        .as_ref()
        .is_some_and(|token| token.load(Ordering::Relaxed));
    let timed_out = shared.timed_out.load(Ordering::Relaxed);
    let scan_capped = shared.scan_capped.load(Ordering::Relaxed);
    let name_full = shared.name_found.load(Ordering::Relaxed) >= limit;
    let overflow = shared.path_overflow.load(Ordering::Relaxed);
    let truncated = cancelled || timed_out || scan_capped || name_full || overflow;

    SearchSummary {
        entries,
        scanned,
        truncated,
        timed_out,
        scan_capped,
        limit_reached: name_full,
        path_overflow: overflow,
    }
}

/// Send whatever is buffered. Called on a timer as well as at the batch size,
/// so a rare query shows its first hit immediately instead of waiting for the
/// whole walk to finish.
fn flush_matches(
    batch: &mut Vec<Entry>,
    path_batch: &mut Vec<Entry>,
    sender: &mpsc::Sender<SearchEvent>,
    last_flush: &mut Instant,
) {
    if !batch.is_empty() {
        let _ = sender.send(SearchEvent::Matches(std::mem::take(batch)));
    }
    if !path_batch.is_empty() {
        let _ = sender.send(SearchEvent::PathMatches(std::mem::take(path_batch)));
    }
    *last_flush = Instant::now();
}

fn worker(shared: Arc<Shared>, sender: mpsc::Sender<SearchEvent>) {
    let mut batch: Vec<Entry> = Vec::new();
    let mut path_batch: Vec<Entry> = Vec::new();
    let mut since_progress = 0usize;
    let mut last_flush = Instant::now();
    let mut directories: Vec<String> = Vec::with_capacity(4);
    let mut subdirectories: Vec<String> = Vec::new();

    loop {
        if shared.should_stop() {
            break;
        }

        // Taking a few directories per lock keeps 16 workers from contending on
        // the shared queue once the walk reaches many small folders.
        directories.clear();
        {
            let mut queue = match shared.queue.lock() {
                Ok(queue) => queue,
                Err(_) => break,
            };
            for _ in 0..2 {
                match queue.pop_front() {
                    Some(directory) => directories.push(directory),
                    None => break,
                }
            }
        }
        if directories.is_empty() {
            break;
        }

        let mut stopped = false;
        for directory in directories.drain(..) {
            if shared.should_stop() {
                stopped = true;
                break;
            }

            let raw = match enumerate(&directory) {
                Ok(entries) => entries,
                Err(_) => continue,
            };
            shared.scanned.fetch_add(raw.len(), Ordering::Relaxed);
            since_progress += raw.len();

            // Multi-token queries may match through the folder names, so the
            // path is lowercased once per directory, not once per entry.
            let relative_dir = shared.query.matcher.path_fallback().then(|| {
                directory
                    .strip_prefix(shared.root.as_str())
                    .unwrap_or(&directory)
                    .to_lowercase()
            });
            let check_path = relative_dir
                .as_deref()
                .is_some_and(|dir| shared.query.matcher.touches_dir(dir));

            for (index, item) in raw.iter().enumerate() {
                let is_dir = item.is_dir();
                let hidden = item.is_hidden();
                if is_dir && !item.is_link() && (!hidden || shared.show_hidden) {
                    if !SKIP_NAMES
                        .iter()
                        .any(|skip| item.name.eq_ignore_ascii_case(skip))
                    {
                        let child = join(&directory, &item.name);
                        if !shared
                            .priority
                            .as_deref()
                            .is_some_and(|skip| same_directory(&child, skip))
                        {
                            subdirectories.push(child);
                        }
                    }
                }
                if hidden && !shared.show_hidden {
                    continue;
                }

                let ext = if shared.query.filters.needs_ext() && !is_dir {
                    extension_str(&item.name)
                } else {
                    ""
                };
                if !shared
                    .query
                    .filters
                    .matches(is_dir, item.size, item.mtime_ms, ext)
                {
                    continue;
                }

                let name_hit = shared.query.matcher.matches(&item.name);
                let path_hit = !name_hit
                    && check_path
                    && relative_dir.as_deref().is_some_and(|dir| {
                        shared.query.matcher.matches_path(dir, &item.name)
                    });
                if !name_hit && !path_hit {
                    continue;
                }

                if path_hit {
                    let next = shared.path_found.fetch_add(1, Ordering::Relaxed) + 1;
                    if next <= shared.limit {
                        path_batch.push(item.to_entry(&directory));
                        if path_batch.len() >= 16 {
                            let _ = sender
                                .send(SearchEvent::PathMatches(std::mem::take(&mut path_batch)));
                        }
                    } else {
                        shared.path_overflow.store(true, Ordering::Relaxed);
                    }
                    continue;
                }

                let next = shared.name_found.fetch_add(1, Ordering::Relaxed) + 1;
                if next > shared.limit {
                    shared.stop.store(true, Ordering::Relaxed);
                    stopped = true;
                    break;
                }
                batch.push(item.to_entry(&directory));
                if batch.len() >= 16 {
                    let _ = sender.send(SearchEvent::Matches(std::mem::take(&mut batch)));
                    last_flush = Instant::now();
                }

                // A rare match inside a huge directory must not wait for the
                // next batch or the end of the walk.
                if index % 512 == 511
                    && last_flush.elapsed() >= MATCH_FLUSH_INTERVAL
                {
                    flush_matches(
                        &mut batch,
                        &mut path_batch,
                        &sender,
                        &mut last_flush,
                    );
                }
            }

            if last_flush.elapsed() >= MATCH_FLUSH_INTERVAL {
                flush_matches(
                    &mut batch,
                    &mut path_batch,
                    &sender,
                    &mut last_flush,
                );
            }

            if stopped {
                break;
            }
        }

        if !subdirectories.is_empty() {
            if let Ok(mut queue) = shared.queue.lock() {
                queue.extend(subdirectories.drain(..));
            }
        }

        if stopped {
            break;
        }

        if since_progress >= 1_500 {
            since_progress = 0;
            let _ = sender.send(SearchEvent::Progress(
                shared.scanned.load(Ordering::Relaxed),
            ));
        }

        if shared.scanned.load(Ordering::Relaxed) >= MAX_SCAN_ENTRIES {
            shared.scan_capped.store(true, Ordering::Relaxed);
            shared.stop.store(true, Ordering::Relaxed);
            break;
        }
    }

    flush_matches(&mut batch, &mut path_batch, &sender, &mut last_flush);
    let _ = sender.send(SearchEvent::Progress(
        shared.scanned.load(Ordering::Relaxed),
    ));
}

/// One-shot search used by the non-streaming route.
pub fn search(root: &str, query: &str, options: SearchOptions) -> SearchSummary {
    run_search(root, query, options, None, |_| {})
}

/// Widens a folder search to the volume root, matching the `disk` scope.
pub fn disk_root_for(target: &str) -> String {
    root_of(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typescript_files_are_not_classified_as_video() {
        let video = Query::parse("kind:video").unwrap();
        assert!(video.filters.matches(false, 10, 0, "mp4"));
        assert!(!video.filters.matches(false, 10, 0, "ts"));
        assert!(!video.filters.matches(false, 10, 0, ""));
    }

    #[test]
    fn kind_accepts_an_extension_when_the_category_is_unknown() {
        let query = Query::parse("kind:json").expect("query should parse");
        assert_eq!(query.filters.exts, vec!["json".to_string()]);
        assert!(query.filters.matches(false, 10, 0, "json"));
        assert!(!query.filters.matches(false, 10, 0, "png"));
    }

    #[test]
    fn invalid_size_and_date_tokens_stay_literal() {
        let query = Query::parse("size:huge").expect("query should parse");
        assert!(query.filters.size.is_none());
        assert!(query.matcher.matches("size:huge.txt"));

        let query = Query::parse("date:soon").expect("query should parse");
        assert!(query.filters.date.is_none());
        assert!(query.matcher.matches("date:soon.txt"));
    }

    #[test]
    fn ascii_matching_is_case_insensitive() {
        assert!(contains_ascii_ci("Annual-Report.PDF", "report"));
        assert!(contains_ascii_ci("照片", ""));
        assert!(!contains_ascii_ci("abc", "abcd"));
    }

    #[test]
    fn tokens_all_have_to_match() {
        let matcher = Matcher::new("report 2024");
        assert!(matcher.matches("2024-annual-report.pdf"));
        assert!(!matcher.matches("2024-annual.pdf"));
    }

    #[test]
    fn multi_token_queries_match_through_folder_names() {
        let matcher = Matcher::new("2024 报告");
        // The name alone is not enough…
        assert!(!matcher.matches("报告.docx"));
        // …but the folder it lives in satisfies the other token.
        assert!(matcher.touches_dir(r"\archive\2024"));
        assert!(matcher.matches_path(r"\archive\2024", "报告.docx"));
        // A folder unrelated to the query keeps the fast path.
        assert!(!matcher.touches_dir(r"\archive\2023"));
    }

    #[test]
    fn single_token_queries_never_use_the_path_fallback() {
        let matcher = Matcher::new("报告");
        assert!(!matcher.touches_dir(r"\archive\2024"));
    }

    #[test]
    fn filters_only_queries_are_valid() {
        let query = Query::parse("kind:image size:>10mb").expect("filters parse");
        assert!(query.matcher.needles.is_empty());
        assert!(query.filters.matches(false, 20 * 1024 * 1024, 0, "png"));
        assert!(!query.filters.matches(false, 5 * 1024 * 1024, 0, "png"));
        assert!(!query.filters.matches(true, 0, 0, ""));
    }

    #[test]
    fn kind_and_ext_filters_are_or_within_a_kind() {
        let query = Query::parse("kind:image").unwrap();
        assert!(query.filters.matches(false, 1, 0, "png"));
        assert!(query.filters.matches(false, 1, 0, "jpg"));
        assert!(!query.filters.matches(false, 1, 0, "pdf"));
        assert!(!query.filters.matches(true, 0, 0, ""));

        let docs = Query::parse("ext:pdf,docx").unwrap();
        assert!(docs.filters.matches(false, 1, 0, "pdf"));
        assert!(docs.filters.matches(false, 1, 0, "docx"));
        assert!(!docs.filters.matches(false, 1, 0, "png"));
    }

    #[test]
    fn size_ranges_and_units() {
        let range = parse_size_filter("1mb..10mb").unwrap();
        assert_eq!(range.min, Some(1024 * 1024));
        assert_eq!(range.max, Some(10 * 1024 * 1024));

        let over = parse_size_filter(">10mb").unwrap();
        assert_eq!(over.min, Some(10 * 1024 * 1024 + 1));
        assert_eq!(over.max, None);

        let under = parse_size_filter("<1kb").unwrap();
        assert_eq!(under.max, Some(1024 - 1));
    }

    #[test]
    fn date_periods_cover_the_expected_window() {
        let (from, to) = parse_date_period("2025-01-01").unwrap();
        assert_eq!(to - from, 86_400_000);
        let (year_from, year_to) = parse_date_period("2024").unwrap();
        assert_eq!(year_to - year_from, 366 * 86_400_000);

        let january = parse_date_filter("2025-01").unwrap();
        assert_eq!(january.to.unwrap() - january.from.unwrap(), 31 * 86_400_000);

        let after = parse_date_filter(">2025-01-01").unwrap();
        assert_eq!(after.from, Some(parse_date_period("2025-01-02").unwrap().0));
        assert_eq!(after.to, None);
    }

    #[test]
    fn free_text_combines_with_filters() {
        let query = Query::parse("报告 kind:document size:<10mb").unwrap();
        assert!(query.matcher.matches("年度报告.docx"));
        assert!(!query.matcher.matches("照片.png"));
        assert!(query.filters.matches(false, 1024, 0, "docx"));
        assert!(!query.filters.matches(false, 20 * 1024 * 1024, 0, "docx"));
    }

    #[test]
    fn blank_queries_are_rejected_and_invalid_filters_stay_literal() {
        assert!(Query::parse("   ").is_none());

        // Unknown kind names become extension filters instead of vanishing.
        let query = Query::parse("kind:nope").unwrap();
        assert_eq!(query.filters.exts, vec!["nope".to_string()]);

        // Unparseable dates stay in the free-text part.
        let query = Query::parse("date:9999-99-99").unwrap();
        assert!(query.filters.date.is_none());
        assert!(query.matcher.matches("date:9999-99-99.txt"));

        assert!(parse_size_filter("not-a-size").is_none());
    }
}

//! Thumbnails for the file grid.
//!
//! Raster images are decoded locally with the `image` crate. Everything else
//! (PDF, Office, video, audio album art) asks Windows' own thumbnail handlers
//! through `IShellItemImageFactory`, which is exactly what Explorer draws -
//! no extra decoder has to be bundled. Results are cached on disk keyed by
//! path, mtime, size and pixel size; a failed extraction is cached as an empty
//! file so a dead handler is not retried on every repaint.

use std::collections::HashMap;
use std::future::{Future, IntoFuture};
use std::io::{Cursor, Read};
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};
use std::task::{Context as TaskContext, Poll, Wake, Waker};

use windows::core::HSTRING;
use windows::Data::Pdf::PdfDocument;
use windows::Storage::Streams::{DataReader, FileRandomAccessStream, InMemoryRandomAccessStream};
use windows::Storage::FileAccessMode;
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{DeleteObject, HGDIOBJ};
use windows::Win32::System::Com::{
    CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED,
};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK,
    SIIGBF_THUMBNAILONLY,
};

use crate::entry;
use crate::error::{CoreError, Result};
use crate::icons::{bitmap_to_rgba, encode_png};

const MAX_SOURCE_BYTES: u64 = 64 * 1024 * 1024;
const MEMORY_CACHE_MAX: usize = 120;

static MEMORY: LazyLock<Mutex<HashMap<String, Vec<u8>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

const IMAGE_EXTENSIONS: [&str; 10] = [
    "jpg", "jpeg", "png", "gif", "bmp", "webp", "tif", "tiff", "avif", "heic",
];

/// Types Windows' media handlers can really preview (video frames, album art).
const MEDIA_EXTENSIONS: [&str; 17] = [
    "mp4", "m4v", "mkv", "avi", "mov", "webm", "wmv", "mpg", "mpeg", "mp3", "m4a", "flac", "wav",
    "aac", "ogg", "wma", "opus",
];

/// EPUB carries its own cover image inside the archive. Office documents are
/// handled by `OFFICE_EXTENSIONS` below: the provider must actually render a
/// page (a blank one falls back to the generated icon).
const EMBEDDED_EXTENSIONS: [&str; 1] = ["epub"];

/// PDF uses a system thumbnail handler when the machine has one.
const PDF_EXTENSIONS: [&str; 1] = ["pdf"];

/// Office documents go through the same shell thumbnail handler PDF uses. When
/// Word/Excel/PowerPoint (or WPS) is installed the provider renders the first
/// page, so the grid shows a real preview instead of a generic document icon.
const OFFICE_EXTENSIONS: [&str; 10] = [
    "docx", "docm", "dotx", "doc", "xlsx", "xlsm", "xls", "pptx", "pptm", "ppt",
];

/// Plain text, notes and source files. No Windows provider draws a page for
/// these, so Oriel renders the first lines itself.
const TEXT_EXTENSIONS: [&str; 45] = [
    "txt", "text", "md", "markdown", "mdx", "rst", "log", "nfo", "csv", "tsv", "json", "jsonc",
    "yaml", "yml", "toml", "ini", "cfg", "conf", "env", "properties", "xml", "html", "htm",
    "css", "scss", "sass", "less", "js", "mjs", "cjs", "ts", "tsx", "jsx", "vue", "svelte",
    "py", "rs", "go", "java", "kt", "swift", "c", "h", "cpp", "hpp",
];

/// Source-ish types that only need the same page renderer.
const MORE_TEXT_EXTENSIONS: [&str; 12] = [
    "cc", "hh", "cs", "php", "rb", "lua", "sh", "bash", "zsh", "bat", "cmd", "ps1",
];

/// `.sql` is handled separately from the source list only to keep the arrays
/// small; it still renders as text.
const SQL_EXTENSION: &str = "sql";

/// DOCX carries its text in a zip entry, so a page can be rendered without
/// Word installed (and without the external 7-Zip the preview panel uses).
const DOCX_EXTENSIONS: [&str; 3] = ["docx", "docm", "dotx"];

/// Only the head of a text file affects its thumbnail.
const TEXT_SAMPLE_BYTES: u64 = 8 * 1024;
const TEXT_MAX_CHARS: usize = 200_000;
const TEXT_MAX_LINES: usize = 40;

pub fn is_thumbnailable(ext: &str) -> bool {
    IMAGE_EXTENSIONS.contains(&ext)
        || MEDIA_EXTENSIONS.contains(&ext)
        || EMBEDDED_EXTENSIONS.contains(&ext)
        || PDF_EXTENSIONS.contains(&ext)
        || OFFICE_EXTENSIONS.contains(&ext)
        || TEXT_EXTENSIONS.contains(&ext)
        || MORE_TEXT_EXTENSIONS.contains(&ext)
        || ext == SQL_EXTENSION
}

fn is_local_image(ext: &str) -> bool {
    IMAGE_EXTENSIONS.contains(&ext)
}

pub fn normalize_size(value: Option<u32>) -> u32 {
    match value.unwrap_or(256) {
        0..=64 => 64,
        65..=128 => 128,
        129..=256 => 256,
        257..=512 => 512,
        _ => 1024,
    }
}

fn cache_dir() -> Option<PathBuf> {
    let base = std::env::var("LOCALAPPDATA").ok()?;
    let dir = PathBuf::from(base).join("Oriel").join("cache").join("thumbs");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn fnv1a(value: &str) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in value.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x1000_0000_01b3);
    }
    hash
}

fn key_for(target: &str, size: u32) -> Option<String> {
    let stat = entry::stat(target).ok()?;
    // The version prefix retires entries written by an older extraction
    // strategy (the shell used to answer for document types it cannot really
    // preview).
    Some(format!("v7|{}|{}|{}|{}", target, stat.mtime_ms, stat.size, size))
}

fn failed() -> CoreError {
    CoreError::bad_request("THUMBNAIL_FAILED", "无法生成缩略图")
}

/// PNG thumbnail, aspect preserved, never enlarged. Transparent background for
/// images that have alpha, matching what the sharp pipeline produced.
pub fn thumbnail(target: &str, size: u32) -> Result<Vec<u8>> {
    let stat = entry::stat(target)?;
    if stat.kind == "directory" {
        return Err(CoreError::bad_request("NOT_A_FILE", "文件夹没有缩略图"));
    }
    if !is_thumbnailable(&stat.ext) {
        return Err(CoreError::bad_request("NOT_AN_IMAGE", "该文件类型没有缩略图"));
    }

    let key = match key_for(target, size) {
        Some(key) => key,
        None => format!("{target}|{size}"),
    };

    if let Ok(cache) = MEMORY.lock() {
        if let Some(bytes) = cache.get(&key) {
            return Ok(bytes.clone());
        }
    }

    let disk_path = cache_dir().map(|dir| dir.join(format!("{:016x}.png", fnv1a(&key))));
    if let Some(path) = disk_path.as_ref() {
        if let Ok(bytes) = std::fs::read(path) {
            // An empty entry is a remembered failure.
            if bytes.is_empty() {
                return Err(failed());
            }
            remember(&key, &bytes);
            return Ok(bytes);
        }
    }

    // Local decoding is fast and exact for ordinary pictures; a HEIC or a
    // corrupt file falls through to the shell codec instead.
    let mut bytes = if is_local_image(&stat.ext) && stat.size <= MAX_SOURCE_BYTES {
        decode_image(target, size)
    } else {
        None
    };
    if bytes.is_none() && PDF_EXTENSIONS.contains(&stat.ext.as_str()) {
        bytes = pdf_thumbnail(target, size).or_else(|| shell_thumbnail(target, size));
    }
    if bytes.is_none() && MEDIA_EXTENSIONS.contains(&stat.ext.as_str()) {
        bytes = shell_thumbnail(target, size);
    }
    if bytes.is_none() && EMBEDDED_EXTENSIONS.contains(&stat.ext.as_str()) {
        bytes = embedded_thumbnail(target, size);
    }
    if bytes.is_none() && OFFICE_EXTENSIONS.contains(&stat.ext.as_str()) {
        // Some documents only carry an empty white page; that reads worse than
        // the generated icon, so reject it and let the caller fall back.
        bytes = shell_thumbnail(target, size).filter(|png| !looks_blank(png));
        // Word files embed their text, so a page can be drawn even when the
        // shell has no provider for them.
        if bytes.is_none() && DOCX_EXTENSIONS.contains(&stat.ext.as_str()) {
            bytes = docx_thumbnail(target, size);
        }
    }
    if bytes.is_none() && is_text_extension(&stat.ext) {
        bytes = text_thumbnail(target, size);
    }
    if bytes.is_none() && is_local_image(&stat.ext) {
        bytes = shell_thumbnail(target, size);
    }

    match bytes {
        Some(bytes) => {
            remember(&key, &bytes);
            if let Some(path) = disk_path {
                let _ = std::fs::write(path, &bytes);
            }
            Ok(bytes)
        }
        None => {
            if let Some(path) = disk_path {
                let _ = std::fs::write(path, []);
            }
            Err(failed())
        }
    }
}

fn decode_image(target: &str, size: u32) -> Option<Vec<u8>> {
    let image = image::open(target).ok()?;
    let resized = image.thumbnail(size, size);
    let mut output = Cursor::new(Vec::new());
    resized.write_to(&mut output, image::ImageFormat::Png).ok()?;
    Some(output.into_inner())
}

/// Asks the Windows shell for the same thumbnail Explorer would show.
fn shell_thumbnail(target: &str, size: u32) -> Option<Vec<u8>> {
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let owned = init.is_ok();
        let result = (|| {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(&HSTRING::from(target), None).ok()?;
            let bitmap = factory
                .GetImage(
                    SIZE {
                        cx: size as i32,
                        cy: size as i32,
                    },
                    SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK,
                )
                .ok()?;
            if bitmap.is_invalid() {
                return None;
            }
            let converted = bitmap_to_rgba(bitmap);
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            let (width, height, rgba) = converted?;
            encode_png(width, height, &rgba)
        })();
        if owned {
            CoUninitialize();
        }
        result
    }
}

/// Whether a shell thumbnail is only a white page. Office (and some stale
/// embedded previews) can hand back a blank sheet, which reads worse than the
/// generated document icon.
fn looks_blank(png: &[u8]) -> bool {
    let Ok(image) = image::load_from_memory(png) else {
        return false;
    };
    let rgba = image.to_rgba8();
    let mut visible = 0u64;
    let mut ink = 0u64;
    for pixel in rgba.pixels() {
        let [r, g, b, a] = pixel.0;
        if a < 16 {
            continue;
        }
        visible += 1;
        let luminance = (2126 * r as u32 + 7152 * g as u32 + 722 * b as u32) / 10000;
        if luminance < 220 {
            ink += 1;
        }
    }
    // Under 0.2% dark pixels: the page has no readable content.
    ink * 1000 / visible.max(1) < 2
}

/// Renders the first page of a PDF with the PDF engine built into Windows
/// (`Windows.Data.Pdf`), so no external renderer has to be bundled.
fn pdf_thumbnail(target: &str, size: u32) -> Option<Vec<u8>> {
    unsafe {
        let init = CoInitializeEx(None, COINIT_MULTITHREADED);
        let owned = init.is_ok();
        let result = (|| {
            let stream = block_on(
                FileRandomAccessStream::OpenAsync(
                    &HSTRING::from(target),
                    FileAccessMode::Read,
                )
                .ok()?
                .into_future(),
            )
            .ok()?;
            let document =
                block_on(PdfDocument::LoadFromStreamAsync(&stream).ok()?.into_future())
                    .ok()?;
            if document.PageCount().ok()? == 0 {
                return None;
            }
            let page = document.GetPage(0).ok()?;
            let output = InMemoryRandomAccessStream::new().ok()?;
            block_on(page.RenderToStreamAsync(&output).ok()?.into_future()).ok()?;

            let length = output.Size().ok()?;
            if length == 0 || length > 32 * 1024 * 1024 {
                return None;
            }
            output.Seek(0).ok()?;
            let input = output.GetInputStreamAt(0).ok()?;
            let reader = DataReader::CreateDataReader(&input).ok()?;
            block_on(reader.LoadAsync(length as u32).ok()?.into_future()).ok()?;
            let mut rendered = vec![0u8; length as usize];
            reader.ReadBytes(&mut rendered).ok()?;

            let image = image::load_from_memory(&rendered).ok()?;
            let resized = image.thumbnail(size, size);
            let mut png = Cursor::new(Vec::new());
            resized.write_to(&mut png, image::ImageFormat::Png).ok()?;
            Some(png.into_inner())
        })();
        if owned {
            CoUninitialize();
        }
        result
    }
}

fn remember(key: &str, bytes: &[u8]) {
    if let Ok(mut cache) = MEMORY.lock() {
        if cache.len() >= MEMORY_CACHE_MAX {
            cache.clear();
        }
        cache.insert(key.to_string(), bytes.to_vec());
    }
}

/// The cover image an EPUB stores inside the archive.
fn embedded_thumbnail(target: &str, size: u32) -> Option<Vec<u8>> {
    let cover = epub_cover(target)?;
    let data = crate::zip::read_entry(target, &[&cover])?.1;

    let image = image::load_from_memory(&data).ok()?;
    // A blank white cover is worse than the generated document icon.
    if is_blank(&image) {
        return None;
    }
    let resized = image.thumbnail(size, size);
    let mut output = Cursor::new(Vec::new());
    resized.write_to(&mut output, image::ImageFormat::Png).ok()?;
    Some(output.into_inner())
}

/// True for an (almost) uniform white image, ignoring transparency.
fn is_blank(image: &image::DynamicImage) -> bool {
    let small = image
        .resize_exact(16, 16, image::imageops::FilterType::Triangle)
        .to_rgba8();
    let mut sum = 0f32;
    let mut sum_squares = 0f32;
    for pixel in small.pixels() {
        let alpha = pixel[3] as f32 / 255.0;
        let luma = (0.2126 * pixel[0] as f32
            + 0.7152 * pixel[1] as f32
            + 0.0722 * pixel[2] as f32)
            * alpha
            + 255.0 * (1.0 - alpha);
        sum += luma;
        sum_squares += luma * luma;
    }
    let count = (small.width() * small.height()) as f32;
    let mean = sum / count;
    let deviation = (sum_squares / count - mean * mean).max(0.0).sqrt();
    mean > 240.0 && deviation < 6.0
}

fn is_text_extension(ext: &str) -> bool {
    TEXT_EXTENSIONS.contains(&ext) || MORE_TEXT_EXTENSIONS.contains(&ext) || ext == SQL_EXTENSION
}

/// First `limit` bytes of a file; the rest cannot change a text thumbnail.
fn read_head(target: &str, limit: u64) -> Option<Vec<u8>> {
    let file = std::fs::File::open(target).ok()?;
    let mut buffer = Vec::new();
    file.take(limit).read_to_end(&mut buffer).ok()?;
    Some(buffer)
}

/// A page-shaped rendering of a plain-text file's opening lines. There is no
/// font bundled with Oriel, so the lines become grey rules whose length follows
/// the real text — at 160 px this reads as a document, not as a generic icon.
fn text_thumbnail(target: &str, size: u32) -> Option<Vec<u8>> {
    let bytes = read_head(target, TEXT_SAMPLE_BYTES)?;
    // A "text" file that is really binary keeps its generated icon.
    if bytes.contains(&0) {
        return None;
    }
    let text = String::from_utf8_lossy(&bytes);
    render_text_page(&text, size)
}

/// Word stores its paragraphs in `word/document.xml`; reuse the zip reader so
/// a DOCX thumbnail needs neither Word nor an external archiver.
fn docx_thumbnail(target: &str, size: u32) -> Option<Vec<u8>> {
    let (_, xml) = crate::zip::read_entry(target, &["word/document.xml"])?;
    let xml = String::from_utf8_lossy(&xml);
    let xml: String = xml.chars().take(TEXT_MAX_CHARS).collect();
    let text = xml_to_text(&xml, "</w:p>");
    render_text_page(&text, size)
}

/// Turns a WordprocessingML part into plain text. Mirrors the preview panel's
/// extractor so both surfaces agree on what the first page says.
fn xml_to_text(xml: &str, paragraph: &str) -> String {
    let prepared = xml
        .replace(paragraph, "\n")
        .replace("<w:p/>", "\n")
        .replace("<w:p />", "\n")
        .replace("<w:br/>", "\n")
        .replace("<w:br />", "\n")
        .replace("<w:tab/>", "\t")
        .replace("<w:tab />", "\t");

    let mut out = String::with_capacity(prepared.len() / 2);
    let mut depth = 0u32;
    for ch in prepared.chars() {
        match ch {
            '<' => depth += 1,
            '>' => depth = depth.saturating_sub(1),
            _ if depth == 0 => out.push(ch),
            _ => {}
        }
    }

    let decoded = out
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&");

    // Word emits one empty paragraph for every visual gap; keep at most one.
    let mut cleaned = String::with_capacity(decoded.len());
    let mut blanks = 0usize;
    for line in decoded.lines() {
        let line = line.trim_end();
        if line.trim().is_empty() {
            blanks += 1;
            if blanks > 1 {
                continue;
            }
            cleaned.push('\n');
        } else {
            blanks = 0;
            cleaned.push_str(line);
            cleaned.push('\n');
        }
    }
    cleaned.trim().to_string()
}

fn render_text_page(text: &str, size: u32) -> Option<Vec<u8>> {
    let normalised = text.replace('\r', "");
    // Keep one blank line as a paragraph gap so the page keeps the shape of the
    // original document instead of collapsing into a stack of tight rules.
    let mut lines: Vec<Option<&str>> = Vec::new();
    let mut blank = true;
    for line in normalised.lines() {
        let trimmed = line.trim_end();
        if trimmed.trim().is_empty() {
            if !blank && !lines.is_empty() {
                lines.push(None);
            }
            blank = true;
        } else {
            lines.push(Some(trimmed));
            blank = false;
        }
        if lines.len() >= TEXT_MAX_LINES {
            break;
        }
    }
    if lines.iter().all(Option::is_none) {
        return None;
    }

    // A4-ish portrait: taller than wide, like the page the file would print on.
    let height = size.clamp(96, 1024);
    let width = ((height as f32) * 0.72).round() as u32;
    let mut page =
        image::RgbaImage::from_pixel(width, height, image::Rgba([255, 255, 255, 255]));

    // Subtle page edge so white paper still reads on a light background.
    fill_rect(&mut page, 0, 0, width, 1, image::Rgba([226, 226, 230, 255]), 0);
    fill_rect(&mut page, 0, height - 1, width, 1, image::Rgba([226, 226, 230, 255]), 0);
    fill_rect(&mut page, 0, 0, 1, height, image::Rgba([226, 226, 230, 255]), 0);
    fill_rect(&mut page, width - 1, 0, 1, height, image::Rgba([226, 226, 230, 255]), 0);

    let margin_x = (width as f32 * 0.11).round().max(6.0);
    let content_width = (width as f32 - margin_x * 2.0).max(8.0);
    let gap = (height as f32 * 0.030).max(3.0);
    let body_height = (gap * 0.50).round().max(1.0);
    let radius = (body_height / 2.0).round() as u32;

    let mut y = (height as f32 * 0.09).round();
    let bottom = height as f32 - (height as f32 * 0.07);

    for (index, line) in lines.iter().enumerate() {
        if y + gap > bottom {
            break;
        }
        let Some(line) = line else {
            y += gap * 0.55;
            continue;
        };
        let chars = line.chars().count().max(1);
        // 62 characters is a full (justified) line at page width.
        let ratio = (chars as f32 / 62.0).clamp(0.10, 1.0);
        let bar_width = (content_width * ratio).round().max(3.0) as u32;
        let heading = index == 0 || line.trim_start().starts_with('#');
        let (bar_height, colour) = if heading {
            (
                (body_height * 1.30).round() as u32,
                image::Rgba([92, 92, 98, 255]),
            )
        } else {
            (body_height as u32, image::Rgba([146, 146, 152, 255]))
        };
        // Code indentation nudges the rule right, mirroring the source file.
        let indent = line.len() - line.trim_start().len();
        let offset = (indent.min(12) as f32 * 0.55 * body_height).round() as u32;
        let x = margin_x as u32 + offset.min(content_width as u32 / 2);
        let bar_width = bar_width.min(content_width as u32 - (x - margin_x as u32));
        fill_rect(
            &mut page,
            x,
            y as u32,
            bar_width,
            bar_height,
            colour,
            radius,
        );
        y += gap;
    }

    let mut output = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(page)
        .write_to(&mut output, image::ImageFormat::Png)
        .ok()?;
    Some(output.into_inner())
}

fn fill_rect(
    image: &mut image::RgbaImage,
    x0: u32,
    y0: u32,
    width: u32,
    height: u32,
    colour: image::Rgba<u8>,
    radius: u32,
) {
    if width == 0 || height == 0 {
        return;
    }
    let (image_width, image_height) = image.dimensions();
    let x1 = (x0 + width).min(image_width);
    let y1 = (y0 + height).min(image_height);
    let radius = radius.min(width / 2).min(height / 2);

    for y in y0..y1 {
        for x in x0..x1 {
            if radius > 0 {
                let dx = if x < x0 + radius {
                    x0 + radius - x
                } else if x >= x1 - radius {
                    x + radius + 1 - x1
                } else {
                    0
                };
                let dy = if y < y0 + radius {
                    y0 + radius - y
                } else if y >= y1 - radius {
                    y + radius + 1 - y1
                } else {
                    0
                };
                if dx * dx + dy * dy > radius * radius {
                    continue;
                }
            }
            image.put_pixel(x, y, colour);
        }
    }
}

/// Reads `container.xml`, then the package document, to find the cover image.
fn epub_cover(target: &str) -> Option<String> {
    let container = crate::zip::read_entry(target, &["META-INF/container.xml"])?;
    let container = String::from_utf8_lossy(&container.1);
    let opf_path = xml_tag_attribute(&container, "rootfile", "full-path")?;

    let opf = crate::zip::read_entry(target, &[&opf_path])?;
    let opf = String::from_utf8_lossy(&opf.1);
    let items = xml_tags(&opf, "item");

    // `<meta name="cover" content="id"/>` names the cover manifest item.
    if let Some(cover_id) = xml_tags(&opf, "meta")
        .iter()
        .find(|tag| xml_attribute(tag, "name").as_deref() == Some("cover"))
        .and_then(|tag| xml_attribute(tag, "content"))
    {
        if let Some(href) = items
            .iter()
            .find(|item| xml_attribute(item, "id").as_deref() == Some(cover_id.as_str()))
            .and_then(|item| xml_attribute(item, "href"))
        {
            return resolve_href(&opf_path, &href);
        }
    }
    // EPUB 3: the manifest item declares `properties="cover-image"`.
    for item in &items {
        if xml_attribute(item, "properties")
            .map(|value| value.split_whitespace().any(|part| part == "cover-image"))
            .unwrap_or(false)
        {
            return resolve_href(&opf_path, &xml_attribute(item, "href")?);
        }
    }
    // Last resort: an image whose name looks like a cover.
    for item in &items {
        let media = xml_attribute(item, "media-type").unwrap_or_default();
        let href = xml_attribute(item, "href")?;
        if media.starts_with("image/") && href.to_lowercase().contains("cover") {
            return resolve_href(&opf_path, &href);
        }
    }
    None
}

/// All `<name ...>` opening tags of an XML document. The tag name must end at
/// a boundary so `<item` does not also match `<itemref` (or `<meta` match
/// `<metadata`).
fn xml_tags<'a>(xml: &'a str, name: &str) -> Vec<&'a str> {
    let open = format!("<{name}");
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find(&open) {
        let after = &rest[start..];
        let end = after.find('>').unwrap_or(after.len());
        let boundary = after[open.len()..].chars().next();
        if matches!(
            boundary,
            Some(' ') | Some('\t') | Some('\r') | Some('\n') | Some('>') | Some('/')
        ) {
            out.push(&after[..end]);
        }
        rest = &after[end..];
    }
    out
}

fn xml_attribute(tag: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=");
    let start = tag.find(&needle)? + needle.len();
    let quote = tag[start..].chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let rest = &tag[start + 1..];
    Some(rest[..rest.find(quote)?].to_string())
}

/// Attribute of the first `<tag ...>` element.
fn xml_tag_attribute(xml: &str, tag: &str, name: &str) -> Option<String> {
    xml_tags(xml, tag)
        .first()
        .and_then(|element| xml_attribute(element, name))
}

/// Resolves a package-relative href against the OPF location, decoding %XX
/// escapes and collapsing `.`/`..` as the zip entry names require.
fn resolve_href(base_file: &str, href: &str) -> Option<String> {
    let href = href.split('#').next()?;
    let decoded = percent_decode(href);
    if decoded.starts_with('/') {
        return Some(decoded.trim_start_matches('/').to_string());
    }
    let dir = match base_file.rfind('/') {
        Some(index) => &base_file[..index],
        None => "",
    };
    let mut parts: Vec<&str> = if dir.is_empty() {
        Vec::new()
    } else {
        dir.split('/').collect()
    };
    for part in decoded.split('/') {
        match part {
            ".." => {
                parts.pop();
            }
            "." | "" => {}
            other => parts.push(other),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[index + 1..index + 3], 16) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// Blocks the thread on a WinRT operation without pulling in an async runtime:
/// the waker unparks the thread when the operation completes.
fn block_on<F: Future>(future: F) -> F::Output {
    struct ThreadWaker(std::thread::Thread);
    impl Wake for ThreadWaker {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }
    }

    let waker = Waker::from(Arc::new(ThreadWaker(std::thread::current())));
    let mut context = TaskContext::from_waker(&waker);
    let mut future = std::pin::pin!(future);
    loop {
        match future.as_mut().poll(&mut context) {
            Poll::Ready(value) => return value,
            Poll::Pending => std::thread::park(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{is_blank, render_text_page, xml_to_text};

    #[test]
    fn a_white_page_is_blank_but_text_is_not() {
        let white = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            16,
            16,
            image::Rgba([255, 255, 255, 255]),
        ));
        assert!(is_blank(&white));

        let mut page = image::RgbaImage::from_pixel(16, 16, image::Rgba([255, 255, 255, 255]));
        for x in 0..10 {
            page.put_pixel(x, 8, image::Rgba([30, 30, 30, 255]));
        }
        assert!(!is_blank(&image::DynamicImage::ImageRgba8(page)));
    }

    #[test]
    fn a_text_page_is_rendered_but_blank_text_is_not() {
        assert!(render_text_page("\n\n   \n", 160).is_none());

        let png = render_text_page("标题\n第一段正文\n第二段正文", 160).expect("page");
        let image = image::load_from_memory(&png).expect("png");
        let ink = image
            .to_rgba8()
            .pixels()
            .filter(|pixel| pixel[0] < 200)
            .count();
        assert!(ink > 20, "the page should carry visible rules, got {ink}");
    }

    #[test]
    fn xml_to_text_keeps_paragraphs_and_decodes_entities() {
        let xml = concat!(
            "<?xml version=\"1.0\"?><w:document><w:body>",
            "<w:p><w:r><w:t>Hello</w:t></w:r>",
            "<w:r><w:t xml:space=\"preserve\"> world</w:t></w:r></w:p>",
            "<w:p/><w:p><w:r><w:t>A &amp; B &lt;tag&gt;</w:t></w:r></w:p>",
            "</w:body></w:document>"
        );
        assert_eq!(xml_to_text(xml, "</w:p>"), "Hello world\n\nA & B <tag>");
    }
}

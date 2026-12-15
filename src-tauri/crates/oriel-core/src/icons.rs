//! Shell icons.
//!
//! `SHGetFileInfo` returns exactly the icon Explorer shows, including the real
//! artwork inside an `.exe` and the target app icon for a `.lnk`. No child
//! process, no `System.Drawing`, no per-pixel PowerShell loop. PNGs are cached
//! on disk keyed by path + mtime + size, so a relaunch is instant.

use crate::image_cache::ImageCache;
use std::collections::BTreeMap;
use std::sync::{LazyLock, Mutex};

use base64::Engine;
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS,
    HBITMAP, HDC, HGDIOBJ,
};
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
use windows::Win32::System::Com::{
    CoInitializeEx, CoUninitialize, COINIT, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON,
    SHGFI_LARGEICON, SHGFI_USEFILEATTRIBUTES, SIIGBF, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

use crate::entry;
use crate::paths::wide_path;

static CACHE: LazyLock<Mutex<std::collections::HashMap<String, Option<String>>>> =
    LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

const MEMORY_CACHE_MAX: usize = 3000;

fn cache_key(path: &str, size: i32) -> String {
    match entry::stat(path) {
        Ok(stat) => format!("v3|{size}|{path}|{}|{}", stat.mtime_ms, stat.size),
        Err(_) => format!("v3|{size}|{path}|missing"),
    }
}

fn read_disk_cache(key: &str) -> Option<Option<String>> {
    let value = std::fs::read_to_string(ImageCache::Icons.file(key)?).ok()?;
    if value.is_empty() {
        Some(None)
    } else {
        Some(Some(value))
    }
}

fn write_disk_cache(key: &str, value: Option<&str>) {
    if let Some(file) = ImageCache::Icons.file(key) {
        let _ = std::fs::write(file, value.unwrap_or(""));
    }
}

fn trim(rgba: &mut Vec<u8>, width: u32, height: u32) -> (u32, u32) {
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    let mut any = false;

    for y in 0..height {
        for x in 0..width {
            let alpha = rgba[((y * width + x) * 4 + 3) as usize];
            if alpha > 8 {
                any = true;
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
            }
        }
    }
    if !any {
        return (width, height);
    }

    let new_width = max_x - min_x + 1;
    let new_height = max_y - min_y + 1;
    if new_width == width && new_height == height {
        return (width, height);
    }

    let mut cropped = Vec::with_capacity((new_width * new_height * 4) as usize);
    for y in min_y..=max_y {
        let start = ((y * width + min_x) * 4) as usize;
        let end = start + (new_width * 4) as usize;
        cropped.extend_from_slice(&rgba[start..end]);
    }
    *rgba = cropped;
    (new_width, new_height)
}

// The guard stays on the calling thread, including on early returns.
pub(crate) fn with_com<T>(mode: COINIT, job: impl FnOnce() -> T) -> T {
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _guard = unsafe { CoInitializeEx(None, mode) }
        .is_ok()
        .then(|| Apartment);
    job()
}

struct ScreenDc(HDC);

impl Drop for ScreenDc {
    fn drop(&mut self) {
        unsafe {
            windows::Win32::Graphics::Gdi::ReleaseDC(None, self.0);
        }
    }
}

// A 1-bit DIB needs two palette entries after the bitmap header.
#[repr(C)]
#[derive(Default)]
struct MaskInfo {
    header: BITMAPINFOHEADER,
    colors: [windows::Win32::Graphics::Gdi::RGBQUAD; 2],
}

struct OwnedBitmap(HBITMAP);

impl Drop for OwnedBitmap {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = DeleteObject(HGDIOBJ(self.0 .0));
            }
        }
    }
}

pub(crate) unsafe fn shell_image(
    path: &str,
    size: i32,
    flags: SIIGBF,
) -> Option<(u32, u32, Vec<u8>)> {
    let factory: IShellItemImageFactory =
        SHCreateItemFromParsingName(&HSTRING::from(path), None).ok()?;
    let hbitmap = factory
        .GetImage(SIZE { cx: size, cy: size }, flags | SIIGBF_BIGGERSIZEOK)
        .ok()?;
    if hbitmap.is_invalid() {
        return None;
    }
    let bitmap = OwnedBitmap(hbitmap);
    bitmap_to_rgba(bitmap.0, HBITMAP::default())
}

unsafe fn icon_to_rgba(hicon: HICON) -> Option<(u32, u32, Vec<u8>)> {
    let mut info = ICONINFO::default();
    GetIconInfo(hicon, &mut info).ok()?;
    let color = OwnedBitmap(info.hbmColor);
    let mask = OwnedBitmap(info.hbmMask);
    bitmap_to_rgba(color.0, mask.0)
}

unsafe fn bitmap_to_rgba(hbitmap: HBITMAP, mask_bitmap: HBITMAP) -> Option<(u32, u32, Vec<u8>)> {
    let mut bitmap = BITMAP::default();
    let got = GetObjectW(
        HGDIOBJ(hbitmap.0),
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bitmap as *mut _ as *mut _),
    );
    if got == 0 {
        return None;
    }

    let width = bitmap.bmWidth.max(1) as u32;
    let height = bitmap.bmHeight.max(1) as u32;
    let mut header = BITMAPINFO::default();
    header.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    header.bmiHeader.biWidth = width as i32;
    header.bmiHeader.biHeight = -(height as i32);
    header.bmiHeader.biPlanes = 1;
    header.bmiHeader.biBitCount = 32;
    header.bmiHeader.biCompression = 0;

    let len = (width as usize)
        .checked_mul(height as usize)?
        .checked_mul(4)?;
    let mut buffer = vec![0u8; len];
    let hdc: HDC = windows::Win32::Graphics::Gdi::GetDC(None);
    if hdc.is_invalid() {
        return None;
    }
    let dc = ScreenDc(hdc);
    let lines = GetDIBits(
        dc.0,
        hbitmap,
        0,
        height,
        Some(buffer.as_mut_ptr() as *mut _),
        &mut header,
        DIB_RGB_COLORS,
    );
    if lines == 0 {
        return None;
    }
    let has_alpha = buffer.chunks_exact(4).any(|pixel| pixel[3] != 0);
    if !has_alpha && !mask_bitmap.is_invalid() {
        // Legacy icons carry their transparency in a 1bpp mask instead.
        let mut info = MaskInfo::default();
        info.header.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        info.header.biWidth = width as i32;
        info.header.biHeight = -(height as i32);
        info.header.biPlanes = 1;
        info.header.biBitCount = 1;
        let stride = width.div_ceil(32) as usize * 4;
        let mut mask = vec![0u8; stride * height as usize];
        let mask_lines = GetDIBits(
            dc.0,
            mask_bitmap,
            0,
            height,
            Some(mask.as_mut_ptr() as *mut _),
            std::ptr::addr_of_mut!(info).cast::<BITMAPINFO>(),
            DIB_RGB_COLORS,
        );
        if mask_lines != 0 {
            for y in 0..height as usize {
                for x in 0..width as usize {
                    let byte = mask[y * stride + x / 8];
                    let bit = (byte >> (7 - (x % 8))) & 1;
                    let index = (y * width as usize + x) * 4 + 3;
                    buffer[index] = if bit == 1 { 0 } else { 255 };
                }
            }
        }
    } else if !has_alpha {
        for pixel in buffer.chunks_exact_mut(4) {
            pixel[3] = 255;
        }
    }
    drop(dc);
    // GetDIBits hands back BGRA; the PNG encoder wants RGBA.
    for pixel in buffer.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }

    let (out_width, out_height) = trim(&mut buffer, width, height);
    Some((out_width, out_height, buffer))
}

pub(crate) fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(out)
}

fn extract(path: &str, size: i32) -> Option<String> {
    let converted = unsafe {
        shell_image(path, size, SIIGBF_ICONONLY).or_else(|| extract_with_shfileinfo(path))
    }?;
    let (width, height, rgba) = converted;
    let png = encode_png(width, height, &rgba)?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(png);
    Some(format!("data:image/png;base64,{encoded}"))
}

unsafe fn extract_with_shfileinfo(path: &str) -> Option<(u32, u32, Vec<u8>)> {
    let wide = wide_path(path);
    let mut info = SHFILEINFOW::default();
    let size = std::mem::size_of::<SHFILEINFOW>() as u32;

    let flags = SHGFI_ICON | SHGFI_LARGEICON;
    let mut result = SHGetFileInfoW(
        PCWSTR(wide.as_ptr()),
        FILE_ATTRIBUTE_NORMAL,
        Some(&mut info),
        size,
        flags,
    );

    if result == 0 {
        // The file may be gone; ask the shell for the icon of its extension.
        result = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            FILE_ATTRIBUTE_NORMAL,
            Some(&mut info),
            size,
            flags | SHGFI_USEFILEATTRIBUTES,
        );
    }

    if result == 0 || info.hIcon.is_invalid() {
        return None;
    }

    let converted = icon_to_rgba(info.hIcon);
    let _ = DestroyIcon(info.hIcon);
    converted
}

fn remember(key: String, value: Option<String>) {
    if let Ok(mut cache) = CACHE.lock() {
        if cache.len() >= MEMORY_CACHE_MAX {
            cache.clear();
        }
        cache.insert(key, value);
    }
}

/// Icons for up to 120 paths, as data URLs. Missing entries stay `None`.
///
/// `size` is clamped to 16..=256; the grid asks for 64, the preview pane asks
/// for 256 so executable artwork is not upscaled from a 64 px bitmap.
pub fn icons(paths: &[String], size: i32) -> BTreeMap<String, Option<String>> {
    let mut out = BTreeMap::new();
    let size = size.clamp(16, 256);

    with_com(COINIT_APARTMENTTHREADED, || {
        for path in paths.iter().take(120) {
            let key = cache_key(path, size);

            if let Ok(cache) = CACHE.lock() {
                if let Some(value) = cache.get(&key) {
                    out.insert(path.clone(), value.clone());
                    continue;
                }
            }

            if let Some(cached) = read_disk_cache(&key) {
                remember(key, cached.clone());
                out.insert(path.clone(), cached);
                continue;
            }

            let value = extract(path, size);
            write_disk_cache(&key, value.as_deref());
            remember(key, value.clone());
            out.insert(path.clone(), value);
        }
    });

    out
}

/// Clears the on-disk and in-memory cache, used by "refresh icons" in settings.
pub fn clear_cache() {
    if let Ok(mut cache) = CACHE.lock() {
        cache.clear();
    }
    if let Some(dir) = ImageCache::Icons.directory() {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

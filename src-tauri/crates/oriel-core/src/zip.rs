//! Minimal zip reader for pulling one entry out of an OOXML or EPUB file.
//!
//! Only what thumbnails need: the end-of-central-directory record, the
//! central directory, and one local entry. Stored and deflated entries are
//! supported (the only methods Office and ebook tools use), and the entry is
//! capped so a malicious archive cannot balloon into memory.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};

/// 32 MiB: a cover or a document thumbnail is never near this.
const MAX_ENTRY_BYTES: u64 = 32 * 1024 * 1024;
/// The central directory of a huge Office file is still far below this.
const MAX_DIRECTORY_BYTES: u64 = 16 * 1024 * 1024;

fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        bytes.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        bytes.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

/// First entry whose name matches one of `wanted` (case-insensitive), as
/// `(name, decompressed bytes)`.
pub fn read_entry(path: &str, wanted: &[&str]) -> Option<(String, Vec<u8>)> {
    let mut file = File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    if length < 22 {
        return None;
    }

    // The EOCD record sits at the end, after an optional comment.
    let tail_length = length.min(66_000);
    file.seek(SeekFrom::Start(length - tail_length)).ok()?;
    let mut tail = vec![0u8; tail_length as usize];
    file.read_exact(&mut tail).ok()?;
    let eocd = (0..=tail.len().checked_sub(22)?)
        .rev()
        .find(|index| u32_at(&tail, *index) == Some(0x0605_4b50))?;

    let entries = u16_at(&tail, eocd + 10)? as usize;
    let directory_size = u32_at(&tail, eocd + 12)? as u64;
    let directory_offset = u32_at(&tail, eocd + 16)? as u64;
    if directory_size == 0 || directory_size > MAX_DIRECTORY_BYTES {
        return None;
    }

    file.seek(SeekFrom::Start(directory_offset)).ok()?;
    let mut directory = vec![0u8; directory_size as usize];
    file.read_exact(&mut directory).ok()?;

    let mut cursor = 0usize;
    for _ in 0..entries {
        if u32_at(&directory, cursor) != Some(0x0201_4b50) {
            break;
        }
        let method = u16_at(&directory, cursor + 10)?;
        let compressed_size = u32_at(&directory, cursor + 20)? as u64;
        let name_length = u16_at(&directory, cursor + 28)? as usize;
        let extra_length = u16_at(&directory, cursor + 30)? as usize;
        let comment_length = u16_at(&directory, cursor + 32)? as usize;
        let local_offset = u32_at(&directory, cursor + 42)? as u64;
        let name_start = cursor + 46;
        let name = String::from_utf8_lossy(directory.get(name_start..name_start + name_length)?)
            .to_string();
        cursor = name_start + name_length + extra_length + comment_length;

        if !wanted.iter().any(|item| name.eq_ignore_ascii_case(item)) {
            continue;
        }
        if compressed_size == 0 || compressed_size > MAX_ENTRY_BYTES {
            return None;
        }

        // The local header repeats the name/extra lengths, which can differ
        // from the central directory, so the data offset is computed here.
        file.seek(SeekFrom::Start(local_offset)).ok()?;
        let mut header = [0u8; 30];
        file.read_exact(&mut header).ok()?;
        if u32_at(&header, 0) != Some(0x0403_4b50) {
            return None;
        }
        let local_name = u16_at(&header, 26)? as u64;
        let local_extra = u16_at(&header, 28)? as u64;
        file.seek(SeekFrom::Start(
            local_offset + 30 + local_name + local_extra,
        ))
        .ok()?;
        let mut data = vec![0u8; compressed_size as usize];
        file.read_exact(&mut data).ok()?;

        return match method {
            0 => Some((name, data)),
            8 => {
                let mut out = Vec::new();
                flate2::read::DeflateDecoder::new(&data[..])
                    .take(MAX_ENTRY_BYTES)
                    .read_to_end(&mut out)
                    .ok()?;
                Some((name, out))
            }
            _ => None,
        };
    }
    None
}

#[cfg(test)]
mod tests {
    use super::read_entry;

    #[test]
    fn a_missing_archive_is_not_an_error() {
        assert!(read_entry("Z:\\does\\not\\exist.docx", &["docProps/thumbnail.jpeg"]).is_none());
    }
}

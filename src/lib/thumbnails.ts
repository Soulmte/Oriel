import type { EntryDto } from "@oriel/shared";
import { api } from "./api";

/**
 * Documents whose content makes a useful 52 px preview. Source code and config
 * files are left out on purpose: their language badge (TS, PY, CU…) identifies
 * them better than a page of unreadable grey rules, and this is also what
 * Finder shows for source files.
 */
const DOCUMENT_TEXT_EXTENSIONS = [
  "txt",
  "text",
  "md",
  "markdown",
  "mdx",
  "rst",
  "adoc",
  "log",
  "nfo",
  "csv",
  "tsv",
  "srt",
  "vtt",
  "ass",
  "tex",
  "typ",
  "qmd",
];

/**
 * Formats the thumbnail endpoint can answer for: raster images decoded
 * locally, plus the document/video/audio types Windows' own thumbnail
 * handlers cover. A missing handler simply falls back to the file icon.
 */
export const THUMBNAIL_EXTENSIONS = new Set([
  ...DOCUMENT_TEXT_EXTENSIONS,
  "png",
  "jpg",
  "jpeg",
  "jfif",
  "webp",
  "gif",
  "bmp",
  "avif",
  "tif",
  "tiff",
  "heic",
  "epub",
  "pdf",
  "docx",
  "docm",
  "dotx",
  "doc",
  "xlsx",
  "xlsm",
  "xls",
  "pptx",
  "pptm",
  "ppt",
  "mp4",
  "m4v",
  "mkv",
  "avi",
  "mov",
  "webm",
  "wmv",
  "mpg",
  "mpeg",
  "mp3",
  "m4a",
  "flac",
  "wav",
  "aac",
  "ogg",
  "wma",
  "opus",
]);

/**
 * Thumbnail URL for an entry, or `undefined` when the entry should keep its
 * generated icon. Every view goes through here so the rule never drifts —
 * grid, list, columns, gallery and split panes all show the same picture.
 */
export function thumbnailFor(entry: EntryDto, size = 160): string | undefined {
  if (entry.kind !== "file") return undefined;
  // The browser renders SVG itself, so the views can show the real drawing
  // instead of asking the service for a raster it cannot produce.
  if (entry.ext === "svg") return api.mediaUrl(entry.path);
  if (!THUMBNAIL_EXTENSIONS.has(entry.ext)) return undefined;
  return api.thumbnailUrl(entry.path, entry.mtimeMs, size);
}

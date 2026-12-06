/** Format sets shared by the Quick Look overlay and the right-side inspector. */

/** Types that never carry readable text, so the preview request is skipped. */
export const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "jfif", "gif", "webp", "avif", "bmp", "ico", "heic",
  "tif", "tiff", "psd", "ai", "eps", "fig", "sketch", "xd",
  "mp4", "mkv", "mov", "avi", "webm", "flv", "wmv", "m4v", "mpg", "mpeg",
  "mp3", "wav", "flac", "m4a", "ogg", "opus", "aac", "wma", "aiff",
  "zip", "rar", "7z", "tar", "gz", "bz2", "xz", "zst", "cab", "deb", "rpm",
  "exe", "msi", "msix", "msixbundle", "appx", "apk", "ipa", "dll", "sys",
  "iso", "img", "vhd", "vhdx", "dmg",
  "pdf", "doc", "dot", "rtf", "odt", "pages",
  "xls", "xlsx", "xlsm", "xlsb", "ods", "numbers",
  "ppt", "pps", "odp", "key",
  "epub", "mobi", "azw", "azw3", "fb2", "djvu", "chm",
  "ttf", "otf", "woff", "woff2", "eot",
]);

export const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "webm", "mov", "mkv", "avi", "wmv", "flv"]);
export const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "flac", "m4a", "ogg", "opus", "aac", "wma", "aiff"]);
/** Raster formats the browser can paint. */
export const IMAGE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "jfif", "gif", "webp", "avif", "bmp", "ico", "heic", "tif", "tiff",
]);
/** Formats whose transparency reads better on a checkerboard. */
export const ALPHA_IMAGE_EXTENSIONS = new Set(["png", "webp", "gif", "avif", "svg", "ico", "tif", "tiff"]);
/** Formats the browser can animate; a raster thumbnail would freeze them. */
export const ANIMATED_IMAGE_EXTENSIONS = new Set(["gif", "apng", "webp"]);

export const MAX_PREVIEW_CHARS = 20000;
/** Rendered as formatted text instead of a raw code block. */
export const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);
/** Zip-based Word documents rendered page-for-page; legacy .doc stays text. */
export const DOCX_EXTS = new Set(["docx", "docm", "dotx", "dotm"]);
/** Zip-based PowerPoint decks rendered slide-by-slide; legacy .ppt stays text. */
export const PPTX_EXTS = new Set(["pptx", "pptm", "ppsx", "potx"]);
/** Spreadsheets parsed in the webview and rendered as a table. */
export const SPREADSHEET_EXTS = new Set([
  "xlsx",
  "xlsm",
  "xlsb",
  "xls",
  "ods",
]);
/** Office packages whose text the service extracts with 7-Zip. */
export const OFFICE_TEXT_EXTS = new Set(["docx", "docm", "dotx", "dotm"]);

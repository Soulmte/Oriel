import type { EntryDto } from "@oriel/shared";

/**
 * `.ts` / `.mts` are the two suffixes a file manager cannot classify from the
 * name alone: TypeScript modules in a source tree, MPEG transport streams in a
 * recording folder. macOS answers this with UTIs and the default app; a listing
 * already carries one useful signal, the file size, plus release-style names.
 */
const TRANSPORT_STREAM_EXTENSIONS = new Set(["ts", "mts"]);
const TRANSPORT_STREAM_MIN_BYTES = 4 * 1024 * 1024;
const TRANSPORT_STREAM_NAME = /(?:^|[^a-z0-9])s\d{1,2}e\d{1,2}(?:[^a-z0-9]|$)|(?:^|[^a-z0-9])\d{3,4}p(?:[^a-z0-9]|$)/i;

export function isTransportStream(entry: EntryDto): boolean {
  if (entry.kind !== "file" || !TRANSPORT_STREAM_EXTENSIONS.has(entry.ext)) {
    return false;
  }
  return (
    entry.size >= TRANSPORT_STREAM_MIN_BYTES ||
    TRANSPORT_STREAM_NAME.test(entry.name)
  );
}

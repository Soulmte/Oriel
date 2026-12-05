/**
 * Small helpers for the metadata tokens understood by the Rust search query
 * parser (`kind:`, `ext:`, `size:`, `date:`). The tokens stay in the visible
 * search text so users can combine them with free words and edit them.
 */

const FILTER_KEYS = ["kind", "ext", "size", "date"] as const;
const FILTER_KEY_SET = new Set<string>(FILTER_KEYS);

export type FilterKey = (typeof FILTER_KEYS)[number];

/** Result cap shared by the stream URL, the merge step and the UI copy. */
export const SEARCH_RESULT_LIMIT = 20_000;

function splitQuery(query: string): string[] {
  return query.trim().split(/\s+/).filter(Boolean);
}

function keyOf(token: string): string | null {
  const index = token.indexOf(":");
  if (index <= 0) return null;
  const key = token.slice(0, index).toLowerCase();
  return FILTER_KEY_SET.has(key) ? key : null;
}

/** Current raw value for a filter key, e.g. `image` or `>10mb`. */
export function filterValue(query: string, key: FilterKey): string | null {
  for (const token of splitQuery(query)) {
    const index = token.indexOf(":");
    if (index <= 0) continue;
    if (token.slice(0, index).toLowerCase() === key) return token.slice(index + 1);
  }
  return null;
}

/** All raw values for a filter key, e.g. several `kind:` tokens. */
export function filterValues(query: string, key: FilterKey): string[] {
  const values: string[] = [];
  for (const token of splitQuery(query)) {
    const index = token.indexOf(":");
    if (index <= 0) continue;
    if (token.slice(0, index).toLowerCase() !== key) continue;
    const raw = token.slice(index + 1);
    if (key === "ext") {
      for (const part of raw.split(/[,;]/)) {
        const value = part.trim();
        if (value) values.push(value);
      }
    } else if (raw) {
      values.push(raw);
    }
  }
  return values;
}

/** Replaces every token for one filter key; `ext` stays comma-separated. */
export function setFilterValues(
  query: string,
  key: FilterKey,
  values: string[],
): string {
  const tokens = splitQuery(query).filter((token) => keyOf(token) !== key);
  const cleaned = values.map((value) => value.trim()).filter(Boolean);
  if (key === "ext") {
    if (cleaned.length > 0) tokens.push(`ext:${cleaned.join(",")}`);
  } else {
    for (const value of cleaned) tokens.push(`${key}:${value}`);
  }
  return tokens.join(" ");
}

/** Replaces (or removes, with `null`) one filter while keeping free text. */
export function setFilter(query: string, key: FilterKey, value: string | null): string {
  const tokens = splitQuery(query).filter((token) => keyOf(token) !== key);
  const trimmed = value?.trim();
  if (trimmed) tokens.push(`${key}:${trimmed}`);
  return tokens.join(" ");
}

export function hasFilters(query: string): boolean {
  return splitQuery(query).some((token) => keyOf(token) !== null);
}

export function clearFilters(query: string): string {
  return splitQuery(query)
    .filter((token) => keyOf(token) === null)
    .join(" ");
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Date `days` ago at local noon, safe across DST changes. */
export function daysAgo(days: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return isoDate(date);
}

export function startOfYear(): string {
  return `${new Date().getFullYear()}-01-01`;
}

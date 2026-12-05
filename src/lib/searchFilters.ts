import { daysAgo, startOfYear } from "./searchQuery";

/** Filters picked from the toolbar, kept out of the search input text. */
export interface SearchFilters {
  kinds: string[];
  date: string | null;
  size: string | null;
}

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  kinds: [],
  date: null,
  size: null,
};

export const KIND_FILTERS = [
  { value: "image", label: "图片" },
  { value: "video", label: "视频" },
  { value: "audio", label: "音频" },
  { value: "document", label: "文档" },
  { value: "archive", label: "压缩包" },
  { value: "folder", label: "文件夹" },
];

export const SIZE_FILTERS = [
  { value: "<1mb", label: "小于 1 MB" },
  { value: "1mb..10mb", label: "1–10 MB" },
  { value: "10mb..100mb", label: "10–100 MB" },
  { value: ">100mb", label: "大于 100 MB" },
];

export function dateFilters(): Array<{ value: string; label: string }> {
  return [
    { value: `>=${daysAgo(0)}`, label: "今天" },
    { value: `>=${daysAgo(6)}`, label: "最近 7 天" },
    { value: `>=${daysAgo(29)}`, label: "最近 30 天" },
    { value: `>=${startOfYear()}`, label: "今年" },
  ];
}

export function hasActiveFilters(filters: SearchFilters): boolean {
  return filters.kinds.length > 0 || filters.date !== null || filters.size !== null;
}

/** Merges the free text with the filter tokens the Rust parser understands. */
export function composeSearchQuery(text: string, filters: SearchFilters): string {
  const tokens = filters.kinds.map((kind) => `kind:${kind}`);
  if (filters.date) tokens.push(`date:${filters.date}`);
  if (filters.size) tokens.push(`size:${filters.size}`);
  const free = text.trim();
  return free ? `${free} ${tokens.join(" ")}`.trim() : tokens.join(" ");
}

export function kindLabel(value: string): string | undefined {
  return KIND_FILTERS.find((item) => item.value === value)?.label;
}

export function sizeLabel(value: string): string | undefined {
  return SIZE_FILTERS.find((item) => item.value === value)?.label;
}

export function dateLabel(value: string): string | undefined {
  return dateFilters().find((item) => item.value === value)?.label;
}

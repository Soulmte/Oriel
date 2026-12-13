/**
 * Saved searches ("smart folders"): a name plus the search text, the toolbar
 * filters and the scope, stored locally so one click can replay the query.
 */

import type { SearchFilters } from "./searchFilters";
import { EMPTY_SEARCH_FILTERS } from "./searchFilters";

export type SavedSearchScope = "folder" | "disk" | "all";

export interface SavedSearch {
  id: string;
  name: string;
  /** Text typed in the search field (may contain kind:/size:/date: tokens). */
  query: string;
  filters: SearchFilters;
  scope: SavedSearchScope;
  createdAt: number;
}

export const SAVED_SEARCH_STORAGE_KEY = "oriel:saved-searches";

const SCOPES: SavedSearchScope[] = ["folder", "disk", "all"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Tolerates anything: a broken entry is dropped instead of breaking startup. */
function sanitize(raw: unknown): SavedSearch | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) return null;
  const query = typeof raw.query === "string" ? raw.query : "";
  const filtersRaw = isRecord(raw.filters) ? raw.filters : {};
  const filters: SearchFilters = {
    kinds: Array.isArray(filtersRaw.kinds)
      ? filtersRaw.kinds.filter((item): item is string => typeof item === "string")
      : [],
    date: typeof filtersRaw.date === "string" ? filtersRaw.date : null,
    size: typeof filtersRaw.size === "string" ? filtersRaw.size : null,
  };
  const scope = SCOPES.includes(raw.scope as SavedSearchScope)
    ? (raw.scope as SavedSearchScope)
    : "disk";
  return {
    id:
      typeof raw.id === "string" && raw.id
        ? raw.id
        : newSavedSearchId(),
    name,
    query,
    filters,
    scope,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
  };
}

export function readSavedSearches(): SavedSearch[] {
  try {
    const text = localStorage.getItem(SAVED_SEARCH_STORAGE_KEY);
    if (!text) return [];
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitize)
      .filter((item): item is SavedSearch => item !== null);
  } catch {
    return [];
  }
}

export function writeSavedSearches(searches: SavedSearch[]): void {
  try {
    localStorage.setItem(SAVED_SEARCH_STORAGE_KEY, JSON.stringify(searches));
  } catch {
    // Preferences are best effort; the session keeps its in-memory list.
  }
}

export function newSavedSearchId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** A readable default name for the save dialog, from the query itself. */
export function suggestedSearchName(query: string, filters: SearchFilters): string {
  const text = query.trim();
  if (text) return text.length > 32 ? `${text.slice(0, 32)}…` : text;
  const parts: string[] = [];
  if (filters.kinds.length > 0) parts.push(filters.kinds.join("、"));
  if (filters.date) parts.push("日期");
  if (filters.size) parts.push("大小");
  return parts.length > 0 ? parts.join(" · ") : "搜索";
}

/** Filters a saved search may have lost from an older schema. */
export function normalizedFilters(filters: SearchFilters): SearchFilters {
  return {
    kinds: filters.kinds ?? EMPTY_SEARCH_FILTERS.kinds,
    date: filters.date ?? null,
    size: filters.size ?? null,
  };
}

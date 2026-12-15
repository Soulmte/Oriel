import type { EntryDto } from "@oriel/shared";
import { DEFAULT_TAG_DEFINITIONS, isTagId, sortTagIds, tagKey } from "../../lib/tags";
import type { TagAssignments, TagDefinition } from "../../lib/tags";
import type {
  SearchScope,
  PaneLayout,
  ListColumnKey,
  SidebarFavorite,
  SidebarSections,
} from "../types";

import { RECENT_KEY, RECENT_FILES_KEY } from './session';
import { readLibraryField } from './library';
export * from './session';

export function readRecentFolders(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .slice(0, 12);
  } catch {
    return [];
  }
}

/** Recently opened files for the start page; treated as a best-effort cache. */
export function readRecentFiles(): EntryDto[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is EntryDto => {
        if (!item || typeof item !== "object") return false;
        const value = item as Partial<EntryDto>;
        return (
          typeof value.path === "string" &&
          value.path.length > 0 &&
          typeof value.name === "string" &&
          value.kind === "file"
        );
      })
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function readSearchScope(): SearchScope {
  try {
    const raw = localStorage.getItem(PREF.searchScope);
    if (raw === "disk" || raw === "all") return raw;
    if (raw === "folder") {
      // Earlier builds defaulted to “当前文件夹”, so a stored `folder` was
      // almost never a deliberate choice. Widen it once, then respect the
      // user's pick from this version onwards.
      if (!localStorage.getItem(PREF.searchScopeMigrated)) {
        localStorage.setItem(PREF.searchScope, "disk");
        localStorage.setItem(PREF.searchScopeMigrated, "1");
        return "disk";
      }
      return "folder";
    }
  } catch {
    // Private windows reject storage; fall through to the default.
  }
  // A file manager that only looks inside the open folder repeats Explorer's
  // worst habit; the disk-wide scope is the useful default.
  return "disk";
}

export const PREF = {
  view: "oriel:pref-view",
  sortKey: "oriel:pref-sort-key",
  sortDir: "oriel:pref-sort-dir",
  showHidden: "oriel:pref-show-hidden",
  startLocation: "oriel:pref-start-location",
  externalOpenMode: "oriel:pref-external-open",
  restoreTabs: "oriel:pref-restore-tabs",
  sidebarFavorites: "oriel:pref-sidebar-favorites",
  singleClickOpen: "oriel:pref-single-click-open",
  confirmDelete: "oriel:pref-confirm-delete",
  selectionBar: "oriel:pref-selection-bar",
  itemCheckboxes: "oriel:pref-item-checkboxes",
  showThumbnails: "oriel:pref-show-thumbnails",
  textThumbnails: "oriel:pref-text-thumbnails",
  wordThumbnails: "oriel:pref-word-thumbnails",
  listColumns: "oriel:pref-list-columns",
  preview: "oriel:pref-preview",
  searchScope: "oriel:pref-search-scope",
  /** Marks the one-time widening from the old folder-only default. */
  searchScopeMigrated: "oriel:pref-search-scope-v2",
  group: "oriel:pref-group",
  layout: "oriel:pref-layout",
  foldersFirst: "oriel:pref-folders-first",
  sidebarSections: "oriel:pref-sidebar-sections",
  hiddenSpecials: "oriel:pref-hidden-specials",
} as const;

export function readString<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): T {
  try {
    const raw = localStorage.getItem(key);
    return raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

export function readBoolean(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback;
  }
}

export function readLayout(): PaneLayout {
  return readString<PaneLayout>(PREF.layout, "1", ["1", "2", "3", "4"]);
}

export const LIST_COLUMNS: ListColumnKey[] = ["ago", "date", "size", "kind"];

export function readListColumns(): ListColumnKey[] {
  try {
    const raw = localStorage.getItem(PREF.listColumns);
    if (!raw) return [...LIST_COLUMNS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...LIST_COLUMNS];
    const kept = LIST_COLUMNS.filter((key) => parsed.includes(key));
    return kept.length > 0 ? kept : [...LIST_COLUMNS];
  } catch {
    return [...LIST_COLUMNS];
  }
}

export const DEFAULT_SIDEBAR_SECTIONS: SidebarSections = {
  pinned: true,
  favorites: true,
  locations: true,
  tags: true,
  tools: true,
};

/**
 * First-run sidebar recommendation. The sidebar should stay scannable, so only
 * the everyday folders are visible; the rest can be enabled in Settings.
 */
export const RECOMMENDED_HIDDEN_SPECIALS = [
  "music",
  "videos",
  "applications",
  "tmp",
];


export function readSidebarSections(): SidebarSections {
  try {
    const raw = localStorage.getItem(PREF.sidebarSections);
    if (!raw) return { ...DEFAULT_SIDEBAR_SECTIONS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_SIDEBAR_SECTIONS };
    const value = parsed as Partial<SidebarSections>;
    return {
      pinned:
        typeof value.pinned === "boolean"
          ? value.pinned
          : DEFAULT_SIDEBAR_SECTIONS.pinned,
      favorites:
        typeof value.favorites === "boolean"
          ? value.favorites
          : DEFAULT_SIDEBAR_SECTIONS.favorites,
      locations:
        typeof value.locations === "boolean"
          ? value.locations
          : DEFAULT_SIDEBAR_SECTIONS.locations,
      tags:
        typeof value.tags === "boolean"
          ? value.tags
          : DEFAULT_SIDEBAR_SECTIONS.tags,
      tools:
        typeof value.tools === "boolean"
          ? value.tools
          : DEFAULT_SIDEBAR_SECTIONS.tools,
    };
  } catch {
    return { ...DEFAULT_SIDEBAR_SECTIONS };
  }
}

export function writeSidebarSections(value: SidebarSections): void {
  writePreference(PREF.sidebarSections, JSON.stringify(value));
}

export function readHiddenSpecialFolders(): string[] {
  try {
    const raw = localStorage.getItem(PREF.hiddenSpecials);
    if (raw === null) return [...RECOMMENDED_HIDDEN_SPECIALS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...RECOMMENDED_HIDDEN_SPECIALS];
    return parsed.filter(
      (item): item is string => typeof item === "string" && item.length > 0,
    );
  } catch {
    return [...RECOMMENDED_HIDDEN_SPECIALS];
  }
}

export function writeHiddenSpecialFolders(value: string[]): void {
  writePreference(PREF.hiddenSpecials, JSON.stringify(value));
}

export function readTagDefinitions(): TagDefinition[] {
  const defaults = () =>
    DEFAULT_TAG_DEFINITIONS.map((tag) => ({ ...tag }));
  try {
    const raw = readLibraryField('tagDefinitions');
    if (raw === null) return defaults();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults();

    const seen = new Set<string>();
    const definitions: TagDefinition[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const value = item as Partial<TagDefinition>;
      if (typeof value.id !== "string" || !value.id.trim()) continue;
      if (seen.has(value.id)) continue;
      const name =
        typeof value.name === "string" && value.name.trim()
          ? value.name.trim()
          : "";
      if (!name) continue;
      const color =
        typeof value.color === "string" &&
        /^#[0-9a-f]{6}$/i.test(value.color)
          ? value.color
          : "#0a84ff";
      seen.add(value.id);
      definitions.push({ id: value.id, name, color });
    }
    // An explicit empty list means the user deleted every tag.
    return definitions;
  } catch {
    return defaults();
  }
}


export function readTagAssignments(): TagAssignments {
  try {
    const raw = readLibraryField('tagAssignments');
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const definitions = readTagDefinitions();
    const assignments: TagAssignments = {};
    for (const [path, tags] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(tags)) continue;
      const valid = sortTagIds(tags.filter(isTagId), definitions);
      if (valid.length > 0) assignments[tagKey(path)] = valid;
    }
    return assignments;
  } catch {
    return {};
  }
}


export function writePreference(key: string, value: string | boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Preferences are best-effort; private windows can reject storage.
  }
}

export function readFavoriteFolders(newFavoriteId: () => string): SidebarFavorite[] {
  try {
    const raw = readLibraryField('favoriteFolders');
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const folders: SidebarFavorite[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const value = item as Partial<SidebarFavorite>;
      if (typeof value.path !== "string" || value.path.trim().length === 0) continue;
      const dedupe = value.path.toLowerCase();
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      folders.push({
        id:
          typeof value.id === "string" && value.id.length > 0
            ? value.id
            : newFavoriteId(),
        path: value.path,
        name: typeof value.name === "string" ? value.name : "",
      });
    }
    return folders;
  } catch {
    return [];
  }
}

export function writeSearchScope(scope: SearchScope) {
  writePreference(PREF.searchScope, scope);
  writePreference(PREF.searchScopeMigrated, "1");
}
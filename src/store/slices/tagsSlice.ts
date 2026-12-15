import type { EntryDto } from "@oriel/shared";
import { api } from "../../lib/api";
import { parentPath } from "../../lib/format";
import { EMPTY_SEARCH_FILTERS } from "../../lib/searchFilters";
import { isTagId, matchesTagFilter, sortTagIds, tagKey } from "../../lib/tags";
import type { TagAssignments, TagDefinition, TagId } from "../../lib/tags";
import type { SliceContext } from "../types";
import {
  readTagDefinitions,
  readTagAssignments,
} from "../persistence";

export interface TagsSlice {
  /** User-visible tag library (name + colour). */
  tagDefinitions: TagDefinition[];
  /** Local tags keyed by normalized absolute path. */
  tagAssignments: TagAssignments;
  /** Sidebar tag filter; multiple tags are intersected. */
  tagFilter: TagId[];
  /** Global matches for the active tag filter (all locations, not just here). */
  tagResults: EntryDto[] | null;
  tagLoading: boolean;
  /** Rebuilds `tagResults` by resolving every tagged path on disk. */
  loadTagResults: () => Promise<void>;
  setEntryTags: (paths: string[], tags: TagId[]) => void;
  addTagDefinition: (name: string, color: string) => string;
  updateTagDefinition: (
    id: string,
    patch: Partial<Pick<TagDefinition, "name" | "color">>,
  ) => void;
  deleteTagDefinition: (id: string) => void;
  toggleTagFilter: (tag: TagId) => void;
  clearTagFilter: () => void;
  clearAllTags: () => void;
  /** Settings → Tags import: definitions are optional for v1 files. */
  replaceTagData: (
    definitions: TagDefinition[] | undefined,
    assignments: TagAssignments,
  ) => void;
  /** Used by the legacy paths; kept for import compatibility. */
  replaceTagAssignments: (assignments: TagAssignments) => void;
}

export function createTagsSlice({ set, get, runtime }: SliceContext): TagsSlice {
  let tagDefSeq = 0;

  function newTagDefinitionId(): string {
    tagDefSeq += 1;
    return `tag-${Date.now().toString(36)}-${tagDefSeq}`;
  }

  return {
    tagDefinitions: readTagDefinitions(),

    tagAssignments: readTagAssignments(),

    tagFilter: [],

    tagResults: null,

    tagLoading: false,

    addTagDefinition(name, color) {
      const clean = name.trim();
      if (!clean) return "";
      const tag: TagDefinition = {
        id: newTagDefinitionId(),
        name: clean,
        color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#0a84ff",
      };
      const tagDefinitions = [...get().tagDefinitions, tag];
      set({ tagDefinitions });
      return tag.id;
    },

    updateTagDefinition(id, patch) {
      let changed = false;
      const tagDefinitions = get().tagDefinitions.map((tag) => {
        if (tag.id !== id) return tag;
        const name =
          patch.name !== undefined && patch.name.trim()
            ? patch.name.trim()
            : tag.name;
        const color =
          patch.color !== undefined && /^#[0-9a-f]{6}$/i.test(patch.color)
            ? patch.color
            : tag.color;
        if (name === tag.name && color === tag.color) return tag;
        changed = true;
        return { ...tag, name, color };
      });
      if (!changed) return;
      set({ tagDefinitions });
    },

    deleteTagDefinition(id) {
      const tagDefinitions = get().tagDefinitions.filter(
        (tag) => tag.id !== id,
      );
      if (tagDefinitions.length === get().tagDefinitions.length) return;

      let assignments = get().tagAssignments;
      let changed = false;
      const next: TagAssignments = {};
      for (const [path, tags] of Object.entries(assignments)) {
        if (!tags.includes(id)) {
          next[path] = tags;
          continue;
        }
        changed = true;
        const remaining = tags.filter((tag) => tag !== id);
        if (remaining.length > 0) next[path] = remaining;
      }
      if (changed) assignments = next;

      const tagFilter = get().tagFilter.filter((tag) => tag !== id);
      set({ tagDefinitions, tagAssignments: assignments, tagFilter });
      if (tagFilter.length > 0) void get().loadTagResults();
      else set({ tagResults: null, tagLoading: false });
    },

    replaceTagData(definitions, assignments) {
      const tagDefinitions = definitions
        ? (() => {
            const seen = new Set<string>();
            const out: TagDefinition[] = [];
            for (const item of definitions) {
              if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
              if (seen.has(item.id)) continue;
              const name =
                typeof item.name === "string" && item.name.trim()
                  ? item.name.trim()
                  : "";
              if (!name) continue;
              seen.add(item.id);
              out.push({
                id: item.id,
                name,
                color:
                  typeof item.color === "string" &&
                  /^#[0-9a-f]{6}$/i.test(item.color)
                    ? item.color
                    : "#0a84ff",
              });
            }
            return out;
          })()
        : get().tagDefinitions;

      const valid = new Set(tagDefinitions.map((tag) => tag.id));
      const clean: TagAssignments = {};
      for (const [path, tags] of Object.entries(assignments)) {
        const kept = sortTagIds(
          tags.filter((tag) => isTagId(tag) && valid.has(tag)),
          tagDefinitions,
        );
        if (kept.length > 0) clean[tagKey(path)] = kept;
      }

      const tagFilter = get().tagFilter.filter((tag) => valid.has(tag));
      set({
        tagDefinitions,
        tagAssignments: clean,
        tagFilter,
        selected: [],
        anchor: null,
      });
      if (tagFilter.length > 0) void get().loadTagResults();
      else set({ tagResults: null, tagLoading: false });
    },

    setEntryTags(paths, tags) {
      if (paths.length === 0) return;
      const canonical = sortTagIds(tags, get().tagDefinitions);
      let assignments = get().tagAssignments;
      let changed = false;

      for (const path of paths) {
        const key = tagKey(path);
        const existing = assignments[key] ?? [];
        const same =
          existing.length === canonical.length &&
          existing.every((tag, index) => tag === canonical[index]);
        if (same) continue;
        if (!changed) {
          assignments = { ...assignments };
          changed = true;
        }
        if (canonical.length === 0) delete assignments[key];
        else assignments[key] = canonical;
      }
      if (!changed) return;

      const filter = get().tagFilter;
      const selected =
        filter.length > 0
          ? get().selected.filter((path) =>
              matchesTagFilter(assignments, path, filter),
            )
          : get().selected;
      set({
        tagAssignments: assignments,
        selected,
        anchor: selected[0] ?? null,
      });
      // The sidebar filter lists tagged items across every folder, so removing a
      // tag can drop rows from the current global result set.
      if (get().tagFilter.length > 0) void get().loadTagResults();
    },

    async loadTagResults() {
      const seq = (runtime.tagSeq += 1);
      const filter = get().tagFilter;
      if (filter.length === 0) {
        set({ tagResults: null, tagLoading: false });
        return;
      }
      const assignments = get().tagAssignments;
      const paths = Object.entries(assignments)
        .filter(([, tags]) => filter.every((tag) => tags.includes(tag)))
        .map(([key]) => key.replace(/\//g, "\\"));
      if (paths.length === 0) {
        set({ tagResults: [], tagLoading: false, selected: [], anchor: null });
        return;
      }

      set({ tagLoading: true });
      const platform = get().system?.platform ?? "win32";
      const parents = [
        ...new Set(
          paths
            .map((path) => parentPath(path, platform))
            .filter((path): path is string => Boolean(path)),
        ),
      ];
      const byKey = new Map<string, EntryDto>();
      // One listing per parent restores the real on-disk casing, size and dates;
      // the tag index itself only keeps a lower-case lookup key.
      for (let index = 0; index < parents.length; index += 8) {
        const batch = parents.slice(index, index + 8);
        const lists = await Promise.all(
          batch.map((parent) =>
            api.list(parent, true).catch(() => null),
          ),
        );
        if (seq !== runtime.tagSeq) return;
        for (const list of lists) {
          if (!list) continue;
          for (const item of list.entries) {
            byKey.set(tagKey(item.path), item);
          }
        }
      }

      const results = paths
        .map((path) => byKey.get(tagKey(path)))
        .filter((entry): entry is EntryDto => Boolean(entry));
      if (seq !== runtime.tagSeq) return;
      const selected = get().selected.filter((path) =>
        results.some((entry) => entry.path === path),
      );
      set({
        tagResults: results,
        tagLoading: false,
        selected,
        anchor: selected[0] ?? null,
      });
    },

    toggleTagFilter(tag) {
      const filter = get().tagFilter;
      const next = filter.includes(tag)
        ? filter.filter((item) => item !== tag)
        : [...filter, tag];

      // A tag is a library-wide query, not a per-folder column filter. Leave any
      // tool/search view and return to the listing so the results are visible.
      runtime.closeSearchStream();
      runtime.searchSeq += 1;
      if (get().layout !== "1") get().setLayout("1");
      set({
        route: "files",
        tagFilter: next,
        tagResults: null,
        tagLoading: next.length > 0,
        query: "",
        searchText: "",
        searchFilters: EMPTY_SEARCH_FILTERS,
        results: null,
        searching: false,
        contextMenu: null,
        dialog: null,
        selected: [],
        anchor: null,
      });
      void get().loadTagResults();
    },

    clearTagFilter() {
      runtime.tagSeq += 1;
      set({
        tagFilter: [],
        tagResults: null,
        tagLoading: false,
        selected: [],
        anchor: null,
      });
    },

    clearAllTags() {
      runtime.tagSeq += 1;
      set({
        tagAssignments: {},
        tagFilter: [],
        tagResults: null,
        tagLoading: false,
        selected: [],
        anchor: null,
      });
    },

    replaceTagAssignments(assignments) {
      get().replaceTagData(undefined, assignments);
    },
  };
}

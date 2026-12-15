import type { EntryDto } from "@oriel/shared";
import { samePath, sortEntriesCached } from "../../lib/format";
import { matchesTagFilter } from "../../lib/tags";
import type { MoveDirection, ExplorerState, SliceContext } from "../types";

export interface SelectionSlice {
  selected: string[];
  anchor: string | null;
  /** Type-ahead: select the next entry whose name starts with `prefix`. */
  selectByPrefix: (prefix: string) => void;
  /** Grid columns, published by FileGrid so arrow keys can move by row. */
  gridColumns: number;
  setGridColumns: (columns: number) => void;
  /** Moves the keyboard cursor; `extend` keeps the anchor for Shift+Arrow. */
  moveCursor: (direction: MoveDirection, extend?: boolean) => void;
  selectOnly: (path: string) => void;
  /** Selects a path handed over by the shell, tolerating casing differences. */
  selectPath: (target: string) => void;
  /** Replace the selection with an explicit list (marquee drag). */
  selectPaths: (paths: string[]) => void;
  toggleSelect: (path: string) => void;
  selectRange: (path: string) => void;
  selectAll: () => void;
  clearSelection: () => void;
  moveSelection: (delta: number) => void;
}

function ordered(state: ExplorerState): EntryDto[] {
  const tagMode = !state.query.trim() && state.tagFilter.length > 0;
  const source = state.query.trim() && state.results !== null
    ? state.results
    : tagMode
      ? state.tagResults ?? []
      : state.entries;
  const filtered =
    !tagMode && state.tagFilter.length > 0
      ? source.filter((entry) =>
          matchesTagFilter(
            state.tagAssignments,
            entry.path,
            state.tagFilter,
          ),
        )
      : source;
  return sortEntriesCached(
    filtered,
    state.sortKey,
    state.sortDir,
    state.foldersFirst,
  );
}

export function createSelectionSlice({ set, get }: SliceContext): SelectionSlice {
  return {
    selected: [],

    anchor: null,

    gridColumns: 1,

    selectOnly(path) {
      set({ selected: [path], anchor: path });
    },

    selectByPrefix(prefix) {
      if (!prefix) return;
      const state = get();
      const list = ordered(state);
      if (list.length === 0) return;

      const needle = prefix.toLowerCase();
      const matches = (entry: EntryDto) => entry.name.toLowerCase().startsWith(needle);

      // Repeating the same letter walks to the next name, like Finder.
      let start = 0;
      if (prefix.length === 1) {
        const active = state.selected[state.selected.length - 1];
        const index = active ? list.findIndex((entry) => entry.path === active) : -1;
        if (index >= 0 && matches(list[index])) start = index + 1;
      }

      for (let step = 0; step < list.length; step += 1) {
        const entry = list[(start + step) % list.length];
        if (matches(entry)) {
          set({ selected: [entry.path], anchor: entry.path });
          return;
        }
      }
    },

    selectPath(target) {
      const { entries, results, system } = get();
      const platform = system?.platform ?? "win32";
      const match =
        entries.find((entry) => samePath(entry.path, target, platform)) ??
        results?.find((entry) => samePath(entry.path, target, platform)) ??
        get().tagResults?.find((entry) =>
          samePath(entry.path, target, platform),
        );
      get().selectOnly(match?.path ?? target);
    },

    selectPaths(paths) {
      set({ selected: paths, anchor: paths[0] ?? null });
    },

    toggleSelect(path) {
      set((state) => {
        const exists = state.selected.includes(path);
        return {
          selected: exists
            ? state.selected.filter((item) => item !== path)
            : [...state.selected, path],
          anchor: exists ? state.selected[0] ?? null : path,
        };
      });
    },

    selectRange(path) {
      const state = get();
      const list = ordered(state);
      const anchorIndex = list.findIndex(
        (entry) => entry.path === (state.anchor ?? state.selected[0]),
      );
      const targetIndex = list.findIndex((entry) => entry.path === path);

      if (anchorIndex < 0 || targetIndex < 0) {
        set({ selected: [path], anchor: path });
        return;
      }

      const [from, to] =
        anchorIndex < targetIndex
          ? [anchorIndex, targetIndex]
          : [targetIndex, anchorIndex];

      set({ selected: list.slice(from, to + 1).map((entry) => entry.path) });
    },

    selectAll() {
      const list = ordered(get());
      set({
        selected: list.map((entry) => entry.path),
        anchor: list[0]?.path ?? null,
      });
    },

    clearSelection() {
      set({ selected: [], anchor: null, quickLookOpen: false });
    },

    moveSelection(delta) {
      const state = get();
      const list = ordered(state);
      if (list.length === 0) return;

      const current = state.selected[state.selected.length - 1];
      const index = current
        ? list.findIndex((entry) => entry.path === current)
        : -1;
      const nextIndex = Math.max(0, Math.min(list.length - 1, index + delta));
      const next = list[nextIndex];
      if (next) set({ selected: [next.path], anchor: next.path });
    },

    setGridColumns(columns) {
      if (get().gridColumns !== columns) set({ gridColumns: columns });
    },

    moveCursor(direction, extend = false) {
      const state = get();
      const list = ordered(state);
      if (list.length === 0) return;

      // In a grid, up/down jump a whole row; left/right still move one item.
      const columns = state.view === "grid" ? Math.max(1, state.gridColumns) : 1;
      const page = state.view === "grid" ? Math.max(1, columns * 4) : 14;
      const indexes = state.selected
        .map((path) => list.findIndex((entry) => entry.path === path))
        .filter((index) => index >= 0);

      if (indexes.length === 0) {
        const first = list[0];
        if (first) set({ selected: [first.path], anchor: first.path });
        return;
      }

      let index: number;
      switch (direction) {
        case "home":
          index = 0;
          break;
        case "end":
          index = list.length - 1;
          break;
        case "pageup":
          index = Math.min(...indexes) - page;
          break;
        case "pagedown":
          index = Math.max(...indexes) + page;
          break;
        default: {
          const step =
            direction === "up"
              ? -columns
              : direction === "down"
                ? columns
                : direction === "left"
                  ? -1
                  : 1;
          // Shift+Arrow keeps the anchor; the moving end is the min/max index.
          const base = step < 0 ? Math.min(...indexes) : Math.max(...indexes);
          index = base + step;
        }
      }

      const target = list[Math.max(0, Math.min(list.length - 1, index))];
      if (!target) return;
      if (extend) state.selectRange(target.path);
      else set({ selected: [target.path], anchor: target.path });
    },
  };
}

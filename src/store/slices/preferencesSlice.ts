import type { SortDirection, SortKey, ViewMode } from "@oriel/shared";
import { basename, samePath } from "../../lib/format";
import type { GroupKey } from "../../lib/grouping";
import {
  DENSITY_ROW_HEIGHT,
  DEFAULT_APPEARANCE,
  GRID_METRICS,
  nearestDensity,
  nearestGridPreset,
  readAppearance,
  writeAppearance,
} from "../../lib/appearance";
import { isArchivePath } from "../../lib/archivePath";
import { rememberFolderView, resetFolderViews, scheduleFolderViewsFlush } from "../../lib/folderViews";
import { readShortcutOverrides, writeShortcutOverrides } from "../../lib/shortcuts";
import type { ShortcutOverrides } from "../../lib/shortcuts";
import type { AppearancePrefs, GridSize, ListDensity } from "../../lib/appearance";
import type {
  PaneLayout,
  StartLocation,
  ExternalOpenMode,
  ListColumnKey,
  SidebarFavorite,
  SidebarSectionKey,
  SidebarSections,
  SliceContext,
} from "../types";
import {
  TABS_KEY,
  PREF,
  readString,
  readBoolean,
  readLayout,
  LIST_COLUMNS,
  readListColumns,
  DEFAULT_SIDEBAR_SECTIONS,
  RECOMMENDED_HIDDEN_SPECIALS,
  readSidebarSections,
  writeSidebarSections,
  readHiddenSpecialFolders,
  writeHiddenSpecialFolders,
  writePreference,
  readFavoriteFolders,
} from "../persistence";

export interface PreferencesSlice {
  /** 1 = normal view, 2 = side-by-side, 4 = quadrants. */
  layout: PaneLayout;
  /** Folder shown by the pane that currently has keyboard focus. */
  paneActivePath: string;
  view: ViewMode;
  sortKey: SortKey;
  sortDir: SortDirection;
  groupKey: GroupKey;
  /** Presentation-only preferences (accent, scale, motion, grid metrics). */
  appearance: AppearancePrefs;
  /** Bumped when the user resets the pane widths, so panes can reset local state. */
  layoutEpoch: number;
  /** Scroll offset to restore after a navigation (consumed by the view). */
  pendingScrollTop: number | null;
  resetLayout: () => void;
  rememberScrollTop: (top: number) => void;
  /** Per-folder view/sort/group/scroll memory. */
  forgetFolderViews: () => void;
  showHidden: boolean;
  startLocation: StartLocation;
  /** 从外部打开文件夹时：新建标签页或新建窗口。 */
  externalOpenMode: ExternalOpenMode;
  setExternalOpenMode: (value: ExternalOpenMode) => void;
  /** Show the 收藏 group in the sidebar. */
  sidebarFavorites: boolean;
  setSidebarFavorites: (value: boolean) => void;
  /** User-pinned folders shown in the sidebar's 我的收藏 group. */
  favoriteFolders: SidebarFavorite[];
  addFavorite: (path: string, name?: string) => void;
  removeFavorite: (id: string) => void;
  moveFavorite: (id: string, toIndex: number) => void;
  /** Visibility of the system groups (常用位置 / 位置 / 工具). */
  sidebarSections: SidebarSections;
  setSidebarSection: (key: SidebarSectionKey, visible: boolean) => void;
  /** System special folders hidden from the sidebar, by backend id. */
  hiddenSpecialFolders: string[];
  setSpecialFolderVisible: (id: string, visible: boolean) => void;
  /** Restore the curated first-run selection (not all special folders). */
  resetSpecialFolders: () => void;
  /** Keep folders above files regardless of the sort column. */
  foldersFirst: boolean;
  setFoldersFirst: (value: boolean) => void;
  /** A single click opens an entry instead of only selecting it. */
  singleClickOpen: boolean;
  setSingleClickOpen: (value: boolean) => void;
  /** Ask before sending items to the recycle bin. */
  confirmDelete: boolean;
  setConfirmDelete: (value: boolean) => void;
  /** Show selection actions inline in the status bar. */
  selectionBar: boolean;
  setSelectionBar: (value: boolean) => void;
  /** Windows-style checkboxes on every entry for touch/mouse multi-select. */
  itemCheckboxes: boolean;
  setItemCheckboxes: (value: boolean) => void;
  /** Real thumbnails in the grid; off falls back to file-type icons. */
  showThumbnails: boolean;
  setShowThumbnails: (value: boolean) => void;
  textThumbnails: boolean;
  wordThumbnails: boolean;
  setDocumentThumbnails: (key: "textThumbnails" | "wordThumbnails", value: boolean) => void;
  /** Which optional list columns are visible. */
  listColumns: ListColumnKey[];
  setListColumns: (value: ListColumnKey[]) => void;
  /** Finder-style info panel on the right edge. */
  previewOpen: boolean;
  togglePreview: () => void;
  setPreviewOpen: (open: boolean) => void;
  /** Quick Look overlay opened with Space. Not persisted: it is a transient
   * overlay rather than a layout preference. */
  quickLookOpen: boolean;
  setQuickLookOpen: (open: boolean) => void;
  setLayout: (layout: PaneLayout) => void;
  /** Leave split view and continue in the full view at `target`. */
  exitPanes: (target: string) => void;
  setView: (view: ViewMode) => void;
  setSort: (key: SortKey) => void;
  setGroup: (key: GroupKey) => void;
  setAppearance: <K extends keyof AppearancePrefs>(
    key: K,
    value: AppearancePrefs[K],
  ) => void;
  resetAppearance: () => void;
  /** Rebinding overrides, id -> combo; defaults live in lib/shortcuts.ts. */
  shortcutOverrides: ShortcutOverrides;
  setShortcut: (id: string, combo: string) => void;
  resetShortcut: (id: string) => void;
  resetAllShortcuts: () => void;
  toggleHidden: () => void;
  setShowHidden: (value: boolean) => void;
  setStartLocation: (value: StartLocation) => void;
  resetPreferences: () => void;
}

export function createPreferencesSlice({ set, get }: SliceContext): PreferencesSlice {
  let favoriteSeq = 0;

  function newFavoriteId(): string {
    favoriteSeq += 1;
    return `fav-${Date.now().toString(36)}-${favoriteSeq}`;
  }


  return {
    layout: readLayout(),

    paneActivePath: "",

    view: readString(PREF.view, "grid", ["grid", "list", "column", "gallery"]),

    sortKey: readString(PREF.sortKey, "name", ["name", "date", "size", "kind"]),

    sortDir: readString(PREF.sortDir, "asc", ["asc", "desc"]),

    groupKey: readString(PREF.group, "none", ["none", "name", "kind", "date", "size"]),

    appearance: readAppearance(),

    shortcutOverrides: readShortcutOverrides(),

    layoutEpoch: 0,

    pendingScrollTop: null,

    showHidden: readBoolean(PREF.showHidden, false),

    startLocation: readString(PREF.startLocation, "last", ["last", "home", "start"]),

    externalOpenMode: readString(PREF.externalOpenMode, "tab", ["tab", "window"]),

    sidebarFavorites: readBoolean(PREF.sidebarFavorites, true),

    favoriteFolders: readFavoriteFolders(newFavoriteId),

    sidebarSections: readSidebarSections(),

    hiddenSpecialFolders: readHiddenSpecialFolders(),

    foldersFirst: readBoolean(PREF.foldersFirst, true),

    singleClickOpen: readBoolean(PREF.singleClickOpen, false),

    confirmDelete: readBoolean(PREF.confirmDelete, true),

    selectionBar: readBoolean(PREF.selectionBar, true),

    itemCheckboxes: readBoolean(PREF.itemCheckboxes, false),

    showThumbnails: readBoolean(PREF.showThumbnails, true),
    textThumbnails: readBoolean(PREF.textThumbnails, false),
    wordThumbnails: readBoolean(PREF.wordThumbnails, true),

    listColumns: readListColumns(),

    previewOpen: readBoolean(PREF.preview, true),

    quickLookOpen: false,

    setLayout(layout) {
      set({
        layout,
        paneActivePath:
          layout === "1" ? get().paneActivePath : get().paneActivePath || get().path,
      });
      writePreference(PREF.layout, layout);
    },

    exitPanes(target) {
      set({ layout: "1", paneActivePath: target });
      writePreference(PREF.layout, "1");
      if (target) void get().navigate(target, { history: "replace" });
    },

    setGroup(key) {
      const { path, view } = get();
      if (path) rememberFolderView(path, { groupKey: key });
      scheduleFolderViewsFlush();
      // Group headers need full-width rows, which the grid and list views render
      // but the column and gallery views do not. Switch to the grid so the
      // request is honoured instead of silently dropped.
      const switchView = key !== "none" && view !== "list" && view !== "grid";
      set({ groupKey: key, ...(switchView ? { view: "grid" as ViewMode } : {}) });
      writePreference(PREF.group, key);
      if (switchView) {
        writePreference(PREF.view, "grid");
        get().notify("已切换到图标视图以显示分组");
      }
    },

    resetLayout() {
      try {
        localStorage.removeItem("oriel:pref-sidebar-width");
        localStorage.removeItem("oriel:pref-preview-width");
        localStorage.removeItem("oriel:pref-preview");
      } catch {
        // Ignore storage failures.
      }
      set((state) => ({ layoutEpoch: state.layoutEpoch + 1, previewOpen: true }));
      writePreference(PREF.preview, true);
      get().notify("已重置布局");
    },

    rememberScrollTop(top) {
      const { path, query } = get();
      if (!path || query.trim()) return;
      rememberFolderView(path, { scrollTop: top });
      scheduleFolderViewsFlush();
    },

    forgetFolderViews() {
      resetFolderViews();
      get().notify("已清除每个文件夹的视图记忆");
    },

    setAppearance(key, value) {
      const next = { ...get().appearance, [key]: value };
      // Keep the segmented presets and the continuous metric in sync, whichever
      // one the user just moved.
      if (key === "gridSize") {
        next.gridIconSize = GRID_METRICS[value as GridSize].iconSize;
      } else if (key === "gridIconSize") {
        next.gridSize = nearestGridPreset(value as number);
      } else if (key === "density") {
        next.listRowHeight = DENSITY_ROW_HEIGHT[value as ListDensity];
      } else if (key === "listRowHeight") {
        next.density = nearestDensity(value as number);
      }
      set({ appearance: next });
      writeAppearance(next);
    },

    resetAppearance() {
      set({ appearance: { ...DEFAULT_APPEARANCE } });
      writeAppearance({ ...DEFAULT_APPEARANCE });
    },

    setShortcut(id, combo) {
      const next = { ...get().shortcutOverrides, [id]: combo };
      set({ shortcutOverrides: next });
      writeShortcutOverrides(next);
    },

    resetShortcut(id) {
      const next = { ...get().shortcutOverrides };
      delete next[id];
      set({ shortcutOverrides: next });
      writeShortcutOverrides(next);
    },

    resetAllShortcuts() {
      set({ shortcutOverrides: {} });
      writeShortcutOverrides({});
    },

    setView(view) {
      const { path, groupKey } = get();
      // The grid and list views render group headers; the column and gallery
      // views do not, so a group carried into them would promise a grouping
      // that is never drawn.
      const clearGroup =
        (view === "column" || view === "gallery") && groupKey !== "none";
      if (path) {
        rememberFolderView(path, {
          view,
          ...(clearGroup ? { groupKey: "none" as GroupKey } : {}),
        });
      }
      scheduleFolderViewsFlush();
      set({ view, ...(clearGroup ? { groupKey: "none" as GroupKey } : {}) });
      writePreference(PREF.view, view);
      if (clearGroup) writePreference(PREF.group, "none");
    },

    setSort(key) {
      const { path } = get();
      if (path) {
        const dir =
          get().sortKey === key
            ? get().sortDir === "asc"
              ? "desc"
              : "asc"
            : key === "name" || key === "kind"
              ? "asc"
              : "desc";
        rememberFolderView(path, { sortKey: key, sortDir: dir });
        scheduleFolderViewsFlush();
      }
      set((state) => {
        const sortDir =
          state.sortKey === key
            ? state.sortDir === "asc"
              ? "desc"
              : "asc"
            : key === "name" || key === "kind"
              ? "asc"
              : "desc";
        const sortKey = key;
        writePreference(PREF.sortKey, sortKey);
        writePreference(PREF.sortDir, sortDir);
        return { sortKey, sortDir };
      });
    },

    toggleHidden() {
      get().setShowHidden(!get().showHidden);
    },

    setShowHidden(value) {
      set({ showHidden: value });
      writePreference(PREF.showHidden, value);
      if (get().route === "files") get().reload();
    },

    togglePreview() {
      get().setPreviewOpen(!get().previewOpen);
    },

    setPreviewOpen(open) {
      set({ previewOpen: open });
      writePreference(PREF.preview, open);
    },

    setQuickLookOpen(open) {
      if (get().quickLookOpen === open) return;
      set({ quickLookOpen: open });
    },

    setStartLocation(value) {
      set({ startLocation: value });
      writePreference(PREF.startLocation, value);
    },

    setExternalOpenMode(value) {
      set({ externalOpenMode: value });
      writePreference(PREF.externalOpenMode, value);
    },

    setSidebarFavorites(value) {
      set({ sidebarFavorites: value });
      writePreference(PREF.sidebarFavorites, value);
    },

    addFavorite(path, name) {
      const clean = path?.trim();
      if (!clean) return;
      if (isArchivePath(clean)) {
        get().notify("归档内的位置不能收藏");
        return;
      }
      const platform = get().system?.platform ?? "win32";
      if (
        get().favoriteFolders.some((item) =>
          samePath(item.path, clean, platform),
        )
      ) {
        get().notify("这个位置已在收藏中");
        return;
      }
      const special = get().specials.find((item) =>
        samePath(item.path, clean, platform),
      );
      const drive = get().drives.find((item) =>
        samePath(item.path, clean, platform),
      );
      const label =
        name?.trim() ||
        special?.name ||
        drive?.label ||
        drive?.name ||
        basename(clean) ||
        clean;
      const favorite: SidebarFavorite = {
        id: newFavoriteId(),
        path: clean,
        name: label,
      };
      const favoriteFolders = [...get().favoriteFolders, favorite];
      // Adding a favourite should make it visible even if the section was hidden.
      const sidebarSections = { ...get().sidebarSections, pinned: true };
      set({ favoriteFolders, sidebarSections });
      writeSidebarSections(sidebarSections);
      get().notify(`已添加到收藏：${label}`);
    },

    removeFavorite(id) {
      const target = get().favoriteFolders.find((item) => item.id === id);
      const favoriteFolders = get().favoriteFolders.filter(
        (item) => item.id !== id,
      );
      if (favoriteFolders.length === get().favoriteFolders.length) return;
      set({ favoriteFolders });
      if (target) get().notify(`已从收藏移除：${target.name}`);
    },

    moveFavorite(id, toIndex) {
      const state = get();
      const from = state.favoriteFolders.findIndex((item) => item.id === id);
      if (from < 0) return;
      const next = [...state.favoriteFolders];
      const [favorite] = next.splice(from, 1);
      if (!favorite) return;
      const target = Math.max(0, Math.min(next.length, toIndex));
      next.splice(target, 0, favorite);
      set({ favoriteFolders: next });
    },

    setSidebarSection(key, visible) {
      const sidebarSections = { ...get().sidebarSections, [key]: visible };
      set({ sidebarSections });
      writeSidebarSections(sidebarSections);
    },

    setSpecialFolderVisible(id, visible) {
      const current = get().hiddenSpecialFolders;
      const next = visible
        ? current.filter((item) => item !== id)
        : current.includes(id)
          ? current
          : [...current, id];
      set({ hiddenSpecialFolders: next });
      writeHiddenSpecialFolders(next);
    },

    resetSpecialFolders() {
      const hidden = [...RECOMMENDED_HIDDEN_SPECIALS];
      set({ hiddenSpecialFolders: hidden });
      writeHiddenSpecialFolders(hidden);
      get().notify("已恢复推荐的常用位置");
    },

    setFoldersFirst(value) {
      set({ foldersFirst: value });
      writePreference(PREF.foldersFirst, value);
    },

    setSingleClickOpen(value) {
      set({ singleClickOpen: value });
      writePreference(PREF.singleClickOpen, value);
    },

    setSelectionBar(value) {
      set({ selectionBar: value });
      writePreference(PREF.selectionBar, value);
    },

    setItemCheckboxes(value) {
      set({ itemCheckboxes: value });
      writePreference(PREF.itemCheckboxes, value);
    },

    setConfirmDelete(value) {
      set({ confirmDelete: value });
      writePreference(PREF.confirmDelete, value);
    },

    setShowThumbnails(value) {
      set({ showThumbnails: value });
      writePreference(PREF.showThumbnails, value);
    },

    setDocumentThumbnails(key, value) {
      set({ [key]: value });
      writePreference(PREF[key], value);
    },

    setListColumns(value) {
      const next = LIST_COLUMNS.filter((key) => value.includes(key));
      set({ listColumns: next });
      writePreference(PREF.listColumns, JSON.stringify(next));
    },

    resetPreferences() {
      set({
        view: "grid",
        sortKey: "name",
        sortDir: "asc",
        showHidden: false,
        startLocation: "last",
        restoreTabs: true,
        groupKey: "none",
        sidebarFavorites: true,
        sidebarSections: { ...DEFAULT_SIDEBAR_SECTIONS },
        hiddenSpecialFolders: [...RECOMMENDED_HIDDEN_SPECIALS],
        tagFilter: [],
        foldersFirst: true,
        singleClickOpen: false,
        confirmDelete: true,
        selectionBar: true,
        itemCheckboxes: false,
        showThumbnails: true,
        textThumbnails: false,
        wordThumbnails: true,
        listColumns: [...LIST_COLUMNS],
      });
      writePreference(PREF.view, "grid");
      writePreference(PREF.group, "none");
      writePreference(PREF.sortKey, "name");
      writePreference(PREF.sortDir, "asc");
      writePreference(PREF.showHidden, false);
      writePreference(PREF.startLocation, "last");
      writePreference(PREF.restoreTabs, true);
      try {
        localStorage.removeItem(TABS_KEY);
      } catch {
        // Ignore storage failures.
      }
      writePreference(PREF.sidebarFavorites, true);
      writeSidebarSections({ ...DEFAULT_SIDEBAR_SECTIONS });
      writeHiddenSpecialFolders([...RECOMMENDED_HIDDEN_SPECIALS]);
      writePreference(PREF.foldersFirst, true);
      writePreference(PREF.singleClickOpen, false);
      writePreference(PREF.confirmDelete, true);
      writePreference(PREF.selectionBar, true);
      writePreference(PREF.itemCheckboxes, false);
      writePreference(PREF.showThumbnails, true);
      writePreference(PREF.textThumbnails, false);
      writePreference(PREF.wordThumbnails, true);
      writePreference(PREF.listColumns, JSON.stringify(LIST_COLUMNS));
      get().resetAppearance();
      get().resetAllShortcuts();
      if (get().route === "files") get().reload();
      get().notify("已恢复默认设置");
    },
  };
}

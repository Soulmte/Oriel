import { create } from "zustand";

import type {
  ConflictDto,
  ConflictPolicy,
  DirectorySizeDto,
  DriveDto,
  EntryDto,
  RecycleItemDto,
  SearchDoneEvent,
  SearchMatchEvent,
  SortDirection,
  SortKey,
  SpecialFolderDto,
  SystemInfoDto,
  TaskProgressDto,
  TransferKind,
  ViewMode,
  PortableDeviceDto,
} from "@oriel/shared";
import { api, ApiRequestError, errorMessage, waitForService } from "../lib/api";
import {
  invokeShellVerb,
  isNativeShellAvailable,
  listShellVerbs,
  shellDelete,
} from "../lib/shell";
import type { ShellVerb } from "../lib/shell";
import {
  readContextMenuPrefs,
  writeContextMenuPrefs,
} from "../lib/contextMenuPrefs";
import type { ContextMenuPrefs } from "../lib/contextMenuPrefs";
import { readCachedIcons, pruneCachedIcons, writeCachedIcons } from "../lib/iconCache";
import {
  imageMimeForPath,
  isImageBedConfigured,
  isImagePath,
  readImageBedConfig,
  readImageBedHistory,
  writeImageBedHistory,
} from "../lib/imageBed";
import type { ImageBedRecord } from "../lib/imageBed";
import type { CachedShellIcon } from "../lib/iconCache";
import { powershellShell } from "../lib/terminal";
import type { TerminalShell } from "../lib/terminal";
import { restartService, takeStartupPaths } from "../lib/system";
import {
  isSecondaryWindow,
  secondaryStartPath,
  secondaryStartSelect,
} from "../lib/window";
import { paneBridge } from "../lib/paneBridge";
import {
  basename,
  parentPath,
  samePath,
  sortEntriesCached,
  startsWithPath,
} from "../lib/format";
import type { GroupKey } from "../lib/grouping";
import {
  DENSITY_ROW_HEIGHT,
  DEFAULT_APPEARANCE,
  GRID_METRICS,
  nearestDensity,
  nearestGridPreset,
  readAppearance,
  writeAppearance,
} from "../lib/appearance";
import {
  buildArchivePath,
  isArchivePath,
  isBrowsableArchive,
  parseArchivePath,
} from "../lib/archivePath";
import {
  folderViewFor,
  rememberFolderView,
  resetFolderViews,
  scheduleFolderViewsFlush,
} from "../lib/folderViews";
import {
  newSavedSearchId,
  readSavedSearches,
  writeSavedSearches,
} from "../lib/savedSearches";
import type { SavedSearch } from "../lib/savedSearches";
import { readShortcutOverrides, writeShortcutOverrides } from "../lib/shortcuts";
import type { ShortcutOverrides } from "../lib/shortcuts";
import { forgetFolderStates } from "../hooks/useFolderState";
import type { AppearancePrefs, GridSize, ListDensity } from "../lib/appearance";
import { clearFilters, SEARCH_RESULT_LIMIT } from "../lib/searchQuery";
import {
  composeSearchQuery,
  EMPTY_SEARCH_FILTERS,
} from "../lib/searchFilters";
import type { SearchFilters } from "../lib/searchFilters";
import {
  copyTagPairs,
  DEFAULT_TAG_DEFINITIONS,
  isTagId,
  matchesTagFilter,
  remapTagAssignments,
  remapTagPairs,
  removeTagPaths,
  sortTagIds,
  tagKey,
} from "../lib/tags";
import type {
  TagAssignments,
  TagDefinition,
  TagId,
} from "../lib/tags";

export type MoveDirection =
  | "up"
  | "down"
  | "left"
  | "right"
  | "home"
  | "end"
  | "pageup"
  | "pagedown";

export type DialogState =
  | { kind: "new-folder" }
  | {
      kind: "new-file";
      extension: string;
      label: string;
      content: string;
      /** Suggested file name in the dialog, e.g. 新建 Word 文档. */
      suggested?: string;
      /** Office documents are built server-side from an OOXML template. */
      template?: "docx" | "xlsx" | "pptx";
    }
  | { kind: "rename"; entry: EntryDto }
  | { kind: "save-search"; id?: string; suggested: string }
  | { kind: "batch-rename"; paths: string[] }
  | { kind: "error"; message: string }
  | { kind: "confirm-remove"; paths: string[]; permanent: boolean }
  | { kind: "confirm-purge"; ids: string[]; all: boolean }
  | { kind: "confirm-close-tab"; tabId: string; message: string }
  | { kind: "properties"; paths: string[] }
  | {
      kind: "compress";
      paths: string[];
      target: string;
      defaultName: string;
    }
  | {
      kind: "imagebed-progress";
      provider: "github" | "gitee";
      total: number;
      completed: number;
      failed: number;
      current: string;
    }
  | {
      kind: "imagebed-result";
      provider: "github" | "gitee";
      items: Array<{ name: string; url: string }>;
      errors: string[];
      copied: boolean;
    }
  | {
      kind: "archive-password";
      action: "add";
      archive: string;
      paths: string[];
    }
  | {
      kind: "archive-password";
      action: "delete";
      paths: string[];
    }
  | { kind: "locks"; path: string }
  | { kind: "permissions"; path: string }
  | {
      kind: "conflict";
      action: TransferKind;
      sources: string[];
      target: string;
      conflicts: ConflictDto[];
    }
  | null;

/** A reversible action kept on the undo stack. */
export interface UndoAction {
  label: string;
  run: () => Promise<void>;
}

/** One browser tab: its own history, presentation and selection. */
export interface TabState {
  id: string;
  path: string;
  history: string[];
  historyIndex: number;
  view: ViewMode;
  sortKey: SortKey;
  sortDir: SortDirection;
  groupKey: GroupKey;
  selected: string[];
}

/** A short-lived floating notice. */
export interface ToastMessage {
  id: number;
  message: string;
}

export type SearchScope = "folder" | "disk" | "all";
/** How the file area is split: 1 single, 2/3 columns, 4 quadrants. */
export type PaneLayout = "1" | "2" | "3" | "4";

export interface ContextMenuState {
  x: number;
  y: number;
  entry?: EntryDto;
}

export type Route =
  | "files"
  | "home"
  | "settings"
  | "recycle"
  | "processes"
  | "ports"
  | "cleanup"
  | "uninstaller"
  | "duplicates"
  | "imagebed";
export type StartLocation = "last" | "home" | "start";
/** How a folder opened by another app is brought into Oriel. */
export type ExternalOpenMode = "tab" | "window";
/** Optional list columns; the name column is always shown. */
export type ListColumnKey = "date" | "ago" | "size" | "kind";

/** A folder pinned by the user to the sidebar. */
export interface SidebarFavorite {
  id: string;
  path: string;
  /** Display name; the folder name is used when this is empty. */
  name: string;
}

export type SidebarSectionKey =
  | "pinned"
  | "favorites"
  | "locations"
  | "tags"
  | "tools";
export type SidebarSections = Record<SidebarSectionKey, boolean>;

interface ClipboardState {
  mode: "copy" | "cut";
  paths: string[];
}

interface ExplorerState {
  route: Route;
  ready: boolean;
  system: SystemInfoDto | null;
  drives: DriveDto[];
  /** Phones and cameras currently attached over MTP. */
  devices: PortableDeviceDto[];
  /** `force` bypasses the server cache; used by the hot-plug poll. */
  loadDrives: (force?: boolean) => Promise<void>;
  /** Ejects removable media; fails while another program holds the volume. */
  ejectDrive: (path: string) => Promise<void>;
  /** Drops a mapped network drive letter. */
  disconnectDrive: (local: string) => Promise<void>;
  /** Hands a portable device over to Explorer (MTP is shell-owned). */
  openDeviceLocation: () => Promise<void>;
  specials: SpecialFolderDto[];

  path: string;
  parent: string | null;
  entries: EntryDto[];
  loading: boolean;
  error: string | null;
  /**
   * Tri-state service reachability: `null` while the first probe is running,
   * `true` once the REST service answers, `false` when it cannot be reached.
   * A listing error no longer implies a dead service.
   */
  online: boolean | null;

  /** 1 = normal view, 2 = side-by-side, 4 = quadrants. */
  layout: PaneLayout;
  /** Folder shown by the pane that currently has keyboard focus. */
  paneActivePath: string;

  history: string[];
  historyIndex: number;

  /** Open file-browser tabs; the first one is created by the first navigation. */
  tabs: TabState[];
  activeTabId: string;
  openTab: (path?: string) => Promise<void>;
  /** Opens an external target, reusing a tab already showing that folder. */
  openExternal: (path: string, select?: string | null) => Promise<void>;
  closeTab: (id: string, force?: boolean) => void;
  /** Closes several tabs; the active one is closed last so the switch happens once. */
  closeTabs: (ids: string[]) => void;
  switchTab: (id: string) => Promise<void>;
  /** Reorders the tab strip without changing the active tab. */
  moveTab: (id: string, toIndex: number) => void;
  /** Restores the last session's tab paths (called once after init). */
  restoreTabSession: () => Promise<void>;
  /** Persist the open tab paths between launches. */
  restoreTabs: boolean;
  setRestoreTabs: (value: boolean) => void;
  /** True once init has had a chance to restore the previous session. */
  tabsReady: boolean;

  selected: string[];
  anchor: string | null;
  /** Path whose name is being edited inline, or null. */
  renamingPath: string | null;
  beginRename: (path: string) => void;
  cancelRename: () => void;
  /** Commits an inline rename; resolves false when the name is unchanged. */
  renameTo: (path: string, name: string) => Promise<boolean>;
  /** Type-ahead: select the next entry whose name starts with `prefix`. */
  selectByPrefix: (prefix: string) => void;

  view: ViewMode;
  /** Grid columns, published by FileGrid so arrow keys can move by row. */
  gridColumns: number;
  setGridColumns: (columns: number) => void;
  /** Moves the keyboard cursor; `extend` keeps the anchor for Shift+Arrow. */
  moveCursor: (direction: MoveDirection, extend?: boolean) => void;
  /** Ctrl+D: copies the selection next to itself with fresh names. */
  duplicateSelection: () => Promise<void>;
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
  /** Extract an archive entry / archive into a real folder next to it. */
  extractArchive: (target: string, mode: "here" | "folder") => Promise<void>;
  /** Opens the archive-format dialog for the current selection. */
  compressSelection: () => Promise<void>;
  createArchive: (
    paths: string[],
    target: string,
    name: string,
    options: {
      format: "zip" | "7z" | "tar" | "rar";
      password: string;
      encryptNames: boolean;
    },
  ) => Promise<boolean>;
  /** Remove entries addressed by virtual archive:// paths. */
  deleteArchiveEntries: (paths: string[]) => Promise<void>;
  /** Add real filesystem paths to the archive currently being browsed. */
  addToArchive: (target: string, sources: string[]) => Promise<void>;
  /** Retries the pending encrypted-archive add/delete with a password. */
  submitArchivePassword: (password: string) => Promise<string | null>;
  /** Uploads image files to the configured GitHub/Gitee image host. */
  publishToImageBed: (paths: string[]) => Promise<void>;
  /** Download a release asset and track it in the operations center. */
  downloadUpdate: (
    urls: string[],
    name: string,
    size?: number,
    quiet?: boolean,
  ) => Promise<string | null>;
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

  /** Background copy/move tasks keyed by id. */
  tasks: Record<string, TaskProgressDto>;
  activeTaskId: string | null;
  /** Byte-per-second per task, derived from successive progress events. */
  taskSpeeds: Record<string, number>;
  operationsOpen: boolean;
  toggleOperations: () => void;
  pauseTask: (id: string) => Promise<void>;
  resumeTask: (id: string) => Promise<void>;
  retryTask: (id: string) => Promise<void>;
  cancelTask: (id: string) => Promise<void>;
  clearFinishedTasks: () => void;
  undoStack: UndoAction[];
  undo: () => Promise<void>;
  pushUndo: (action: UndoAction) => void;
  startTransfer: (
    kind: TransferKind,
    paths: string[],
    target: string,
  ) => Promise<void>;
  submitTransfer: (
    kind: TransferKind,
    paths: string[],
    target: string,
    policy: ConflictPolicy,
  ) => Promise<void>;
  applyTask: (task: TaskProgressDto) => void;
  refreshFromWatcher: () => Promise<void>;

  recycle: {
    items: RecycleItemDto[];
    total: number;
    loading: boolean;
    skippedDrives: string[];
  };
  /** Folders opened recently, newest first; shown on the start page. */
  recentFolders: string[];
  /** Files opened through Oriel recently, newest first; shown on the start page. */
  recentFiles: EntryDto[];
  openHome: () => void;
  openRecycle: () => Promise<void>;
  closeRecycle: () => void;
  loadRecycle: () => Promise<void>;
  restoreRecycle: (ids: string[]) => Promise<void>;
  purgeRecycle: (ids: string[]) => Promise<void>;
  emptyRecycle: () => Promise<void>;

  query: string;
  /** Free text shown in the search field; filters are kept separately. */
  searchText: string;
  /** Filters chosen from the toolbar, composed into `query` for the API. */
  searchFilters: SearchFilters;
  setSearchFilters: (filters: SearchFilters) => void;
  clearSearchFilters: () => void;
  /** Clears the free text, filters and any streamed results. */
  clearSearch: () => void;
  /** How wide search reaches: the open folder, its disk, or every drive. */
  searchScope: SearchScope;
  results: EntryDto[] | null;
  searching: boolean;
  searchTruncated: boolean;
  /** Entries visited by the current search; shown while it is still running. */
  searchScanned: number;
  /** The search stopped on its time budget instead of on its result limit. */
  searchTimedOut: boolean;
  /** The walker hit its safety cap before covering the whole scope. */
  searchScanCapped: boolean;
  /** The result list hit its size cap, or path matches overflowed. */
  searchLimitReached: boolean;

  /** Locally stored searches ("smart folders") replayed from the sidebar. */
  savedSearches: SavedSearch[];
  /** Saves the current search; an existing name is replaced. */
  saveSearch: (name: string) => boolean;
  renameSavedSearch: (id: string, name: string) => void;
  removeSavedSearch: (id: string) => void;
  /** Applies a saved search's scope, filters and text and starts it. */
  runSavedSearch: (id: string) => void;
  /** Starts a library-wide search from the start page. */
  openSearch: (text: string, filters: SearchFilters, scope?: SearchScope) => void;

  clipboard: ClipboardState | null;
  shellIcons: Record<string, string>;
  /** Cached recursive folder sizes, keyed by path. */
  folderSizes: Record<string, DirectorySizeDto>;
  /**
   * Drag bookkeeping. While a drag is in flight the browser cancels it the
   * moment the source element leaves the document, so the listing that owns
   * the source has to stay mounted even after hover-navigation moves on.
   */
  dragging: boolean;
  frozenEntries: EntryDto[] | null;
  frozenPath: string | null;
  /** Folder highlighted by an OS drag hovering over the window. */
  nativeDropPath: string | null;
  setNativeDropPath: (path: string | null) => void;
  beginDrag: () => void;
  endDrag: () => void;
  dialog: DialogState;
  toasts: ToastMessage[];
  contextMenu: ContextMenuState | null;
  /** Which entries the context menu shows. */
  contextMenuPrefs: ContextMenuPrefs;
  /** Shell verbs discovered for the entry under the cursor. */
  shellVerbs: ShellVerb[];
  setContextMenuPref: <K extends keyof ContextMenuPrefs>(
    key: K,
    value: ContextMenuPrefs[K],
  ) => void;
  toggleContextMenuItem: (id: string) => void;
  toggleShellVerb: (label: string) => void;
  resetContextMenuPrefs: () => void;
  loadShellVerbs: (path: string) => Promise<void>;
  runShellVerb: (path: string, id: number) => Promise<void>;

  init: () => Promise<void>;
  navigate: (
    target: string,
    options?: { history?: "push" | "replace" | "none"; index?: number },
  ) => Promise<void>;
  /** Sidebar and other chrome: goes to the active pane while split. */
  go: (target: string) => void;
  setLayout: (layout: PaneLayout) => void;
  /** Leave split view and continue in the full view at `target`. */
  exitPanes: (target: string) => void;
  goBack: () => void;
  goForward: () => void;
  goUp: () => void;
  reload: () => Promise<void>;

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
  openSettings: () => void;
  closeSettings: () => void;
  openProcesses: () => void;
  closeProcesses: () => void;
  openPorts: () => void;
  closePorts: () => void;
  openCleanup: () => void;
  closeCleanup: () => void;
  openUninstaller: () => void;
  closeUninstaller: () => void;
  openDuplicates: () => void;
  closeDuplicates: () => void;
  openImageBed: () => void;
  closeImageBed: () => void;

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

  openEntry: (entry: EntryDto) => Promise<void>;
  reveal: (target: string) => Promise<void>;
  createShortcut: (path: string) => Promise<void>;
  setReadonly: (paths: string[], readonly: boolean) => Promise<void>;
  openWith: (path: string, handler?: string) => Promise<void>;
  share: (path: string) => Promise<void>;
  sendTo: (target: string, paths: string[]) => Promise<void>;

  setQuery: (query: string) => void;
  /** Stops the running walk and keeps the matches found so far. */
  stopSearch: () => void;
  setSearchScope: (scope: SearchScope) => void;
  loadShellIcons: (entries: EntryDto[]) => Promise<void>;
  /** Queues folder sizes; calls inside one tick are batched into one request. */
  requestFolderSizes: (paths: string[]) => void;

  copySelection: (mode: "copy" | "cut") => void;
  paste: () => Promise<void>;
  /** Mirrors the Windows clipboard into the in-app clipboard state. */
  syncClipboard: () => Promise<void>;
  /** Moves (or copies, with Ctrl held) dropped paths into `target`. */
  dropPaths: (paths: string[], target: string, kind?: TransferKind) => Promise<void>;
  /** Applies a watcher patch for just the names that changed. */
  patchEntries: (names: string[]) => Promise<void>;

  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;

  createFolder: (name: string) => Promise<boolean>;
  createFile: (
    name: string,
    content?: string,
    template?: "docx" | "xlsx" | "pptx",
  ) => Promise<boolean>;
  openTerminal: (shell?: TerminalShell, targetPath?: string) => Promise<void>;
  renameEntry: (name: string) => Promise<boolean>;
  /** Applies an already-previewed batch rename (paths + final names). */
  batchRename: (items: Array<{ path: string; name: string }>) => Promise<boolean>;
  removePaths: (paths: string[], permanent?: boolean) => Promise<void>;
  /** Performs the delete after the confirmation dialog was accepted. */
  performRemove: (paths: string[], permanent: boolean) => Promise<void>;

  setContextMenu: (menu: ContextMenuState | null) => void;
  notify: (message: string) => void;
  dismissToast: (id: number) => void;
}

/**
 * Keeps `online` honest after boot and brings the service back if it died.
 * Two consecutive misses trigger one restart; the page then re-initialises
 * itself instead of staying on “服务未连接” until the next launch.
 */
function startHealthWatch(
  set: (partial: Partial<ExplorerState>) => void,
  get: () => ExplorerState,
) {
  if (healthTimer) return;
  let failures = 0;
  let restarting = false;

  healthTimer = setInterval(() => {
    void (async () => {
      try {
        await api.health();
        failures = 0;
        if (get().online !== true) set({ online: true });
        // The service answered but the first boot never finished (for example
        // the process came up after the 30 s window): finish initialisation.
        if (!get().path) {
          initStarted = false;
          void get().init();
        }
      } catch {
        failures += 1;
        if (get().online !== false) set({ online: false });

        if (failures >= 2 && !restarting) {
          restarting = true;
          try {
            await restartService();
            if (await waitForService(10_000)) {
              failures = 0;
              set({ online: true, error: null });
              if (!get().path) {
                initStarted = false;
                void get().init();
              }
            }
          } catch {
            // Browser build or a locked-down shell: keep reporting offline.
          } finally {
            restarting = false;
          }
        }
      }
    })();
  }, 6000);
}

const LAST_PATH_KEY = "oriel:last-path";
/** Tab paths only: history and selection are rebuilt when the session starts. */
export const TABS_KEY = "oriel:tabs";
const RECENT_KEY = "oriel:recent-folders";
const RECENT_FILES_KEY = "oriel:recent-files";
const FAVORITES_KEY = "oriel:sidebar-favorite-folders";
const TAGS_KEY = "oriel:tag-assignments";
const TAG_DEFS_KEY = "oriel:tag-definitions";

function readRecentFolders(): string[] {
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
function readRecentFiles(): EntryDto[] {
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

function readSearchScope(): SearchScope {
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

/** In-memory shell icon entries kept per session before evicting the oldest. */
const MAX_SHELL_ICONS = 800;

function capShellIcons(map: Record<string, string>): Record<string, string> {
  const keys = Object.keys(map);
  if (keys.length <= MAX_SHELL_ICONS) return map;

  const trimmed = { ...map };
  for (const key of keys.slice(0, keys.length - MAX_SHELL_ICONS)) {
    delete trimmed[key];
  }
  return trimmed;
}

/**
 * Entries whose own Windows icon says more than a generic document glyph:
 * shortcuts and executables, plus Office/PDF/ebook documents.
 */
export const SHELL_ICON_EXTENSIONS = new Set([
  "lnk",
  "url",
  "exe",
  "msi",
  "msix",
  "msixbundle",
  "appx",
  "appref-ms",
  "bat",
  "cmd",
  "com",
  "scr",
  "ps1",
  "vbs",
  "jar",
  "dll",
  "ico",
  "doc",
  "docx",
  "docm",
  "dotx",
  "rtf",
  "odt",
  "xls",
  "xlsx",
  "xlsm",
  "csv",
  "ods",
  "ppt",
  "pptx",
  "pptm",
  "ppsx",
  "odp",
  "pdf",
  "epub",
  "mobi",
  "azw",
  "azw3",
  "fb2",
  "djvu",
  "zip",
  "rar",
]);

const PREF = {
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

function readString<T extends string>(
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

function readBoolean(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback;
  }
}

function readLayout(): PaneLayout {
  return readString<PaneLayout>(PREF.layout, "1", ["1", "2", "3", "4"]);
}

const LIST_COLUMNS: ListColumnKey[] = ["ago", "date", "size", "kind"];

function readListColumns(): ListColumnKey[] {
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

const DEFAULT_SIDEBAR_SECTIONS: SidebarSections = {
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

let favoriteSeq = 0;
function newFavoriteId(): string {
  favoriteSeq += 1;
  return `fav-${Date.now().toString(36)}-${favoriteSeq}`;
}

let tagDefSeq = 0;
function newTagDefinitionId(): string {
  tagDefSeq += 1;
  return `tag-${Date.now().toString(36)}-${tagDefSeq}`;
}

function readFavoriteFolders(): SidebarFavorite[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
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

function writeFavoriteFolders(value: SidebarFavorite[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(value));
  } catch {
    // Storage is best effort.
  }
}

function readSidebarSections(): SidebarSections {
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

function writeSidebarSections(value: SidebarSections): void {
  writePreference(PREF.sidebarSections, JSON.stringify(value));
}

function readHiddenSpecialFolders(): string[] {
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

function writeHiddenSpecialFolders(value: string[]): void {
  writePreference(PREF.hiddenSpecials, JSON.stringify(value));
}

function readTagDefinitions(): TagDefinition[] {
  const defaults = () =>
    DEFAULT_TAG_DEFINITIONS.map((tag) => ({ ...tag }));
  try {
    const raw = localStorage.getItem(TAG_DEFS_KEY);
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

function writeTagDefinitions(value: TagDefinition[]): void {
  try {
    localStorage.setItem(TAG_DEFS_KEY, JSON.stringify(value));
  } catch {
    // Ignore storage failures.
  }
}

function readTagAssignments(): TagAssignments {
  try {
    const raw = localStorage.getItem(TAGS_KEY);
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

function writeTagAssignments(value: TagAssignments): void {
  try {
    localStorage.setItem(TAGS_KEY, JSON.stringify(value));
  } catch {
    // Tags are best effort; the session keeps working without persistence.
  }
}

function writePreference(key: string, value: string | boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Preferences are best-effort; private windows can reject storage.
  }
}

let initStarted = false;
/** Consecutive failed `init()` runs; cleared once the listing loads. */
let initAttempts = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** The live search stream; closing it aborts the walk on the server. */
let searchSource: EventSource | null = null;
/** Monotonic token: only the newest search may write its results. */
let searchSeq = 0;
/** Drops out-of-order drive refreshes (a dead device can answer slowly). */
let drivesSeq = 0;
/** Periodic reachability probe; started once by `init`. */
let healthTimer: ReturnType<typeof setInterval> | undefined;

function closeSearchStream(): void {
  searchSource?.close();
  searchSource = null;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
  }
}

/** Name hits rank above path hits; both streams feed one bounded list. */
function mergeSearchResults(
  names: EntryDto[],
  paths: EntryDto[],
  limit = SEARCH_RESULT_LIMIT,
): EntryDto[] {
  const merged: EntryDto[] = [];
  const seen = new Set<string>();
  for (const entry of names) {
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    merged.push(entry);
    if (merged.length >= limit) return merged;
  }
  for (const entry of paths) {
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    merged.push(entry);
    if (merged.length >= limit) return merged;
  }
  return merged;
}

/** Split panes keep their own listing, so a global transfer must tell them
 * (twice: the task writes files asynchronously). */
function refreshPanesSoon(): void {
  if (typeof window === "undefined") return;
  for (const delay of [600, 1600]) {
    window.setTimeout(() => {
      window.dispatchEvent(new Event("oriel:panes-refresh"));
    }, delay);
  }
}
/** Monotonic token: only the newest `navigate` may commit its response. */
let navSeq = 0;
/** Guards the asynchronous global-tag lookup against a newer filter click. */
let tagSeq = 0;

let tabSeq = 0;
/** Guards the async tail of `switchTab` against a second switch. */
let tabSwitchSeq = 0;

function newTabId(): string {
  tabSeq += 1;
  return `tab-${Date.now().toString(36)}-${tabSeq}`;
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

function clipboardEquals(
  a: ClipboardState | null,
  b: ClipboardState | null,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.mode === b.mode &&
    a.paths.length === b.paths.length &&
    a.paths.every((item, index) => item === b.paths[index])
  );
}

type SetState = (partial: Partial<ExplorerState>) => void;
type GetState = () => ExplorerState;

let fsSource: EventSource | null = null;
let taskSource: EventSource | null = null;
let watchedPath = "";
let watcherRefreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Names reported since the last flush; empty means "unknown, do a full read". */
let watcherPendingNames: string[] = [];

/**
 * Shell verbs are cached per entry *kind* (folder / file by extension). The
 * first right-click of a kind waits for the probe, every later one opens the
 * menu instantly — otherwise the menu visibly grows a moment after it appears.
 */
const shellVerbCache = new Map<string, ShellVerb[]>();
const SHELL_VERB_CACHE_MAX = 40;
let contextMenuSeq = 0;

function shellVerbKey(entry: { kind: string; ext: string }): string {
  return entry.kind === "directory" ? "dir" : `file:${entry.ext}`;
}

const shellVerbWarming = new Set<string>();

/**
 * Background warm-up: probing a kind costs a few hundred milliseconds the first
 * time (the shell loads extensions), so the menu would otherwise appear late on
 * the very first right-click of every type.
 */
function warmShellVerbs(entry: {
  path: string;
  kind: string;
  ext: string;
}): void {
  if (!isNativeShellAvailable()) return;
  const key = shellVerbKey(entry);
  if (shellVerbCache.has(key) || shellVerbWarming.has(key)) return;

  shellVerbWarming.add(key);
  void listShellVerbs(entry.path)
    .then((verbs) => rememberShellVerbs(key, verbs))
    .catch(() => undefined)
    .finally(() => shellVerbWarming.delete(key));
}

function rememberShellVerbs(key: string, verbs: ShellVerb[]): void {
  if (shellVerbCache.size >= SHELL_VERB_CACHE_MAX) {
    const oldest = shellVerbCache.keys().next().value;
    if (oldest) shellVerbCache.delete(oldest);
  }
  shellVerbCache.set(key, verbs);
}

/** Byte/time samples used to derive transfer speed. */
const taskSamples = new Map<string, { at: number; bytes: number }>();

/** Undo descriptors and destinations for in-flight tasks. */
const pendingUndo = new Map<string, UndoAction>();
const pendingTarget = new Map<string, string>();
const pendingSources = new Map<string, string[]>();

/**
 * While a write to the system clipboard is in flight it still holds the
 * previous owner's data, so the sync has to wait for it to land.
 */
let clipboardWrites = 0;
let clipboardTouchedAt = 0;

/**
 * Task progress has its own stream: navigating reopens the directory stream,
 * and doing the same to the task stream used to lose the final "done" event of
 * a transfer that was still running.
 */
function connectTaskEvents(): void {
  if (taskSource || typeof EventSource === "undefined") return;
  const source = new EventSource(api.eventsUrl(""));
  taskSource = source;
  source.addEventListener("task", (event) => {
    try {
      const task = JSON.parse((event as MessageEvent).data) as TaskProgressDto;
      useExplorer.getState().applyTask(task);
    } catch {
      // Malformed event: ignore.
    }
  });
}

function connectEvents(watch: string): void {
  if (typeof EventSource === "undefined") return;
  connectTaskEvents();
  if (fsSource && watchedPath === watch) return;

  fsSource?.close();
  watchedPath = watch;

  const source = new EventSource(api.eventsUrl(watch));
  fsSource = source;

  source.addEventListener("fs-change", (event) => {
    let names: string[] = [];
    try {
      const payload = JSON.parse((event as MessageEvent).data) as {
        names?: unknown;
      };
      if (Array.isArray(payload.names)) {
        names = payload.names.filter(
          (item): item is string => typeof item === "string" && item.length > 0,
        );
      }
    } catch {
      // Older server without a payload: fall back to a full refresh.
    }
    watcherPendingNames.push(...names);

    if (watcherRefreshTimer) return;
    watcherRefreshTimer = setTimeout(() => {
      watcherRefreshTimer = null;
      const batch = watcherPendingNames;
      watcherPendingNames = [];
      const state = useExplorer.getState();
      if (batch.length > 0) void state.patchEntries(batch);
      else void state.refreshFromWatcher();
    }, 200);
  });
}

/**
 * Safety net for transfer tasks. SSE carries the progress, but a dropped
 * connection would otherwise leave a finished task marked "running" forever,
 * so poll while one is in flight anyway. Polling stops at the first terminal
 * status.
 */
function watchTask(taskId: string, get: GetState): void {
  let attempts = 0;

  const tick = async () => {
    const current = get().tasks[taskId];
    if (!current) return;
    if (current.status !== "running" && current.status !== "queued") return;
    if (attempts >= 300) return;
    attempts += 1;

    try {
      const latest = await api.task(taskId);
      get().applyTask(latest);
      if (latest.status !== "running" && latest.status !== "queued") return;
    } catch {
      // The task expired on the server; stop watching.
      return;
    }

    setTimeout(() => void tick(), 1200);
  };

  setTimeout(() => void tick(), 1200);
}

/** Folder sizes requested in the same tick are coalesced into one batch. */
const pendingSizePaths = new Set<string>();
const inflightSizePaths = new Set<string>();
let sizeFlushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSizeFlush(set: SetState, get: GetState): void {
  if (sizeFlushTimer) return;

  sizeFlushTimer = setTimeout(() => {
    sizeFlushTimer = null;

    const batch = [...pendingSizePaths].slice(0, 24);
    for (const target of batch) pendingSizePaths.delete(target);
    if (batch.length === 0) return;

    for (const target of batch) inflightSizePaths.add(target);

    void api
      .directorySizes(batch)
      .then(({ sizes }) => {
        const next = { ...get().folderSizes };
        for (const [target, value] of Object.entries(sizes)) next[target] = value;
        set({ folderSizes: next });
      })
      .catch(() => undefined)
      .finally(() => {
        for (const target of batch) inflightSizePaths.delete(target);
        if (pendingSizePaths.size > 0) scheduleSizeFlush(set, get);
      });
  }, 120);
}

export const useExplorer = create<ExplorerState>()((set, get) => ({
  route: "files",
  ready: false,
  system: null,
  drives: [],
  devices: [],
  specials: [],

  path: "",
  parent: null,
  entries: [],
  loading: false,
  error: null,
  online: null,
  layout: readLayout(),
  paneActivePath: "",

  history: [],
  historyIndex: -1,

  tabs: [],
  activeTabId: "",
  tabsReady: false,

  selected: [],
  anchor: null,
  renamingPath: null,

  view: readString(PREF.view, "grid", ["grid", "list", "column", "gallery"]),
  gridColumns: 1,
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
  restoreTabs: readBoolean(PREF.restoreTabs, true),
  sidebarFavorites: readBoolean(PREF.sidebarFavorites, true),
  favoriteFolders: readFavoriteFolders(),
  sidebarSections: readSidebarSections(),
  hiddenSpecialFolders: readHiddenSpecialFolders(),
  foldersFirst: readBoolean(PREF.foldersFirst, true),
  singleClickOpen: readBoolean(PREF.singleClickOpen, false),
  confirmDelete: readBoolean(PREF.confirmDelete, true),
  selectionBar: readBoolean(PREF.selectionBar, true),
  itemCheckboxes: readBoolean(PREF.itemCheckboxes, false),
  showThumbnails: readBoolean(PREF.showThumbnails, true),
  tagDefinitions: readTagDefinitions(),
  tagAssignments: readTagAssignments(),
  tagFilter: [],
  tagResults: null,
  tagLoading: false,
  listColumns: readListColumns(),
  previewOpen: readBoolean(PREF.preview, true),
  quickLookOpen: false,

  recycle: { items: [], total: 0, loading: false, skippedDrives: [] },
  recentFolders: readRecentFolders(),
  recentFiles: readRecentFiles(),

  query: "",
  searchText: "",
  searchFilters: EMPTY_SEARCH_FILTERS,
  searchScope: readSearchScope(),
  savedSearches: readSavedSearches(),
  results: null,
  searching: false,
  searchScanned: 0,
  searchTimedOut: false,
  searchTruncated: false,
  searchScanCapped: false,
  searchLimitReached: false,

  clipboard: null,
  shellIcons: {},
  folderSizes: {},
  dragging: false,
  frozenEntries: null,
  frozenPath: null,
  nativeDropPath: null,
  tasks: {},
  activeTaskId: null,
  taskSpeeds: {},
  operationsOpen: false,
  undoStack: [],
  dialog: null,
  toasts: [],
  contextMenu: null,
  contextMenuPrefs: readContextMenuPrefs(),
  shellVerbs: [],

  async init() {
    if (initStarted) return;
    initStarted = true;
    set({ loading: true, error: null });
    void pruneCachedIcons();

    // The installer boots the Node service from Rust while the webview paints,
    // so the very first request can arrive before the port is open. Waiting
    // here is what keeps a fresh install from showing “服务未连接” forever.
    if (!(await waitForService(30_000))) {
      initStarted = false;
      set({
        ready: true,
        loading: false,
        online: false,
        error: "本地服务启动失败，正在重试…",
      });
      setTimeout(() => {
        initStarted = false;
        void get().init();
      }, 4000);
      startHealthWatch(set, get);
      return;
    }

    set({ online: true });
    startHealthWatch(set, get);

    try {
      const [system, specials, drives] = await Promise.all([
        api.systemInfo(),
        api.special(),
        api.drives(),
      ]);

      set({ system, specials, drives, ready: true, online: true });
      initAttempts = 0;

      const home = specials.find((folder) => folder.id === "home")?.path ?? system.home;
      // A secondary window is pinned to the folder it was opened at and never
      // restores (or overwrites) the main window's session.
      const secondary = isSecondaryWindow();
      const secondaryPath = secondary ? secondaryStartPath() : null;
      const secondarySelect = secondary ? secondaryStartSelect() : null;
      const saved = secondary ? null : localStorage.getItem(LAST_PATH_KEY);
      const target =
        secondaryPath ||
        (get().startLocation === "home"
          ? home
          : saved && saved.trim()
            ? saved
            : home);

      // A folder opened from Explorer (or “用 Oriel 打开”) wins over history.
      const [startup] = secondary ? [] : await takeStartupPaths();
      const startupPath = startup?.path?.trim() ?? "";
      const initial = startupPath || target;

      await get().navigate(initial, { history: "replace" });
      if (!get().path) {
        await get().navigate(home, { history: "replace" });
      }
      // A file passed by the shell (context menu) is selected in its folder.
      if (startup?.select) get().selectPath(startup.select);
      if (secondarySelect) get().selectPath(secondarySelect);

      if (!secondary) {
        // Opening a folder from Explorer always wins over the start page.
        if (!startupPath && get().startLocation === "start") {
          set({ route: "home" });
        } else if (!startupPath && get().startLocation === "last" && get().restoreTabs) {
          // Rebuild the previous tab strip after the first listing has painted.
          await get().restoreTabSession();
        }
      }
      set({ tabsReady: true });
    } catch (error) {
      initStarted = false;
      set({
        ready: true,
        loading: false,
        error: errorMessage(error),
      });
      // A service that was still coming up (or restarting after an elevation)
      // must not leave the window empty for the rest of the session.
      initAttempts += 1;
      if (initAttempts <= 5) {
        setTimeout(() => {
          initStarted = false;
          void get().init();
        }, 2000 * initAttempts);
      }
    }
  },

  async navigate(target, options = {}) {
    // A drive root can arrive as "D:" from a shell hand-off or a stored
    // favourite; the service only accepts "D:\" as an absolute path.
    if (/^[a-zA-Z]:$/.test(target)) target = `${target}\\`;
    const historyMode = options.history ?? "push";
    const seq = (navSeq += 1);
    closeSearchStream();
    searchSeq += 1;
    tagSeq += 1;
    // Navigating leaves the global tag view: the folder's own contents are what
    // the user asked for next.
    set({
      loading: true,
      error: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      tagFilter: [],
      tagResults: null,
      tagLoading: false,
    });

    try {
      const response = await api.list(target, get().showHidden);
      // A slower, older request must not overwrite the folder the user is
      // actually looking at now.
      if (seq !== navSeq) return;

      const secondary = isSecondaryWindow();
      const recentFolders = [
        response.path,
        ...get().recentFolders.filter((item) => item !== response.path),
      ].slice(0, 12);
      if (!secondary) {
        try {
          localStorage.setItem(RECENT_KEY, JSON.stringify(recentFolders));
        } catch {
          // Private mode: the list simply stays per session.
        }
      }

      set((state) => {
        let history = state.history;
        let historyIndex = state.historyIndex;

        if (historyMode === "push") {
          history = [...state.history.slice(0, state.historyIndex + 1), response.path];
          historyIndex = history.length - 1;
        } else if (historyMode === "replace") {
          if (state.history.length === 0) {
            history = [response.path];
            historyIndex = 0;
          } else {
            history = state.history.map((item, index) =>
              index === state.historyIndex ? response.path : item,
            );
          }
        } else if (options.index !== undefined) {
          historyIndex = options.index;
        }

        if (!secondary) localStorage.setItem(LAST_PATH_KEY, response.path);

        // Restore how this folder was left: view mode, sorting, grouping, scroll.
        const saved = folderViewFor(response.path);
        const view = saved?.view ?? state.view;
        const sortKey = saved?.sortKey ?? state.sortKey;
        const sortDir = saved?.sortDir ?? state.sortDir;
        const groupKey = saved?.groupKey ?? state.groupKey;

        // Keep the tab strip in step: adopt the active tab, or create the first
        // one when the window started on the home page and never navigated.
        const currentTab = state.tabs.find((tab) => tab.id === state.activeTabId);
        const tabs: TabState[] =
          state.tabs.length === 0
            ? [
                {
                  id: newTabId(),
                  path: response.path,
                  history,
                  historyIndex,
                  view,
                  sortKey,
                  sortDir,
                  groupKey,
                  selected: [],
                },
              ]
            : state.tabs.map((tab) =>
                tab.id === currentTab?.id
                  ? {
                      ...tab,
                      path: response.path,
                      history,
                      historyIndex,
                      view,
                      sortKey,
                      sortDir,
                      groupKey,
                    }
                  : tab,
              );

        return {
          route: "files",
          path: response.path,
          parent: response.parent,
          entries: response.entries,
          loading: false,
          selected: [],
          anchor: null,
          renamingPath: null,
          quickLookOpen: false,
          paneActivePath: response.path,
          recentFolders,
          history,
          historyIndex,
          tabs,
          activeTabId: currentTab?.id ?? tabs[0].id,
          view,
          sortKey,
          sortDir,
          groupKey,
          pendingScrollTop: saved?.scrollTop ?? null,
        };
      });

      void get().loadShellIcons(response.entries);
      connectEvents(response.path);

      // Warm the menu kinds the user is most likely to right-click next: the
      // folder plus one probe per distinct extension in view. Probing costs a
      // few hundred ms the first time, and a late arrival used to reflow an
      // open menu under the cursor.
      warmShellVerbs({ path: response.path, kind: "directory", ext: "" });
      const warmed = new Set<string>(["dir"]);
      let warmDelay = 120;
      for (const entry of response.entries) {
        if (entry.kind !== "file") continue;
        const key = shellVerbKey(entry);
        if (warmed.has(key)) continue;
        warmed.add(key);
        if (warmed.size > 6) break;
        window.setTimeout(() => warmShellVerbs(entry), warmDelay);
        warmDelay += 220;
      }
    } catch (error) {
      if (seq !== navSeq) return;
      const offline =
        error instanceof ApiRequestError && error.code === "NETWORK_ERROR";
      set({
        loading: false,
        // In dev, name the target: "路径必须是绝对路径" alone does not say
        // which caller passed it.
        error: import.meta.env.DEV
          ? `${errorMessage(error)}（${target}）`
          : errorMessage(error),
        ...(offline ? { online: false } : {}),
      });
    }
  },

  go(target) {
    const { layout } = get();
    if (layout !== "1" && paneBridge.active) {
      paneBridge.active.navigate(target);
      return;
    }
    void get().navigate(target);
  },

  async openTab(path) {
    const state = get();
    const target = path ?? state.path;
    if (!target) return;

    // Snapshot the current tab before moving the shared navigation state.
    const tabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId
        ? {
            ...tab,
            history: state.history,
            historyIndex: state.historyIndex,
            view: state.view,
            sortKey: state.sortKey,
            sortDir: state.sortDir,
            groupKey: state.groupKey,
            selected: state.selected,
          }
        : tab,
    );
    const tab: TabState = {
      id: newTabId(),
      path: target,
      history: [target],
      historyIndex: 0,
      view: state.view,
      sortKey: state.sortKey,
      sortDir: state.sortDir,
      groupKey: state.groupKey,
      selected: [],
    };
    set({
      tabs: [...tabs, tab],
      activeTabId: tab.id,
      history: [target],
      historyIndex: 0,
    });
    await get().navigate(target, { history: "none" });
  },

  async openExternal(target, select) {
    const state = get();
    if (!target) return;
    const platform = state.system?.platform ?? "win32";
    const existing = state.tabs.find((tab) =>
      samePath(tab.path, target, platform),
    );

    if (existing) {
      if (existing.id !== state.activeTabId) {
        await get().switchTab(existing.id);
      } else {
        // The folder is already on screen; refresh so a stale listing cannot
        // hide the requested file, then apply the selection below.
        const seq = (tabSwitchSeq += 1);
        await get().navigate(target, { history: "none" });
        if (seq !== tabSwitchSeq) return;
      }
    } else {
      await get().openTab(target);
    }

    if (select) get().selectPath(select);
  },

  closeTab(id, force = false) {
    const state = get();
    const index = state.tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;

    // A transfer keeps running after the tab closes, so ask first when the tab
    // is the source or destination of one.
    if (!force) {
      const platform = state.system?.platform ?? "win32";
      const tab = state.tabs[index];
      const busy = Object.values(state.tasks).some((task) => {
        if (!["queued", "running", "paused"].includes(task.status)) return false;
        const target = pendingTarget.get(task.id);
        if (target && samePath(target, tab.path, platform)) return true;
        return (pendingSources.get(task.id) ?? []).some(
          (source) =>
            samePath(source, tab.path, platform) ||
            samePath(parentPath(source, platform) ?? "", tab.path, platform),
        );
      });
      if (busy) {
        set({
          dialog: {
            kind: "confirm-close-tab",
            tabId: id,
            message:
              "这个标签页有正在进行的传输。关闭标签页不会中断传输，它会在操作中心继续，仍要关闭吗？",
          },
        });
        return;
      }
    }

    // Closing the last tab leaves the file browser and returns to the start
    // page; the next navigation opens a fresh tab.
    if (state.tabs.length <= 1) {
      set({ tabs: [], activeTabId: "" });
      get().openHome();
      return;
    }

    const remaining = state.tabs.filter((tab) => tab.id !== id);
    set({ tabs: remaining });
    if (id !== state.activeTabId) return;

    const next = remaining[Math.min(index, remaining.length - 1)];
    get().switchTab(next.id);
  },

  closeTabs(ids) {
    const wanted = new Set(ids);
    if (wanted.size === 0) return;
    const active = get().activeTabId;
    // Non-active tabs first: closing them only filters the strip, and closing
    // the active one last lets `closeTab` pick a replacement exactly once.
    const order = [
      ...get()
        .tabs.filter((tab) => tab.id !== active && wanted.has(tab.id))
        .map((tab) => tab.id),
      ...(wanted.has(active) ? [active] : []),
    ];
    for (const id of order) get().closeTab(id);
  },

  moveTab(id, toIndex) {
    const state = get();
    const from = state.tabs.findIndex((tab) => tab.id === id);
    if (from < 0) return;
    const next = [...state.tabs];
    const [tab] = next.splice(from, 1);
    if (!tab) return;
    const target = Math.max(0, Math.min(next.length, toIndex));
    next.splice(target, 0, tab);
    set({ tabs: next });
  },

  async restoreTabSession() {
    let saved: { activePath?: string; paths?: string[] } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null");
    } catch {
      return;
    }
    const paths = (saved?.paths ?? [])
      .filter(
        (path): path is string => typeof path === "string" && path.trim().length > 0,
      )
      .slice(0, 12);
    if (paths.length === 0) return;

    const checks = await Promise.all(
      paths.map(async (path) => {
        try {
          const resolved = await api.resolvePath(path);
          return resolved.exists ? resolved.path : null;
        } catch {
          return null;
        }
      }),
    );
    const valid = checks.filter((path): path is string => Boolean(path));
    if (valid.length === 0) return;

    const state = get();
    const platform = state.system?.platform ?? "win32";
    const tabs: TabState[] = valid.map((path) => ({
      id: newTabId(),
      path,
      history: [path],
      historyIndex: 0,
      view: state.view,
      sortKey: state.sortKey,
      sortDir: state.sortDir,
      groupKey: state.groupKey,
      selected: [],
    }));
    const activeIndex = Math.max(
      0,
      valid.findIndex((path) => samePath(path, saved?.activePath ?? "", platform)),
    );
    const active = tabs[activeIndex] ?? tabs[0];
    set({ tabs, activeTabId: active.id, selected: [], anchor: null });
    await get().navigate(active.path, { history: "replace" });
  },

  setRestoreTabs(value) {
    set({ restoreTabs: value });
    writePreference(PREF.restoreTabs, value);
    if (!value) {
      try {
        localStorage.removeItem(TABS_KEY);
      } catch {
        // Ignore storage failures.
      }
    }
  },

  async switchTab(id) {
    const state = get();
    if (id === state.activeTabId) return;
    const target = state.tabs.find((tab) => tab.id === id);
    if (!target) return;

    const tabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId
        ? {
            ...tab,
            history: state.history,
            historyIndex: state.historyIndex,
            view: state.view,
            sortKey: state.sortKey,
            sortDir: state.sortDir,
            groupKey: state.groupKey,
            selected: state.selected,
          }
        : tab,
    );
    const history = target.history.length > 0 ? target.history : [target.path];
    set({
      tabs,
      activeTabId: id,
      history,
      historyIndex: target.history.length > 0 ? target.historyIndex : 0,
      view: target.view,
      sortKey: target.sortKey,
      sortDir: target.sortDir,
      groupKey: target.groupKey,
    });

    const seq = (tabSwitchSeq += 1);
    await get()
      .navigate(target.path, { history: "none" })
      .then(() => {
        if (seq !== tabSwitchSeq) return;
        // navigate() applied the folder's remembered presentation and cleared
        // the selection; the tab's own snapshot wins.
        set({
          view: target.view,
          sortKey: target.sortKey,
          sortDir: target.sortDir,
          groupKey: target.groupKey,
          selected: target.selected,
          anchor: target.selected[0] ?? null,
        });
      });
  },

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

  goBack() {
    const { history, historyIndex } = get();
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    const target = history[nextIndex];
    if (target) {
      void get().navigate(target, { history: "none", index: nextIndex });
    }
  },

  goForward() {
    const { history, historyIndex } = get();
    if (historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1;
    const target = history[nextIndex];
    if (target) {
      void get().navigate(target, { history: "none", index: nextIndex });
    }
  },

  goUp() {
    const { parent } = get();
    if (parent) void get().navigate(parent);
  },

  reload() {
    const { path, tagFilter } = get();
    if (tagFilter.length > 0) return get().loadTagResults();
    if (!path) {
      initStarted = false;
      void get().init();
      return Promise.resolve();
    }
    // Sizes are measured lazily and cached for the session; an explicit
    // refresh has to forget them.
    set({ folderSizes: {} });
    // Folder emptiness is cached the same way: a refresh re-probes it.
    forgetFolderStates();
    // Callers that set a selection right after reloading (create, rename) need
    // the navigation to finish first; `navigate` clears the selection.
    return get().navigate(path, { history: "none" });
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
    writeFavoriteFolders(favoriteFolders);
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
    writeFavoriteFolders(favoriteFolders);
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
    writeFavoriteFolders(next);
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

  setListColumns(value) {
    const next = LIST_COLUMNS.filter((key) => value.includes(key));
    set({ listColumns: next });
    writePreference(PREF.listColumns, JSON.stringify(next));
  },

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
    writeTagDefinitions(tagDefinitions);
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
    writeTagDefinitions(tagDefinitions);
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
    writeTagDefinitions(tagDefinitions);
    if (changed) writeTagAssignments(assignments);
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
    writeTagDefinitions(tagDefinitions);
    writeTagAssignments(clean);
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
    writeTagAssignments(assignments);
    // The sidebar filter lists tagged items across every folder, so removing a
    // tag can drop rows from the current global result set.
    if (get().tagFilter.length > 0) void get().loadTagResults();
  },

  async loadTagResults() {
    const seq = (tagSeq += 1);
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
      if (seq !== tagSeq) return;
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
    if (seq !== tagSeq) return;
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
    closeSearchStream();
    searchSeq += 1;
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
    tagSeq += 1;
    set({
      tagFilter: [],
      tagResults: null,
      tagLoading: false,
      selected: [],
      anchor: null,
    });
  },

  clearAllTags() {
    tagSeq += 1;
    set({
      tagAssignments: {},
      tagFilter: [],
      tagResults: null,
      tagLoading: false,
      selected: [],
      anchor: null,
    });
    writeTagAssignments({});
  },

  replaceTagAssignments(assignments) {
    get().replaceTagData(undefined, assignments);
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
    writePreference(PREF.listColumns, JSON.stringify(LIST_COLUMNS));
    get().resetAppearance();
    get().resetAllShortcuts();
    if (get().route === "files") get().reload();
    get().notify("已恢复默认设置");
  },

  openSettings() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "settings",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
    });
  },

  closeSettings() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openProcesses() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "processes",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
    });
  },

  closeProcesses() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openPorts() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "ports",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
    });
  },

  closePorts() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openCleanup() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "cleanup",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
    });
  },

  closeCleanup() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openDuplicates() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "duplicates",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTruncated: false,
      searchTimedOut: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });
  },

  closeDuplicates() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openImageBed() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "imagebed",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTruncated: false,
      searchTimedOut: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });
  },

  closeImageBed() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openUninstaller() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "uninstaller",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
    });
  },

  closeUninstaller() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  openHome() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "home",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
    });
  },

  async loadDrives(force = false) {
    const seq = (drivesSeq += 1);
    const [drives, devices] = await Promise.allSettled([
      api.drives(force),
      api.devices(),
    ]);
    // A slower older request must not overwrite a newer answer (the removed
    // USB drive would come back for one poll).
    if (seq !== drivesSeq) return;
    // A refresh failure keeps the list we already have.
    set({
      ...(drives.status === "fulfilled" ? { drives: drives.value } : {}),
      ...(devices.status === "fulfilled" ? { devices: devices.value } : {}),
    });
  },

  async ejectDrive(path) {
    try {
      await api.ejectDrive(path);
      get().notify(`已弹出 ${path.replace(/\\$/, "")}`);
    } catch (error) {
      get().notify(errorMessage(error));
    } finally {
      await get().loadDrives();
    }
  },

  async disconnectDrive(local) {
    try {
      await api.networkDisconnect(local);
      get().notify(`已断开 ${local.replace(/:$/, "")}`);
    } catch (error) {
      get().notify(errorMessage(error));
    } finally {
      await get().loadDrives();
    }
  },

  async openDeviceLocation() {
    try {
      await api.openDeviceLocation();
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  async openRecycle() {
    closeSearchStream();
    searchSeq += 1;
    set({
      route: "recycle",
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
    });
    await get().loadRecycle();
  },

  closeRecycle() {
    set({ route: "files" });
    if (get().layout !== "1") return;
    const { path } = get();
    if (path) void get().navigate(path, { history: "none" });
  },

  async loadRecycle() {
    set((state) => ({ recycle: { ...state.recycle, loading: true } }));
    try {
      const response = await api.recycle();
      set({
        recycle: {
          items: response.items,
          total: response.total,
          loading: false,
          skippedDrives: response.skippedDrives,
        },
      });
    } catch (error) {
      set((state) => ({ recycle: { ...state.recycle, loading: false } }));
      get().notify(errorMessage(error));
    }
  },

  async restoreRecycle(ids) {
    if (ids.length === 0) return;
    try {
      const { restored, skipped } = await api.restoreRecycle(ids);
      await get().loadRecycle();
      get().notify(
        skipped.length > 0
          ? `已还原 ${restored.length} 个项目，${skipped.length} 个跳过`
          : `已还原 ${restored.length} 个项目`,
      );
      if (skipped.length > 0) {
        set({ dialog: { kind: "error", message: skipped.map((item) => item.reason).join("\n") } });
      }
      // A restored item may land in the folder the user was browsing.
      void get().refreshFromWatcher();
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async purgeRecycle(ids) {
    if (ids.length === 0) return;
    try {
      const { purged } = await api.purgeRecycle(ids);
      await get().loadRecycle();
      get().notify(`已永久删除 ${purged} 个项目`);
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async emptyRecycle() {
    try {
      const { purged, skipped } = await api.emptyRecycle();
      await get().loadRecycle();
      get().notify(
        skipped > 0 ? `已清空 ${purged} 个项目，${skipped} 个失败` : `已清空废纸篓（${purged} 个项目）`,
      );
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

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

  async duplicateSelection() {
    const state = get();
    if (state.selected.length === 0 || !state.path) return;
    if (isArchivePath(state.path)) {
      state.notify("归档内容只读，请先解压到文件夹");
      return;
    }
    if (state.layout !== "1") return;
    // "rename" keeps both files instead of opening the conflict dialog.
    await get().submitTransfer("copy", [...state.selected], state.path, "rename");
  },

  async extractArchive(target, mode) {
    try {
      const { archive, inner } = parseArchivePath(target);
      const platform = get().system?.platform ?? "win32";
      const parent = parentPath(archive, platform) ?? archive;
      const stem = (basename(archive).replace(/\.[^.]+$/, "") || "解压").trim();
      const separator = platform === "win32" ? "\\" : "/";
      const destination =
        mode === "here" ? parent : `${parent}${separator}${stem}`;

      await api.extractArchive(target, destination, "skip");
      get().notify(`已解压到 ${destination}`);
      if (get().path && !isArchivePath(get().path)) await get().reload();
      else void get().refreshFromWatcher();
      void inner;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async downloadUpdate(urls, name, size = 0, quiet = false) {
    try {
      const task = await api.downloadUpdate(urls, name, size);
      set({
        tasks: { ...get().tasks, [task.id]: task },
        activeTaskId: task.id,
        ...(quiet ? {} : { operationsOpen: true }),
      });
      watchTask(task.id, get);
      return task.id;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return null;
    }
  },

  async compressSelection() {
    const { selected, path } = get();
    if (selected.length === 0) {
      get().notify("先选择要压缩的项目");
      return;
    }
    if (isArchivePath(path)) {
      get().notify("归档内容只读，请先解压到文件夹");
      return;
    }
    const stem = (
      basename(selected[0]).replace(/\.[^.]+$/, "") || "压缩文件"
    ).trim();
    set({
      dialog: {
        kind: "compress",
        paths: [...selected],
        target: path,
        defaultName: `${stem}.zip`,
      },
    });
  },

  async createArchive(paths, target, name, options) {
    try {
      const created = await api.createArchive(paths, target, name, options);
      await get().reload();
      set({ selected: [created.path], anchor: created.path });
      get().pushUndo({
        label: "创建压缩包",
        run: async () => {
          await api.remove([created.path]);
        },
      });
      get().notify("已创建压缩包");
      return true;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async deleteArchiveEntries(paths) {
    if (paths.length === 0) return;
    try {
      const { removed } = await api.archiveDelete(paths);
      await get().reload();
      set({ selected: [], anchor: null });
      get().notify(`已从压缩包删除 ${removed} 项`);
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.code === "ARCHIVE_PASSWORD_REQUIRED"
      ) {
        set({
          dialog: { kind: "archive-password", action: "delete", paths: [...paths] },
        });
        return;
      }
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async submitArchivePassword(password) {
    const dialog = get().dialog;
    if (!dialog || dialog.kind !== "archive-password") return null;
    try {
      if (dialog.action === "add") {
        const { added } = await api.archiveAdd(
          dialog.archive,
          dialog.paths,
          password,
        );
        await get().reload();
        get().notify(`已向压缩包添加 ${added} 项`);
      } else {
        const { removed } = await api.archiveDelete(dialog.paths, password);
        await get().reload();
        set({ selected: [], anchor: null });
        get().notify(`已从压缩包删除 ${removed} 项`);
      }
      set({ dialog: null });
      return null;
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.code === "ARCHIVE_PASSWORD_INCORRECT"
      ) {
        return "密码不正确，请重试";
      }
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return null;
    }
  },

  async addToArchive(target, sources) {
    const real = sources.filter((source) => !isArchivePath(source));
    if (real.length === 0) {
      get().notify("没有可添加的本地文件");
      return;
    }
    try {
      const { added } = await api.archiveAdd(target, real);
      await get().reload();
      get().notify(`已向压缩包添加 ${added} 项`);
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.code === "ARCHIVE_PASSWORD_REQUIRED"
      ) {
        set({
          dialog: {
            kind: "archive-password",
            action: "add",
            archive: target,
            paths: real,
          },
        });
        return;
      }
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async openEntry(entry) {
    if (entry.kind === "directory") {
      await get().navigate(entry.path);
      return;
    }
    if (isBrowsableArchive(entry.ext)) {
      await get().navigate(buildArchivePath(entry.path, ""));
      return;
    }
    try {
      await api.openPath(entry.path);
      // The start page shows what was opened lately; a moved or deleted file
      // simply stops working when clicked, so this needs no invalidation.
      const recentFiles = [
        entry,
        ...get().recentFiles.filter((item) => item.path !== entry.path),
      ].slice(0, 8);
      set({ recentFiles });
      if (!isSecondaryWindow()) {
        try {
          localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(recentFiles));
        } catch {
          // Quota or private mode: keep the in-memory list only.
        }
      }
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async reveal(target) {
    try {
      await api.reveal(target);
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async createShortcut(path) {
    try {
      const created = await api.createShortcut(path);
      await get().reload();
      set({ selected: [created.path], anchor: created.path });
      get().notify("已创建快捷方式");
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async setReadonly(paths, readonly) {
    if (paths.length === 0) return;
    try {
      await api.setReadonly(paths, readonly);
      await get().reload();
      get().notify(
        readonly
          ? `已设为只读（${paths.length} 项）`
          : `已取消只读（${paths.length} 项）`,
      );
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async publishToImageBed(paths) {
    const images = paths.filter((path) => isImagePath(path));
    if (images.length === 0) {
      get().notify("选中的项目里没有图片");
      return;
    }
    const config = readImageBedConfig();
    if (!isImageBedConfigured(config)) {
      set({
        dialog: {
          kind: "error",
          message:
            "还没有配置图床。请打开 设置 → 图床，填写 GitHub 或 Gitee 仓库、分支和 Token 后再试。",
        },
      });
      return;
    }

    const updateProgress = (
      completed: number,
      failed: number,
      current: string,
    ) => {
      const dialog = get().dialog;
      if (dialog?.kind !== "imagebed-progress") return;
      set({ dialog: { ...dialog, completed, failed, current } });
    };

    set({
      dialog: {
        kind: "imagebed-progress",
        provider: config.provider,
        total: images.length,
        completed: 0,
        failed: 0,
        current: basename(images[0]),
      },
    });

    const items: Array<{ name: string; url: string }> = [];
    const records: ImageBedRecord[] = [];
    const errors: string[] = [];
    let copied = false;

    let completed = 0;
    for (const path of images) {
      const name = basename(path);
      updateProgress(completed, errors.length, name);
      try {
        const response = await fetch(api.downloadUrl(path));
        if (!response.ok) throw new Error(`读取图片失败（HTTP ${response.status}）`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        const chunk = 0x8000;
        for (let index = 0; index < bytes.length; index += chunk) {
          binary += String.fromCharCode(
            ...bytes.subarray(index, index + chunk),
          );
        }
        const result = await api.uploadImage({
          provider: config.provider,
          token: config.token,
          owner: config.owner,
          repo: config.repo,
          branch: config.branch,
          pathPrefix: config.pathPrefix,
          cdnBase: config.cdnBase,
          filename: name,
          mime: imageMimeForPath(path),
          contentBase64: btoa(binary),
        });
        items.push({ name, url: result.url });
        records.push({
          id: `${Date.now()}-${items.length}`,
          url: result.url,
          path: result.path,
          name,
          provider: config.provider,
          uploadedAt: Date.now(),
        });
      } catch (error) {
        errors.push(`${name}：${errorMessage(error)}`);
      }
      completed += 1;
      updateProgress(completed, errors.length, "");
    }

    if (records.length > 0) {
      writeImageBedHistory([...records, ...readImageBedHistory()].slice(0, 100));
      const text = items.map((item) => item.url).join("\n");
      void navigator.clipboard?.writeText(text).catch(() => undefined);
    }

    if (items.length > 0) {
      set({
        dialog: {
          kind: "imagebed-result",
          provider: config.provider,
          items,
          errors,
          copied,
        },
      });
      const result = errors.length > 0
        ? `已发布 ${items.length} 张，${errors.length} 张失败`
        : `已发布 ${items.length} 张图片`;
      get().notify(copied ? `${result}，链接已复制` : result);
    } else {
      set({
        dialog: {
          kind: "error",
          message: errors.join("\n") || "图片上传失败",
        },
      });
    }
  },

  async openWith(path, handler) {
    try {
      await api.openWith(path, handler);
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async share(path) {
    try {
      const result = await api.share(path);
      get().notify(
        result.verb === "properties"
          ? "系统没有提供共享入口，已打开属性"
          : "已打开共享",
      );
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async sendTo(target, paths) {
    if (paths.length === 0) return;
    try {
      await api.sendTo(target, paths);
      get().notify(`已发送到 ${basename(target) || target}`);
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  setSearchScope(scope) {
    set({ searchScope: scope });
    try {
      localStorage.setItem(PREF.searchScope, scope);
      localStorage.setItem(PREF.searchScopeMigrated, "1");
    } catch {
      // Remembering the scope is best effort.
    }
    // Re-run the current search under the new scope.
    if (get().query.trim()) get().setQuery(get().searchText);
  },

  setSearchFilters(filters) {
    set({ searchFilters: filters });
    // Reuses the debounce, stream teardown and result reset in setQuery.
    get().setQuery(get().searchText);
  },

  clearSearchFilters() {
    const text = clearFilters(get().searchText);
    set({ searchFilters: EMPTY_SEARCH_FILTERS });
    get().setQuery(text);
  },

  clearSearch() {
    closeSearchStream();
    searchSeq += 1;
    set({
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      query: "",
      results: null,
      searching: false,
      searchTruncated: false,
      searchScanned: 0,
      searchTimedOut: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });
  },

  stopSearch() {
    closeSearchStream();
    searchSeq += 1;
    // Keep what was already found; the header marks it as partial.
    set({
      searching: false,
      searchTruncated: true,
      searchTimedOut: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });
  },

  saveSearch(name) {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const { searchText, searchFilters, searchScope, savedSearches } = get();
    const hasFilters =
      searchFilters.kinds.length > 0 ||
      searchFilters.date !== null ||
      searchFilters.size !== null;
    if (!searchText.trim() && !hasFilters) {
      get().notify("先输入搜索内容或筛选条件");
      return false;
    }

    const existing = savedSearches.find((item) => item.name === trimmed);
    const item: SavedSearch = {
      id: existing?.id ?? newSavedSearchId(),
      name: trimmed,
      query: searchText,
      filters: searchFilters,
      scope: searchScope,
      createdAt: existing?.createdAt ?? Date.now(),
    };
    const next = existing
      ? savedSearches.map((entry) => (entry.id === existing.id ? item : entry))
      : [...savedSearches, item];
    set({ savedSearches: next });
    writeSavedSearches(next);
    get().notify(existing ? `已更新搜索「${trimmed}」` : `已保存搜索「${trimmed}」`);
    return true;
  },

  renameSavedSearch(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = get().savedSearches.map((item) =>
      item.id === id ? { ...item, name: trimmed } : item,
    );
    set({ savedSearches: next });
    writeSavedSearches(next);
  },

  removeSavedSearch(id) {
    const next = get().savedSearches.filter((item) => item.id !== id);
    set({ savedSearches: next });
    writeSavedSearches(next);
  },

  runSavedSearch(id) {
    const saved = get().savedSearches.find((item) => item.id === id);
    if (!saved) return;
    // Like a tag, a saved search is a library-wide view: leave any tool page
    // and split layout so the streamed results are actually visible.
    if (get().layout !== "1") get().setLayout("1");
    set({
      route: "files",
      searchScope: saved.scope,
      searchFilters: saved.filters,
      contextMenu: null,
      dialog: null,
      tagFilter: [],
      tagResults: null,
      tagLoading: false,
    });
    try {
      localStorage.setItem(PREF.searchScope, saved.scope);
      localStorage.setItem(PREF.searchScopeMigrated, "1");
    } catch {
      // Remembering the scope is best effort.
    }
    get().setQuery(saved.query);
  },

  openSearch(text, filters, scope = "all") {
    // A smart group is a library-wide view: leave any tool page and the split
    // layout so the streamed results are actually visible.
    if (get().layout !== "1") get().setLayout("1");
    set({
      route: "files",
      searchScope: scope,
      searchFilters: filters,
      contextMenu: null,
      dialog: null,
      tagFilter: [],
      tagResults: null,
      tagLoading: false,
    });
    try {
      localStorage.setItem(PREF.searchScope, scope);
      localStorage.setItem(PREF.searchScopeMigrated, "1");
    } catch {
      // Remembering the scope is best effort.
    }
    get().setQuery(text);
  },

  setQuery(text) {
    const query = composeSearchQuery(text, get().searchFilters);
    set({ searchText: text, query });

    // Typing another character aborts the previous walk on the server: the
    // EventSource is the cancellation channel, not just a delivery channel.
    closeSearchStream();
    const seq = (searchSeq += 1);

    const trimmed = query.trim();
    if (!trimmed) {
      set({
        results: null,
        searching: false,
        searchTruncated: false,
        searchScanned: 0,
        searchTimedOut: false,
        searchScanCapped: false,
        searchLimitReached: false,
      });
      return;
    }

    set({
      searching: true,
      searchTruncated: false,
      searchScanned: 0,
      searchTimedOut: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });

    searchTimer = setTimeout(() => {
      const pathAtStart = get().path;
      if (!pathAtStart) {
        set({ searching: false });
        return;
      }

      const collected: EntryDto[] = [];
      const pathCollected: EntryDto[] = [];
      // Batches arrive every 16 hits; repainting on each one is wasted work
      // once the list is in the thousands. Coalesce to ~80 ms.
      let publishTimer: ReturnType<typeof setTimeout> | undefined;
      const publish = () => {
        if (publishTimer) return;
        publishTimer = setTimeout(() => {
          publishTimer = undefined;
          if (seq !== searchSeq || get().path !== pathAtStart) return;
          set({ results: mergeSearchResults(collected, pathCollected) });
        }, 80);
      };
      const source = new EventSource(
        api.searchStreamUrl(pathAtStart, trimmed, get().showHidden, get().searchScope),
      );
      searchSource = source;

      let finished = false;
      const isStale = () => seq !== searchSeq || get().path !== pathAtStart;
      const stop = () => {
        source.close();
        if (searchSource === source) searchSource = null;
      };

      source.addEventListener("matches", (event) => {
        if (isStale()) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as SearchMatchEvent;
          collected.push(...payload.entries);
          publish();
        } catch {
          // Malformed batch: the final `done` event still reports the total.
        }
      });

      // Lower-priority hits found through folder names. They still render live
      // but stay below every name match.
      source.addEventListener("path-matches", (event) => {
        if (isStale()) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as SearchMatchEvent;
          pathCollected.push(...payload.entries);
          publish();
        } catch {
          // Ignore a malformed batch.
        }
      });

      source.addEventListener("progress", (event) => {
        if (isStale()) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as { scanned?: number };
          if (typeof payload.scanned === "number") {
            set({ searchScanned: payload.scanned });
          }
        } catch {
          // Ignore.
        }
      });

      source.addEventListener("done", (event) => {
        if (finished) return;
        finished = true;
        stop();
        if (isStale()) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as SearchDoneEvent;
          if (publishTimer) {
            clearTimeout(publishTimer);
            publishTimer = undefined;
          }
          const merged = mergeSearchResults(collected, pathCollected);
          set({
            results: merged,
            searching: false,
            searchTruncated: payload.truncated,
            searchTimedOut: payload.timedOut,
            searchScanCapped: Boolean(payload.scanCapped),
            searchLimitReached: Boolean(payload.limitReached || payload.pathOverflow),
            searchScanned: payload.scanned,
          });
          void get().loadShellIcons(merged);
        } catch {
          const merged = mergeSearchResults(collected, pathCollected);
          set({
            results: merged,
            searching: false,
            searchTruncated: false,
            searchScanCapped: false,
            searchLimitReached: false,
          });
          void get().loadShellIcons(merged);
        }
      });

      source.addEventListener("failed", (event) => {
        if (finished) return;
        finished = true;
        stop();
        if (isStale()) return;
        let message = "搜索失败";
        try {
          const payload = JSON.parse((event as MessageEvent).data) as { message?: string };
          if (payload.message) message = payload.message;
        } catch {
          // Ignore.
        }
        set({
          searching: false,
          results: [],
          searchTruncated: false,
          searchScanCapped: false,
          searchLimitReached: false,
        });
        get().notify(message);
      });

      source.onerror = () => {
        // EventSource retries on its own; do not let a dead server spin forever.
        if (finished) return;
        if (source.readyState === EventSource.CLOSED) {
          finished = true;
          stop();
          if (isStale()) return;
          set({ searching: false });
          get().notify("无法连接本地文件服务，请确认 REST 服务已启动");
        }
      };
    }, 200);
  },

  copySelection(mode) {
    const { selected } = get();
    if (selected.length === 0) return;

    const paths = [...selected];
    set({ clipboard: { mode, paths } });
    get().notify(mode === "cut" ? `已剪切 ${paths.length} 个项目` : `已复制 ${paths.length} 个项目`);

    // Mirror to the real Windows clipboard so the files can be pasted into
    // other programs (QQ, Explorer, Word). The internal clipboard above keeps
    // in-app paste fast and independent of the shell.
    clipboardWrites += 1;
    clipboardTouchedAt = Date.now();
    void api
      .clipboard(paths, mode === "cut")
      .catch((error) => {
        get().notify(`写入系统剪贴板失败：${errorMessage(error)}`);
      })
      .finally(() => {
        clipboardWrites = Math.max(0, clipboardWrites - 1);
        clipboardTouchedAt = Date.now();
      });
  },

  async syncClipboard() {
    if (clipboardWrites > 0) return;
    if (Date.now() - clipboardTouchedAt < 700) return;

    let external: { paths: string[]; cut: boolean };
    try {
      external = await api.readClipboard();
    } catch {
      return;
    }

    const current = get().clipboard;
    if (external.paths.length === 0) {
      // The clipboard now holds text or nothing; Ctrl+V should do nothing.
      if (current) set({ clipboard: null });
      return;
    }

    const mode: "copy" | "cut" = external.cut ? "cut" : "copy";
    const next = { mode, paths: external.paths };
    if (clipboardEquals(get().clipboard, next)) return;
    set({ clipboard: next });
  },

  async paste() {
    const target = get().path;
    if (!target) return;

    // The system clipboard is the source of truth: Explorer, QQ and our own
    // Ctrl+C all write it, and the helper answers in a few milliseconds. The
    // local mirror is only trusted while one of our own writes is in flight.
    let source = get().clipboard;
    if (clipboardWrites === 0) {
      const external = await api.readClipboard().catch(() => null);
      if (external) {
        const next: ClipboardState | null =
          external.paths.length > 0
            ? { mode: external.cut ? "cut" : "copy", paths: external.paths }
            : null;
        if (!clipboardEquals(get().clipboard, next)) set({ clipboard: next });
        source = next;
      }
    }

    if (!source || source.paths.length === 0) {
      get().notify("剪贴板里没有可粘贴的项目");
      return;
    }

    if (isArchivePath(target)) {
      await get().addToArchive(target, source.paths);
      return;
    }

    const platform = get().system?.platform ?? "win32";
    const kind: TransferKind = source.mode === "copy" ? "copy" : "move";
    let sources = [...source.paths];

    // A cut pasted back into its own folder should do nothing rather than
    // silently renaming the entry to "name (1)".
    if (kind === "move") {
      sources = sources.filter(
        (item) => !samePath(parentPath(item, platform) ?? "", target, platform),
      );
      if (sources.length === 0) {
        set({ clipboard: null });
        get().notify("项目已在该文件夹中");
        return;
      }
    }

    if (source.mode === "cut") set({ clipboard: null });
    await get().startTransfer(kind, sources, target);
  },

  async dropPaths(paths, target, kind = "move") {
    if (isArchivePath(target)) {
      await get().addToArchive(target, paths);
      return;
    }
    const platform = get().system?.platform ?? "win32";
    const current =
      get().layout === "1" ? get().path : get().paneActivePath || get().path;

    // Dropping something back where it already lives, or into its own subtree,
    // is a no-op that would otherwise spam the task list with failures.
    const filtered = paths.filter((item) => {
      if (samePath(item, target, platform)) return false;
      if (startsWithPath(target, item, platform)) return false;
      if (current && samePath(parentPath(item, platform) ?? "", target, platform)) {
        return false;
      }
      return true;
    });

    if (filtered.length === 0) return;
    await get().startTransfer(kind, filtered, target);
  },

  async startTransfer(kind, paths, target) {
    if (paths.length === 0) return;
    try {
      const { conflicts } = await api.conflicts(paths, target);
      if (conflicts.length > 0) {
        set({
          dialog: { kind: "conflict", action: kind, sources: paths, target, conflicts },
        });
        return;
      }
      await get().submitTransfer(kind, paths, target, "rename");
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  async submitTransfer(kind, paths, target, policy) {
    try {
      const task = await api.transfer(kind, paths, target, policy);
      set({
        activeTaskId: task.id,
        tasks: { ...get().tasks, [task.id]: task },
      });

      pendingTarget.set(task.id, target);
      pendingSources.set(task.id, [...paths]);
      watchTask(task.id, get);
      if (get().layout !== "1") refreshPanesSoon();

      const sources = [...paths];
      pendingUndo.set(task.id, {
        label:
          kind === "move"
            ? `移动 ${sources.length} 个项目`
            : `粘贴 ${sources.length} 个项目`,
        run: async () => {
          const created = get().tasks[task.id]?.created ?? [];
          if (created.length !== sources.length) {
            throw new Error("部分项目已被修改，无法自动撤销");
          }
          if (kind === "copy") {
            await api.remove(created);
            const assignments = removeTagPaths(
              get().tagAssignments,
              created,
            );
            if (assignments !== get().tagAssignments) {
              set({ tagAssignments: assignments });
              writeTagAssignments(assignments);
            }
            return;
          }
          const platform = get().system?.platform ?? "win32";
          for (let index = 0; index < created.length; index += 1) {
            const parent = parentPath(sources[index] as string, platform);
            if (parent) await api.move([created[index] as string], parent);
          }
          const assignments = remapTagPairs(
            get().tagAssignments,
            created,
            sources,
          );
          if (assignments !== get().tagAssignments) {
            set({ tagAssignments: assignments });
            writeTagAssignments(assignments);
          }
        },
      });
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  toggleOperations() {
    set({ operationsOpen: !get().operationsOpen });
  },

  async pauseTask(id) {
    try {
      await api.pauseTask(id);
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  async resumeTask(id) {
    try {
      await api.resumeTask(id);
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  async retryTask(id) {
    try {
      const task = await api.retryTask(id);
      set({
        tasks: { ...get().tasks, [task.id]: task },
        activeTaskId: task.id,
        operationsOpen: true,
      });
      watchTask(task.id, get);
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  async cancelTask(id) {
    try {
      await api.cancelTask(id);
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  clearFinishedTasks() {
    const tasks = { ...get().tasks };
    for (const [id, task] of Object.entries(tasks)) {
      if (task.status === "done" || task.status === "cancelled" || task.status === "failed") {
        delete tasks[id];
      }
    }
    set({ tasks });
  },

  applyTask(task) {
    // Speed = byte delta over time; smoothed so the number does not jump.
    const sample = taskSamples.get(task.id);
    const now = Date.now();
    const speeds = { ...get().taskSpeeds };

    if (typeof task.bytesDone === "number") {
      if (sample && now > sample.at) {
        const instant = ((task.bytesDone - sample.bytes) / (now - sample.at)) * 1000;
        if (instant >= 0 && Number.isFinite(instant)) {
          const previous = speeds[task.id] ?? instant;
          speeds[task.id] = previous * 0.6 + instant * 0.4;
        }
      }
      taskSamples.set(task.id, { at: now, bytes: task.bytesDone });
    }

    if (task.status === "done" || task.status === "failed" || task.status === "cancelled") {
      delete speeds[task.id];
      taskSamples.delete(task.id);
    }

    const tasks = { ...get().tasks, [task.id]: task };
    set({ tasks, taskSpeeds: speeds });

    if (
      task.status !== "done" &&
      task.status !== "failed" &&
      task.status !== "cancelled"
    ) {
      return;
    }

    if (get().activeTaskId === task.id) set({ activeTaskId: null });

    const undo = pendingUndo.get(task.id);
    pendingUndo.delete(task.id);
    const target = pendingTarget.get(task.id);
    pendingTarget.delete(task.id);
    const sources = pendingSources.get(task.id) ?? [];
    pendingSources.delete(task.id);

    if (task.status === "done") {
      if (
        sources.length > 0 &&
        task.created.length > 0 &&
        (task.kind === "move" || task.kind === "copy")
      ) {
        const assignments =
          task.kind === "move"
            ? remapTagPairs(get().tagAssignments, sources, task.created)
            : copyTagPairs(get().tagAssignments, sources, task.created);
        if (assignments !== get().tagAssignments) {
          set({ tagAssignments: assignments });
          writeTagAssignments(assignments);
        }
      }
      if (undo) get().pushUndo(undo);
      if (target && get().path === target && task.created.length > 0) {
        set({ selected: task.created, anchor: task.created[0] ?? null });
      }
      void get().refreshFromWatcher();
      get().notify(
        task.kind === "copy"
          ? `已复制 ${task.created.length} 个项目`
          : `已移动 ${task.created.length} 个项目`,
      );
      return;
    }

    if (task.status === "failed") {
      get().notify(`操作失败：${task.error ?? "未知错误"}`);
    } else {
      get().notify("已取消操作");
    }
  },

  /**
   * Incremental watcher update: stat only the names that actually changed and
   * splice them into the existing list. A 20k-entry folder then costs a dozen
   * stats per change instead of a full re-listing.
   */
  async patchEntries(names) {
    const target = get().path;
    if (!target || names.length === 0) return;

    // A burst (unzipping, npm install) is cheaper to absorb with one listing.
    if (names.length > 400) {
      await get().refreshFromWatcher();
      return;
    }

    const platform = get().system?.platform ?? "win32";
    const keyOf = (value: string) =>
      platform === "win32" ? value.toLowerCase() : value;

    try {
      const { entries: changed } = await api.entries(target, names);
      if (get().path !== target) return;

      const showHidden = get().showHidden;
      const byName = new Map(changed.map((entry) => [keyOf(entry.name), entry]));
      const previous = get().entries;
      const touched = new Set(names.map(keyOf));
      const next: EntryDto[] = [];

      for (const entry of previous) {
        const id = keyOf(entry.name);
        if (!touched.has(id)) {
          next.push(entry);
          continue;
        }
        const update = byName.get(id);
        if (update && (showHidden || !update.hidden)) next.push(update);
      }

      const known = new Set(previous.map((entry) => keyOf(entry.name)));
      for (const entry of changed) {
        const id = keyOf(entry.name);
        if (known.has(id)) continue;
        if (!showHidden && entry.hidden) continue;
        next.push(entry);
      }

      const alive = new Set(next.map((entry) => entry.path));
      // Keep the same array when nothing was removed: a fresh array with equal
      // contents would re-render every selection consumer on each watcher tick.
      const current = get().selected;
      const selected = current.every((item) => alive.has(item))
        ? current
        : current.filter((item) => alive.has(item));
      set({ entries: next, selected, anchor: selected[0] ?? null });
      void get().loadShellIcons(next);
    } catch {
      // Unknown endpoint or transient failure: fall back to a full listing.
      await get().refreshFromWatcher();
    }
  },

  /** Re-reads the current folder and patches only what actually changed. */
  async refreshFromWatcher() {
    const target = get().path;
    if (!target) return;

    try {
      const response = await api.list(target, get().showHidden);
      if (get().path !== target) return;

      const previous = new Map(get().entries.map((entry) => [entry.path, entry]));
      const next = response.entries;

      let changed = next.length !== get().entries.length;
      if (!changed) {
        for (const item of next) {
          const old = previous.get(item.path);
          if (!old || old.mtimeMs !== item.mtimeMs || old.size !== item.size) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) return;

      const alive = new Set(next.map((entry) => entry.path));
      const current = get().selected;
      const selected = current.every((item) => alive.has(item))
        ? current
        : current.filter((item) => alive.has(item));
      // Cached folder sizes go stale as soon as anything inside changes, so
      // forget the affected ones and let the visible rows measure again.
      const sizes = { ...get().folderSizes };
      for (const item of next) {
        if (item.kind === "directory") delete sizes[item.path];
      }
      for (const item of previous.values()) {
        if (!alive.has(item.path)) delete sizes[item.path];
      }
      set({ entries: next, selected, anchor: selected[0] ?? null, folderSizes: sizes });
      void get().loadShellIcons(next);
    } catch {
      // A folder that disappeared mid-refresh is handled by the next navigation.
    }
  },

  pushUndo(action) {
    set({ undoStack: [...get().undoStack.slice(-19), action] });
  },

  async undo() {
    const stack = get().undoStack;
    const action = stack[stack.length - 1];
    if (!action) {
      get().notify("没有可撤销的操作");
      return;
    }

    set({ undoStack: stack.slice(0, -1) });

    try {
      await action.run();
      await get().refreshFromWatcher();
      get().notify(`已撤销：${action.label}`);
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  openDialog(dialog) {
    set({ dialog });
  },

  closeDialog() {
    set({ dialog: null });
  },

  async createFolder(name) {
    const { path } = get();
    if (isArchivePath(path)) {
      get().notify("归档内容只读，请先解压到文件夹");
      return false;
    }
    try {
      const created = await api.mkdir(path, name);
      await get().reload();
      set({ selected: [created.path], anchor: created.path });
      get().notify("已新建文件夹");
      return true;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async createFile(name, content = "", template) {
    const { path } = get();
    if (isArchivePath(path)) {
      get().notify("归档内容只读，请先解压到文件夹");
      return false;
    }
    try {
      const created = template
        ? await api.newOfficeFile(path, name, template)
        : await api.newFile(path, name, content);
      await get().reload();
      set({ selected: [created.path], anchor: created.path });
      get().notify("已新建文件");
      return true;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async openTerminal(shell, targetPath) {
    const path = targetPath || get().path;
    if (!path || isArchivePath(path)) {
      get().notify("归档内不能打开终端");
      return;
    }
    try {
      await api.openTerminal(path, shell ?? powershellShell());
    } catch (error) {
      get().notify(errorMessage(error));
    }
  },

  beginRename(path) {
    set({ renamingPath: path });
  },

  cancelRename() {
    set({ renamingPath: null });
  },

  async renameTo(path, name) {
    const trimmed = name.trim();
    const previous = basename(path);
    if (!trimmed || trimmed === previous) {
      set({ renamingPath: null });
      return false;
    }
    if (isArchivePath(path)) {
      set({ renamingPath: null });
      get().notify("归档内容只读，请先解压到文件夹");
      return false;
    }

    try {
      const renamed = await api.rename(path, trimmed);
      const assignments = remapTagAssignments(
        get().tagAssignments,
        path,
        renamed.path,
      );
      if (assignments !== get().tagAssignments) {
        set({ tagAssignments: assignments });
        writeTagAssignments(assignments);
      }
      set({ renamingPath: null });
      await get().reload();
      set({ selected: [renamed.path], anchor: renamed.path });
      get().pushUndo({
        label: `重命名 “${previous}”`,
        run: async () => {
          await api.rename(renamed.path, previous);
          const back = remapTagAssignments(
            get().tagAssignments,
            renamed.path,
            path,
          );
          if (back !== get().tagAssignments) {
            set({ tagAssignments: back });
            writeTagAssignments(back);
          }
        },
      });
      get().notify("已重命名");
      return true;
    } catch (error) {
      // Keep the input open so the user can fix the name after closing the
      // error dialog.
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async renameEntry(name) {
    const { dialog } = get();
    if (dialog?.kind !== "rename") return false;
    if (isArchivePath(dialog.entry.path)) {
      get().notify("归档内容只读，请先解压到文件夹");
      return false;
    }

    try {
      const previous = dialog.entry;
      const renamed = await api.rename(previous.path, name);
      const assignments = remapTagAssignments(
        get().tagAssignments,
        previous.path,
        renamed.path,
      );
      if (assignments !== get().tagAssignments) {
        set({ tagAssignments: assignments });
        writeTagAssignments(assignments);
      }
      await get().reload();
      set({ selected: [renamed.path], anchor: renamed.path });
      get().pushUndo({
        label: `重命名 “${previous.name}”`,
        run: async () => {
          await api.rename(renamed.path, previous.name);
          const back = remapTagAssignments(
            get().tagAssignments,
            renamed.path,
            previous.path,
          );
          if (back !== get().tagAssignments) {
            set({ tagAssignments: back });
            writeTagAssignments(back);
          }
        },
      });
      get().notify("已重命名");
      return true;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async batchRename(items) {
    if (items.length === 0) return false;

    try {
      const { renamed } = await api.batchRename(items);
      const assignments = remapTagPairs(
        get().tagAssignments,
        renamed.map((item) => item.from),
        renamed.map((item) => item.to),
      );
      if (assignments !== get().tagAssignments) {
        set({ tagAssignments: assignments });
        writeTagAssignments(assignments);
      }
      await get().reload();
      const paths = renamed.map((item) => item.to);
      set({ selected: paths, anchor: paths[0] ?? null });
      if (renamed.length > 0) {
        get().pushUndo({
          label: `批量重命名 ${renamed.length} 项`,
          run: async () => {
            await api.batchRename(
              renamed.map((item) => ({
                path: item.to,
                name: basename(item.from),
              })),
            );
            const back = remapTagPairs(
              get().tagAssignments,
              renamed.map((item) => item.to),
              renamed.map((item) => item.from),
            );
            if (back !== get().tagAssignments) {
              set({ tagAssignments: back });
              writeTagAssignments(back);
            }
          },
        });
      }
      get().notify(`已重命名 ${renamed.length} 项`);
      return true;
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
      return false;
    }
  },

  async removePaths(paths, permanent = false) {
    if (paths.length === 0) return;
    if (paths.some((item) => isArchivePath(item))) {
      get().notify("归档内容只读，请先解压到文件夹");
      return;
    }

    // Permanent deletion cannot be undone, and the recycle bin still deserves
    // a second look when the user asked for one.
    if (permanent || get().confirmDelete) {
      set({ dialog: { kind: "confirm-remove", paths: [...paths], permanent } });
      return;
    }

    await get().performRemove(paths, false);
  },

  async performRemove(paths, permanent) {
    if (paths.length === 0) return;
    const state = get();
    const platform = state.system?.platform ?? "win32";
    const removingCurrent = paths.some((target) =>
      startsWithPath(state.path, target, platform),
    );

    try {
      let handled = false;
      if (isNativeShellAvailable()) {
        // The shell owns the recycle bin record, so deleting through it keeps
        // Explorer's own "还原" working for entries removed from here.
        try {
          handled = await shellDelete(paths, permanent);
        } catch {
          handled = false;
        }
      }
      if (!handled) {
        await api.remove(paths, permanent);
      }
      get().notify(
        permanent
          ? paths.length === 1
            ? "已永久删除 1 个项目"
            : `已永久删除 ${paths.length} 个项目`
          : paths.length === 1
            ? "已将 1 个项目移到废纸篓"
            : `已将 ${paths.length} 个项目移到废纸篓`,
      );

      if (!permanent) {
        const deleted = [...paths];
        get().pushUndo({
          label:
            deleted.length === 1
              ? `还原 “${basename(deleted[0])}”`
              : `还原 ${deleted.length} 个项目`,
          run: async () => {
            // The shell (or the service) owns the recycle record; find it by the
            // original path recorded when the item was deleted.
            const { items } = await api.recycle();
            const platform = get().system?.platform ?? "win32";
            const key = (value: string) =>
              platform === "win32" ? value.toLowerCase() : value;
            const wanted = new Set(deleted.map(key));
            const matches = items.filter((item) => wanted.has(key(item.originalPath)));
            if (matches.length === 0) {
              get().notify("这些项目已不在废纸篓中，无法撤销");
              return;
            }

            const { restored } = await api.restoreRecycle(
              matches.map((item) => item.id),
            );
            await get().reload();
            const restoredKeys = new Set(restored.map(key));
            const back = deleted.filter((item) => restoredKeys.has(key(item)));
            if (back.length > 0) {
              set({ selected: back, anchor: back[0] ?? null });
            }
            if (restored.length > 0) {
              get().notify(`已还原 ${restored.length} 个项目`);
            }
          },
        });
      }

      if (removingCurrent) {
        const fallback =
          parentPath(state.path, platform) ??
          state.specials.find((folder) => folder.id === "home")?.path ??
          state.system?.home;
        if (fallback) await get().navigate(fallback);
      } else {
        await get().reload();
      }
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  setContextMenu(menu) {
    const seq = (contextMenuSeq += 1);

    if (!menu) {
      set({ contextMenu: null, shellVerbs: [] });
      return;
    }

    // Verbs belong to one entry; never show the previous entry's list.
    if (!menu.entry || !isNativeShellAvailable()) {
      set({ contextMenu: menu, shellVerbs: [] });
      return;
    }

    const key = shellVerbKey(menu.entry);
    const cached = shellVerbCache.get(key);

    // Open immediately at the pointer. Shell verbs are fetched by COM and can
    // take hundreds of milliseconds; waiting for them made the menu feel like
    // it was lagging behind the cursor. They stream in a moment later.
    set({ contextMenu: menu, shellVerbs: cached ?? [] });
    if (cached) return;

    void listShellVerbs(menu.entry.path)
      .then((verbs) => {
        rememberShellVerbs(key, verbs);
        if (seq !== contextMenuSeq) return;
        set({ shellVerbs: verbs });
      })
      .catch(() => {
        // No verbs is a valid outcome; the menu is already on screen.
      });
  },

  setContextMenuPref(key, value) {
    const next = { ...get().contextMenuPrefs, [key]: value };
    set({ contextMenuPrefs: next });
    writeContextMenuPrefs(next);
  },

  toggleContextMenuItem(id) {
    const { hidden } = get().contextMenuPrefs;
    get().setContextMenuPref(
      "hidden",
      hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id],
    );
  },

  toggleShellVerb(label) {
    const { hiddenVerbs } = get().contextMenuPrefs;
    get().setContextMenuPref(
      "hiddenVerbs",
      hiddenVerbs.includes(label)
        ? hiddenVerbs.filter((item) => item !== label)
        : [...hiddenVerbs, label],
    );
  },

  resetContextMenuPrefs() {
    const next = { ...readContextMenuPrefs(), hidden: [], hiddenVerbs: [] };
    set({ contextMenuPrefs: next });
    writeContextMenuPrefs(next);
    get().notify("已恢复默认右键菜单");
  },

  async loadShellVerbs(path) {
    try {
      const verbs = await listShellVerbs(path);
      // Only apply if the menu still points at the same entry.
      if (get().contextMenu?.entry?.path === path) set({ shellVerbs: verbs });
    } catch {
      set({ shellVerbs: [] });
    }
  },

  async runShellVerb(path, id) {
    try {
      await invokeShellVerb(path, id);
      await get().refreshFromWatcher();
    } catch (error) {
      set({ dialog: { kind: "error", message: errorMessage(error) } });
    }
  },

  beginDrag() {
    if (get().dragging) return;
    set({ dragging: true, frozenEntries: get().entries, frozenPath: get().path });
  },

  setNativeDropPath(path) {
    set({ nativeDropPath: path });
  },

  endDrag() {
    if (!get().dragging) return;
    set({ dragging: false, frozenEntries: null, frozenPath: null });
  },

  async loadShellIcons(entries) {
    const known = get().shellIcons;
    const pending = entries.filter(
      (entry) =>
        entry.kind === "file" &&
        (SHELL_ICON_EXTENSIONS.has(entry.ext) ||
          entry.name.toLowerCase().endsWith(".appref-ms")) &&
        !(entry.path in known),
    );

    if (pending.length === 0) return;

    // IndexedDB first: a cached icon renders on the very first paint instead of
    // popping in after a PowerShell round-trip.
    const cached = await readCachedIcons(pending.map((entry) => entry.path));
    if (cached.size > 0) {
      const next = { ...get().shellIcons };
      let changed = false;
      for (const entry of pending) {
        const hit = cached.get(entry.path);
        if (hit && Math.round(hit.mtimeMs) === Math.round(entry.mtimeMs)) {
          next[entry.path] = hit.value;
          changed = true;
        }
      }
      if (changed) set({ shellIcons: capShellIcons(next) });
    }

    const missing = pending
      .filter((entry) => {
        const hit = cached.get(entry.path);
        return !hit || Math.round(hit.mtimeMs) !== Math.round(entry.mtimeMs);
      })
      .slice(0, 120);

    if (missing.length === 0) return;

    const mtimeByPath = new Map(
      missing.map((entry) => [entry.path, entry.mtimeMs] as const),
    );

    try {
      const { icons } = await api.icons(missing.map((entry) => entry.path), 128);
      const next = { ...get().shellIcons };
      const toCache: CachedShellIcon[] = [];
      let changed = false;

      for (const [target, value] of Object.entries(icons)) {
        if (!value) continue;
        next[target] = value;
        changed = true;
        toCache.push({
          path: target,
          mtimeMs: mtimeByPath.get(target) ?? 0,
          value,
          savedAt: Date.now(),
        });
      }

      if (changed) {
        set({ shellIcons: capShellIcons(next) });
        void writeCachedIcons(toCache);
      }
    } catch {
      // Fall back to the SF Symbol icon; the next navigation retries.
    }
  },

  notify(message) {
    const id = Date.now() + Math.random();
    set((state) => ({
      // Keep the stack short: three notices is already a crowd.
      toasts: [...state.toasts.slice(-2), { id, message }],
    }));
    setTimeout(() => {
      if (get().toasts.some((item) => item.id === id)) get().dismissToast(id);
    }, 2400);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
  },

  requestFolderSizes(paths) {
    const { folderSizes } = get();
    for (const target of paths) {
      if (!target) continue;
      if (
        folderSizes[target] ||
        inflightSizePaths.has(target) ||
        pendingSizePaths.has(target)
      ) {
        continue;
      }
      pendingSizePaths.add(target);
    }
    if (pendingSizePaths.size > 0) scheduleSizeFlush(set, get);
  },
}));

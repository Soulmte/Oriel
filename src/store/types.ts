import type {
  ConflictDto,
  EntryDto,
  SortDirection,
  SortKey,
  TransferKind,
  ViewMode,
} from "@oriel/shared";
import type { GroupKey } from "../lib/grouping";
import type { StoreApi } from "zustand";
import type { ExplorerRuntime } from "./runtime";
import type { NavigationSlice } from "./slices/navigationSlice";
import type { TabsSlice } from "./slices/tabsSlice";
import type { PreferencesSlice } from "./slices/preferencesSlice";
import type { RoutesSlice } from "./slices/routesSlice";
import type { DrivesSlice } from "./slices/drivesSlice";
import type { RecycleSlice } from "./slices/recycleSlice";
import type { TagsSlice } from "./slices/tagsSlice";
import type { SelectionSlice } from "./slices/selectionSlice";
import type { ArchivesSlice } from "./slices/archivesSlice";
import type { EntrySlice } from "./slices/entrySlice";
import type { SearchSlice } from "./slices/searchSlice";
import type { ClipboardSlice } from "./slices/clipboardSlice";
import type { TransferSlice } from "./slices/transferSlice";
import type { WatcherSlice } from "./slices/watcherSlice";
import type { FilesSlice } from "./slices/filesSlice";
import type { ContextMenuSlice } from "./slices/contextMenuSlice";
import type { DragSlice } from "./slices/dragSlice";
import type { MetadataSlice } from "./slices/metadataSlice";
import type { FeedbackSlice } from "./slices/feedbackSlice";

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
  | { kind: "confirm-close-tab"; tabId: string; tabIds?: string[]; message: string }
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

export interface ClipboardState {
  mode: "copy" | "cut";
  paths: string[];
}

export type ExplorerState =
  NavigationSlice &
  TabsSlice &
  PreferencesSlice &
  RoutesSlice &
  DrivesSlice &
  RecycleSlice &
  TagsSlice &
  SelectionSlice &
  ArchivesSlice &
  EntrySlice &
  SearchSlice &
  ClipboardSlice &
  TransferSlice &
  WatcherSlice &
  FilesSlice &
  ContextMenuSlice &
  DragSlice &
  MetadataSlice &
  FeedbackSlice;

export interface SliceContext {
  set: StoreApi<ExplorerState>["setState"];
  get: StoreApi<ExplorerState>["getState"];
  runtime: ExplorerRuntime;
}

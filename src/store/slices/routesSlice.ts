import { EMPTY_SEARCH_FILTERS } from "../../lib/searchFilters";
import type { Route, SliceContext } from "../types";

export interface RoutesSlice {
  route: Route;
  openHome: () => void;
  openRecycle: () => Promise<void>;
  closeRecycle: () => void;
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
}

export function createRoutesSlice({ set, get, runtime }: SliceContext): RoutesSlice {
  function openPage(route: Exclude<Route, "files">) {
    runtime.leaveFiles();
    set({
      route,
      loading: false,
      contextMenu: null,
      dialog: null,
      query: "",
      searchText: "",
      searchFilters: EMPTY_SEARCH_FILTERS,
      results: null,
      searching: false,
      searchScanned: 0,
      searchTimedOut: false,
      searchTruncated: false,
      searchScanCapped: false,
      searchLimitReached: false,
    });
  }

  function returnToFiles() {
    set({ route: "files" });
    const { layout, path, navigate } = get();
    if (!path && !get().loading) void get().init();
    else if (layout === "1" && path) void navigate(path, { history: "none" });
  }

  return {
    route: "files",
    openHome: () => openPage("home"),
    async openRecycle() {
      openPage("recycle");
      await get().loadRecycle();
    },
    closeRecycle: returnToFiles,
    openSettings: () => openPage("settings"),
    closeSettings: returnToFiles,
    openProcesses: () => openPage("processes"),
    closeProcesses: returnToFiles,
    openPorts: () => openPage("ports"),
    closePorts: returnToFiles,
    openCleanup: () => openPage("cleanup"),
    closeCleanup: returnToFiles,
    openDuplicates: () => openPage("duplicates"),
    closeDuplicates: returnToFiles,
    openImageBed: () => openPage("imagebed"),
    closeImageBed: returnToFiles,
    openUninstaller: () => openPage("uninstaller"),
    closeUninstaller: returnToFiles,
  };
}

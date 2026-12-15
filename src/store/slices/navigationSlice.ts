import type { EntryDto, SpecialFolderDto, SystemInfoDto } from "@oriel/shared";
import { api, ApiRequestError, errorMessage, waitForService } from "../../lib/api";
import { pruneCachedIcons } from "../../lib/iconCache";
import { restartService, takeStartupPaths } from "../../lib/system";
import { isSecondaryWindow, secondaryStartPath, secondaryStartSelect } from "../../lib/window";
import { paneBridge } from "../../lib/paneBridge";
import { folderViewFor } from "../../lib/folderViews";
import { refreshFolderStates } from "../../hooks/useFolderState";
import { EMPTY_SEARCH_FILTERS } from "../../lib/searchFilters";
import type { TabState, ExplorerState, SliceContext } from "../types";
import { readLastPath, saveLocation, readRecentFolders } from "../persistence";
import { shellVerbKey } from "../runtime";

export interface NavigationSlice {
  ready: boolean;
  system: SystemInfoDto | null;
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
  history: string[];
  historyIndex: number;
  /** Folders opened recently, newest first; shown on the start page. */
  recentFolders: string[];
  init: () => Promise<void>;
  navigate: (
    target: string,
    options?: { history?: "push" | "replace" | "none"; index?: number },
  ) => Promise<void>;
  /** Sidebar and other chrome: goes to the active pane while split. */
  go: (target: string) => void;
  goBack: () => void;
  goForward: () => void;
  goUp: () => void;
  reload: () => Promise<void>;
}

export function createNavigationSlice({ set, get, runtime }: SliceContext): NavigationSlice {
  function retryIfNeeded() {
    const state = get();
    if (!state.path && !state.loading && state.route === "files") void state.init();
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
    if (runtime.disposed || runtime.healthTimer) return;
    let failures = 0;
    let checking = false;

    runtime.healthTimer = setInterval(() => {
      if (checking) return;
      checking = true;
      void (async () => {
        try {
          await api.health();
          failures = 0;
          if (get().online !== true) set({ online: true });
          // The service answered but the first boot never finished (for example
          // the process came up after the 30 s window): finish initialisation.
          retryIfNeeded();
        } catch {
          failures += 1;
          if (get().online !== false) set({ online: false });

          if (failures >= 2) {
            try {
              await restartService();
              if (await waitForService(10_000)) {
                failures = 0;
                set({ online: true, error: null });
                retryIfNeeded();
              }
            } catch {
              // Browser build or a locked-down shell: keep reporting offline.
            }
          }
        } finally {
          checking = false;
        }
      })();
    }, 6000);
  }

  return {
    ready: false,

    system: null,

    specials: [],

    path: "",

    parent: null,

    entries: [],

    loading: false,

    error: null,

    online: null,

    history: [],

    historyIndex: -1,

    recentFolders: readRecentFolders(),

    async init() {
      if (runtime.disposed || runtime.initStarted) return;
      runtime.initStarted = true;
      let startupNavigation = runtime.navSeq;
      const superseded = () => {
        if (startupNavigation === runtime.navSeq) return false;
        if (!get().path && !get().loading) {
          runtime.initStarted = false;
          retryIfNeeded();
          return true;
        }
        set({ tabsReady: true });
        return true;
      };
      set({ loading: true, error: null });
      void pruneCachedIcons();

      // The installer boots the Node service from Rust while the webview paints,
      // so the very first request can arrive before the port is open. Waiting
      // here is what keeps a fresh install from showing “服务未连接” forever.
      if (!(await waitForService(30_000))) {
        runtime.initStarted = false;
        set({
          ready: true,
          loading: false,
          online: false,
          error: "本地服务启动失败，正在重试…",
        });
        setTimeout(retryIfNeeded, 4000);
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
        runtime.initAttempts = 0;

        const home = specials.find((folder) => folder.id === "home")?.path ?? system.home;
        // A secondary window is pinned to the folder it was opened at and never
        // restores (or overwrites) the main window's session.
        const secondary = isSecondaryWindow();
        const secondaryPath = secondary ? secondaryStartPath() : null;
        const secondarySelect = secondary ? secondaryStartSelect() : null;
        const saved = secondary ? null : readLastPath();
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

        if (superseded()) return;
        const openInitialFolder = async (target: string) => {
          const pending = get().navigate(target, { history: "replace" });
          startupNavigation = runtime.navSeq;
          await pending;
          return !superseded();
        };
        if (!(await openInitialFolder(initial))) return;
        if (!get().path && !(await openInitialFolder(home))) return;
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
        if (!get().path) runtime.initStarted = false;
        set({ tabsReady: true });
      } catch (error) {
        runtime.initStarted = false;
        set({
          ready: true,
          loading: false,
          error: errorMessage(error),
        });
        // A service that was still coming up (or restarting after an elevation)
        // must not leave the window empty for the rest of the session.
        runtime.initAttempts += 1;
        if (runtime.initAttempts <= 5) {
          setTimeout(retryIfNeeded, 2000 * runtime.initAttempts);
        }
      }
    },

    async navigate(target, options = {}) {
      if (runtime.disposed) return;
      // A drive root can arrive as "D:" from a shell hand-off or a stored
      // favourite; the service only accepts "D:\" as an absolute path.
      if (/^[a-zA-Z]:$/.test(target)) target = `${target}\\`;
      const historyMode = options.history ?? "push";
      const seq = (runtime.navSeq += 1);
      runtime.closeSearchStream();
      runtime.searchSeq += 1;
      runtime.tagSeq += 1;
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
        if (seq !== runtime.navSeq) return;

        const secondary = isSecondaryWindow();
        const recentFolders = [
          response.path,
          ...get().recentFolders.filter((item) => item !== response.path),
        ].slice(0, 12);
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
                    id: runtime.newTabId(),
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

        if (!secondary) saveLocation(response.path, recentFolders);
        void get().loadShellIcons(response.entries);
        runtime.monitor.connect();
        runtime.watcher.connect(response.path);

        // Warm the menu kinds the user is most likely to right-click next: the
        // folder plus one probe per distinct extension in view. Probing costs a
        // few hundred ms the first time, and a late arrival used to reflow an
        // open menu under the cursor.
        runtime.warmShellVerbs({ path: response.path, kind: "directory", ext: "" });
        const warmed = new Set<string>(["dir"]);
        let warmDelay = 120;
        for (const entry of response.entries) {
          if (entry.kind !== "file") continue;
          const key = shellVerbKey(entry);
          if (warmed.has(key)) continue;
          warmed.add(key);
          if (warmed.size > 6) break;
          window.setTimeout(() => runtime.warmShellVerbs(entry), warmDelay);
          warmDelay += 220;
        }
      } catch (error) {
        if (seq !== runtime.navSeq) return;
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
        runtime.initStarted = false;
        void get().init();
        return Promise.resolve();
      }
      // Sizes are measured lazily and cached for the session; an explicit
      // refresh has to forget them.
      set({ folderSizes: {} });
      // Recheck visible folders without flashing empty icons during the request.
      refreshFolderStates();
      // Callers that set a selection right after reloading (create, rename) need
      // the navigation to finish first; `navigate` clears the selection.
      return get().navigate(path, { history: "none" });
    },
  };
}

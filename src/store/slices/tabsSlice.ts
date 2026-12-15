import { api } from "../../lib/api";
import { parentPath, samePath } from "../../lib/format";
import type { TabState, SliceContext } from "../types";
import { readTabSession, TABS_KEY, PREF, readBoolean, writePreference } from "../persistence";

export interface TabsSlice {
  /** Open file-browser tabs; the first one is created by the first navigation. */
  tabs: TabState[];
  activeTabId: string;
  openTab: (path?: string) => Promise<void>;
  /** Opens an external target, reusing a tab already showing that folder. */
  openExternal: (path: string, select?: string | null) => Promise<void>;
  closeTab: (id: string, force?: boolean) => void;
  /** Confirm the entire group before removing any tabs. */
  closeTabs: (ids: string[], force?: boolean) => void;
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
}

export function createTabsSlice({ set, get, runtime }: SliceContext): TabsSlice {
  return {
    tabs: [],

    activeTabId: "",

    tabsReady: false,

    restoreTabs: readBoolean(PREF.restoreTabs, true),

    async openTab(path) {
      const state = get();
      const target = path ?? state.tabs.find(tab => tab.id === state.activeTabId)?.path ?? state.path;
      if (!target) return;

      // Snapshot the current tab before moving the shared navigation state.
      const tabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId && tab.path === state.path && !state.loading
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
        id: runtime.newTabId(),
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
          const seq = (runtime.tabSwitchSeq += 1);
          await get().navigate(target, { history: "none" });
          if (seq !== runtime.tabSwitchSeq) return;
        }
      } else {
        await get().openTab(target);
      }

      if (select && !get().loading && !get().error && samePath(get().path, target, platform)) {
        get().selectPath(select);
      }
    },

    closeTab(id, force = false) {
      get().closeTabs([id], force);
    },

    closeTabs(ids, force = false) {
      const state = get();
      const wanted = new Set(ids);
      const closing = state.tabs.filter(tab => wanted.has(tab.id));
      if (!closing.length) return;
      if (!force) {
        const platform = state.system?.platform ?? "win32";
        const matches = (path: string) => closing.some(tab => samePath(path, tab.path, platform));
        const busy = Object.values(state.tasks).some(task => {
          if (!["queued", "running", "paused"].includes(task.status)) return false;
          const request = runtime.transfers.requestFor(task.id);
          return request && (matches(request.target) || request.sources.some(source =>
            matches(source) || matches(parentPath(source, platform) ?? "")));
        });
        if (busy) {
          set({ dialog: {
            kind: "confirm-close-tab",
            tabId: closing[0].id,
            tabIds: closing.map(tab => tab.id),
            message: `有文件正在传输，关闭后仍会在操作中心继续。要关闭这 ${closing.length} 个标签页吗？`,
          } });
          return;
        }
      }
      const remaining = state.tabs.filter(tab => !wanted.has(tab.id));
      if (!remaining.length) {
        set({ tabs: [], activeTabId: "" });
        get().openHome();
        return;
      }
      set({ tabs: remaining });
      if (!wanted.has(state.activeTabId)) return;
      const index = state.tabs.findIndex(tab => tab.id === state.activeTabId);
      const next = state.tabs.slice(index + 1).find(tab => !wanted.has(tab.id)) ?? remaining[remaining.length - 1];
      void get().switchTab(next.id);
    },

    moveTab(id, toIndex) {
      const state = get();
      const from = state.tabs.findIndex((tab) => tab.id === id);
      if (from < 0 || from === toIndex) return;
      const next = [...state.tabs];
      const [tab] = next.splice(from, 1);
      if (!tab) return;
      const target = Math.max(0, Math.min(next.length, toIndex));
      next.splice(target, 0, tab);
      set({ tabs: next });
    },

    async restoreTabSession() {
      const saved = readTabSession();
      const paths = saved?.paths ?? [];
      if (paths.length === 0) return;

      const navigation = runtime.navSeq;
      const initialTabs = get().tabs;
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
      if (navigation !== runtime.navSeq || get().tabs !== initialTabs || !get().restoreTabs) return;
      const valid = checks.filter((path): path is string => Boolean(path));
      if (valid.length === 0) return;

      const state = get();
      const platform = state.system?.platform ?? "win32";
      const tabs: TabState[] = valid.map((path) => ({
        id: runtime.newTabId(),
        path,
        history: [path],
        historyIndex: 0,
        view: state.view,
        sortKey: state.sortKey,
        sortDir: state.sortDir,
        groupKey: state.groupKey,
        selected: [],
      }));
      const savedIndex = saved?.activeIndex ?? -1;
      const activeIndex = checks[savedIndex]
        ? checks.slice(0, savedIndex).filter(Boolean).length
        : Math.max(0, valid.findIndex(path => samePath(path, saved?.activePath ?? "", platform)));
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
        tab.id === state.activeTabId && tab.path === state.path && !state.loading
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

      const seq = (runtime.tabSwitchSeq += 1);
      const navigation = runtime.navSeq + 1;
      await get()
        .navigate(target.path, { history: "none" })
        .then(() => {
          if (seq !== runtime.tabSwitchSeq || navigation !== runtime.navSeq || get().error) return;
          // navigate() applied the folder's remembered presentation and cleared
          // the selection; the tab's own snapshot wins.
          const live = new Set(get().entries.map(entry => entry.path));
          const selected = target.selected.filter(path => live.has(path));
          set({
            view: target.view,
            sortKey: target.sortKey,
            sortDir: target.sortDir,
            groupKey: target.groupKey,
            selected,
            anchor: selected[0] ?? null,
          });
        });
    },
  };
}

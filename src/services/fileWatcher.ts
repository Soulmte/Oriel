import type { EntryDto } from "@oriel/shared";
import { api } from "../lib/api";
import type { SliceContext } from "../store/types";

export function createFileWatcher({ set, get, runtime }: SliceContext) {
  let fsSource: EventSource | null = null;


  let watchedPath = "";

  let watcherRefreshTimer: ReturnType<typeof setTimeout> | null = null;

  /** Names reported since the last flush; empty means "unknown, do a full read". */
  let watcherPendingNames: string[] = [];
  let fullRefresh = false;

  function disconnect() {
    fsSource?.close();
    fsSource = null;
    if (watcherRefreshTimer) clearTimeout(watcherRefreshTimer);
    watcherRefreshTimer = null;
    watcherPendingNames = [];
    fullRefresh = false;
  }

  function connectEvents(watch: string): void {
    if (typeof EventSource === "undefined") return;

    if (fsSource && watchedPath === watch) return;

    disconnect();
    watchedPath = watch;

    const source = new EventSource(api.eventsUrl(watch));
    fsSource = source;

    source.addEventListener("fs-change", (event) => {
      if (source !== fsSource) return;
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
      if (!names.length) fullRefresh = true;
      else watcherPendingNames.push(...names);

      if (watcherRefreshTimer) return;
      watcherRefreshTimer = setTimeout(() => {
        watcherRefreshTimer = null;
        const batch = fullRefresh ? [] : [...new Set(watcherPendingNames)];
        fullRefresh = false;
        watcherPendingNames = [];
        const state = get();
        if (batch.length > 0) void state.patchEntries(batch);
        else void state.refreshFromWatcher();
      }, 200);
    });
  }

  return {
    connect: connectEvents,
    disconnect,
    /**
     * Incremental watcher update: stat only the names that actually changed and
     * splice them into the existing list. A 20k-entry folder then costs a dozen
     * stats per change instead of a full re-listing.
     */
    async patchEntries(names: string[]) {
      const target = get().path;
      const seq = runtime.navSeq;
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
        if (seq !== runtime.navSeq || get().path !== target) return;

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
        if (runtime.navSeq === seq && get().path === target) await get().refreshFromWatcher();
      }
    },

    /** Re-reads the current folder and patches only what actually changed. */
    async refreshFromWatcher() {
      const target = get().path;
      const seq = runtime.navSeq;
      if (!target) return;

      try {
        const response = await api.list(target, get().showHidden);
        if (seq !== runtime.navSeq || get().path !== target) return;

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
  };
}

import type { EntryDto, SearchDoneEvent, SearchMatchEvent } from "@oriel/shared";
import { api } from "../lib/api";
import { SEARCH_RESULT_LIMIT } from "../lib/searchQuery";
import type { SliceContext } from "../store/types";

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

export function startSearchStream({ set, get, runtime }: SliceContext, trimmed: string) {
  const seq = runtime.searchSeq;
  runtime.searchTimer = setTimeout(() => {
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
    runtime.cancelPublish = () => clearTimeout(publishTimer);
    const publish = () => {
      if (publishTimer) return;
      publishTimer = setTimeout(() => {
        publishTimer = undefined;
        if (seq !== runtime.searchSeq || get().path !== pathAtStart) return;
        set({ results: mergeSearchResults(collected, pathCollected) });
      }, 80);
    };
    const source = new EventSource(
      api.searchStreamUrl(pathAtStart, trimmed, get().showHidden, get().searchScope),
    );
    runtime.searchSource = source;

    let finished = false;
    const isStale = () => seq !== runtime.searchSeq || get().path !== pathAtStart;
    const stop = () => {
      clearTimeout(publishTimer);
      source.close();
      if (runtime.searchSource === source) runtime.searchSource = null;
    };

    source.addEventListener("matches", (event) => {
      if (finished || isStale()) return;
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
      if (finished || isStale()) return;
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
}

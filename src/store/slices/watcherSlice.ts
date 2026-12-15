import type { SliceContext } from "../types";

export interface WatcherSlice {
  refreshFromWatcher: () => Promise<void>;
  /** Applies a watcher patch for just the names that changed. */
  patchEntries: (names: string[]) => Promise<void>;
}

export function createWatcherSlice({ runtime }: SliceContext): WatcherSlice {
  return {
    patchEntries: runtime.watcher.patchEntries,
    refreshFromWatcher: runtime.watcher.refreshFromWatcher,
  };
}

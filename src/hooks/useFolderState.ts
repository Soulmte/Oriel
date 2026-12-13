import { useEffect, useSyncExternalStore } from "react";
import { api } from "../lib/api";

/**
 * Batched "does this folder hold anything" lookup.
 *
 * Every visible folder would otherwise fire its own request; instead the paths
 * are collected for a moment and asked in one batch, and the answers are cached
 * for the session (a folder that gains files is re-listed anyway).
 */
const cache = new Map<string, boolean>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function notify(): void {
  for (const listener of listeners) listener();
}

function schedule(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flush();
  }, 120);
}

async function flush(): Promise<void> {
  const batch = [...pending].slice(0, 256);
  for (const path of batch) pending.delete(path);
  if (pending.size > 0) schedule();
  if (batch.length === 0) return;
  try {
    const { folders } = await api.folderStates(batch);
    for (const [path, hasContent] of Object.entries(folders)) {
      cache.set(path, hasContent);
    }
    notify();
  } catch {
    // A failed probe leaves the default folder icon; the next view retries.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Drops the cached answers; a refresh re-probes the visible folders. */
export function forgetFolderStates(): void {
  cache.clear();
}

/** `true` = has content, `false` = empty, `undefined` = still checking. */
export function useFolderHasContent(
  path: string,
  enabled: boolean,
): boolean | undefined {
  useEffect(() => {
    if (!enabled || cache.has(path)) return;
    pending.add(path);
    schedule();
  }, [path, enabled]);

  return useSyncExternalStore(subscribe, () => cache.get(path));
}

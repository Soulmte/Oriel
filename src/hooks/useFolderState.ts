import { useCallback, useSyncExternalStore } from "react";
import { api } from "../lib/api";

interface FolderState {
  hasContent: boolean;
  access?: "denied" | "custom";
}

const cache = new Map<string, FolderState>();
const pending = new Set<string>();
const subscribers = new Map<string, Set<() => void>>();
const inFlight = new Set<string>();
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function schedule() {
  if (timer || !pending.size) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flush();
  }, 120);
}

async function flush() {
  const batch = [...pending].slice(0, 256);
  for (const path of batch) {
    pending.delete(path);
    inFlight.add(path);
  }
  schedule();
  if (!batch.length) return;
  const request = generation;
  try {
    const { folders, access } = await api.folderStates(batch);
    if (request !== generation) {
      for (const path of batch) {
        if (subscribers.has(path) && !inFlight.has(path) && !cache.has(path)) pending.add(path);
      }
      schedule();
      return;
    }
    for (const path of batch) {
      if (typeof folders[path] !== "boolean" && !access?.[path]) continue;
      const hasContent = folders[path] === true;
      const previous = cache.get(path);
      if (previous?.hasContent === hasContent && previous.access === access?.[path]) continue;
      cache.set(path, { hasContent, access: access?.[path] });
      subscribers.get(path)?.forEach(notify => notify());
    }
  } catch {
    // A failed refresh must not turn known non-empty folders into empty ones.
  } finally {
    if (request === generation) batch.forEach(path => inFlight.delete(path));
  }
}

/** Keep visible results until their replacement arrives, even on repeated reloads. */
export function refreshFolderStates() {
  generation++;
  inFlight.clear();
  for (const path of cache.keys()) {
    if (!subscribers.has(path)) cache.delete(path);
  }
  for (const path of subscribers.keys()) pending.add(path);
  schedule();
}

export function useFolderState(path: string, enabled: boolean): FolderState | undefined {
  const subscribe = useCallback((notify: () => void) => {
    if (!enabled) return () => {};
    const listeners = subscribers.get(path) ?? new Set<() => void>();
    subscribers.set(path, listeners);
    listeners.add(notify);
    if (!cache.has(path) && !inFlight.has(path)) {
      pending.add(path);
      schedule();
    }
    return () => {
      listeners.delete(notify);
      if (!listeners.size) {
        subscribers.delete(path);
        pending.delete(path);
      }
    };
  }, [path, enabled]);
  return useSyncExternalStore(subscribe, () => enabled ? cache.get(path) : undefined);
}

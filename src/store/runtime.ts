import { isNativeShellAvailable, listShellVerbs } from "../lib/shell";
import type { ShellVerb } from "../lib/shell";
import type { SliceContext } from "./types";
import { createFileWatcher } from "../services/fileWatcher";
import { createTransferManager } from "../services/transferManager";
import { createTaskMonitor } from "../services/taskMonitor";

// Each store owns its request generations and non-reactive resources.
export class ExplorerRuntime {
  readonly watcher: ReturnType<typeof createFileWatcher>;
  readonly monitor: ReturnType<typeof createTaskMonitor>;
  cancelPublish?: () => void;
  disposed = false;

  constructor(set: SliceContext["set"], get: SliceContext["get"]) {
    this.watcher = createFileWatcher({ set, get, runtime: this });
    this.monitor = createTaskMonitor(get);
    this.transfers = createTransferManager({ set, get, runtime: this });
  }

  dispose() {
    this.disposed = true;
    this.leaveFiles();
    this.watcher.disconnect();
    this.monitor.dispose();
    clearInterval(this.healthTimer);
  }

  initStarted = false;
  /** Consecutive failed `init()` runs; cleared once the listing loads. */
  initAttempts = 0;
  searchTimer: ReturnType<typeof setTimeout> | undefined;
  /** The live search stream; closing it aborts the walk on the server. */
  searchSource: EventSource | null = null;
  /** Monotonic token: only the newest search may write its results. */
  searchSeq = 0;
  /** Periodic reachability probe; started once by `init`. */
  healthTimer: ReturnType<typeof setInterval> | undefined;
  /** Monotonic token: only the newest `navigate` may commit its response. */
  navSeq = 0;
  /** Guards the asynchronous global-tag lookup against a newer filter click. */
  tagSeq = 0;
  tabSeq = 0;
  /** Guards the async tail of `switchTab` against a second switch. */
  tabSwitchSeq = 0;
  readonly transfers: ReturnType<typeof createTransferManager>;
  readonly shellVerbCache = new Map<string, ShellVerb[]>();
  private readonly shellVerbWarming = new Set<string>();

  leaveFiles(): void {
    this.navSeq += 1;
    this.tabSwitchSeq += 1;
    this.closeSearchStream();
    this.searchSeq += 1;
  }

  closeSearchStream(): void {
    this.cancelPublish?.();
    this.cancelPublish = undefined;
    this.searchSource?.close();
    this.searchSource = null;
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = undefined;
    }
  }

  newTabId(): string {
    this.tabSeq += 1;
    return `tab-${Date.now().toString(36)}-${this.tabSeq}`;
  }

  /**
   * Background warm-up: probing a kind costs a few hundred milliseconds the first
   * time (the shell loads extensions), so the menu would otherwise appear late on
   * the very first right-click of every type.
   */
  warmShellVerbs(entry: {
    path: string;
    kind: string;
    ext: string;
  }): void {
    if (!isNativeShellAvailable()) return;
    const key = shellVerbKey(entry);
    if (this.shellVerbCache.has(key) || this.shellVerbWarming.has(key)) return;

    this.shellVerbWarming.add(key);
    void listShellVerbs(entry.path)
      .then((verbs) => this.rememberShellVerbs(key, verbs))
      .catch(() => undefined)
      .finally(() => this.shellVerbWarming.delete(key));
  }

  rememberShellVerbs(key: string, verbs: ShellVerb[]): void {
    if (this.shellVerbCache.size >= SHELL_VERB_CACHE_MAX) {
      const oldest = this.shellVerbCache.keys().next().value;
      if (oldest) this.shellVerbCache.delete(oldest);
    }
    this.shellVerbCache.set(key, verbs);
  }
}

const SHELL_VERB_CACHE_MAX = 40;

export function shellVerbKey(entry: { kind: string; ext: string }): string {
  return entry.kind === "directory" ? "dir" : `file:${entry.ext}`;
}

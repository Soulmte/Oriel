import type { ConflictPolicy, TaskProgressDto, TransferKind, TransferItemResult } from "@oriel/shared";
import { api, errorMessage } from "../lib/api";
import { basename, parentPath } from "../lib/format";
import { copyTagPairs, remapTagPairs, removeTagPaths } from "../lib/tags";
import type { SliceContext } from "../store/types";
import { terminal } from "./taskMonitor";

interface Request {
  sources: string[];
  target: string;
  policy: ConflictPolicy;
}

type Completed = TransferItemResult & { destination: string };

function completedItems(task: TaskProgressDto, request: Request): Completed[] {
  if (task.items) {
    return task.items.filter((item): item is Completed =>
      item.status === "completed" && Boolean(item.destination));
  }
  // Old services do not identify skipped sources. Never guess a partial mapping.
  if (task.status !== "done" || task.created.length !== request.sources.length) return [];
  return task.created.map((destination, index) => ({
    source: request.sources[index], destination, status: "completed", replaced: request.policy === "overwrite",
  }));
}

export function createTransferManager({ set, get, runtime }: SliceContext) {
  const requests = new Map<string, Request>();
  const retrying = new Set<string>();
  const monitor = runtime.monitor;

  function register(task: TaskProgressDto, request?: Request, open = false) {
    if (runtime.disposed) return;
    if (request) requests.set(task.id, request);
    const existing = get().tasks[task.id];
    if (open) set({ operationsOpen: true });
    // A fast transfer may have finished on the event stream before POST returned.
    if (existing && terminal(existing)) {
      if (request) commit(existing);
      return;
    }
    if (!terminal(task)) set({ activeTaskId: task.id });
    get().applyTask(task);
    monitor.connect();
  }

  function commit(task: TaskProgressDto) {
    const request = requests.get(task.id);
    if (!request) return;
    const completed = completedItems(task, request);
    if (task.status === "done") requests.delete(task.id);
    if (!completed.length) return;
    const sources = completed.map(item => item.source);
    const created = completed.map(item => item.destination);
    const move = task.kind === "move";
    const assign = move ? remapTagPairs : copyTagPairs;
    const tags = assign(get().tagAssignments, sources, created);
    if (tags !== get().tagAssignments) set({ tagAssignments: tags });
    if (get().path === request.target && get().layout === "1" && get().route === "files") {
      set({ selected: created, anchor: created[0] });
    }
    if (get().layout !== "1" && typeof window !== "undefined") {
      window.dispatchEvent(new Event("oriel:panes-refresh"));
    }
    if (completed.some(item => !item.snapshot || item.replaced || (move && basename(item.source) !== basename(item.destination)))) {
      const reason = "本次传输涉及替换、移动改名或缺少文件快照，无法自动撤销";
      get().pushUndo({ label: "不可撤销的传输", run: async () => { throw new Error(reason); } });
      get().notify(reason);
      return;
    }
    get().pushUndo({
      label: `${move ? "移动" : "粘贴"} ${created.length} 个项目`,
      async run() {
        for (const item of completed) {
          const before = item.snapshot;
          const now = await api.stat(item.destination);
          if (!before || before.kind !== now.kind || before.size !== now.size ||
              before.mtimeMs !== now.mtimeMs || before.birthtimeMs !== now.birthtimeMs) {
            throw new Error(`目标已变化，无法自动撤销 ${item.destination}`);
          }
        }
        if (!move) {
          await api.remove(created);
          set({ tagAssignments: removeTagPaths(get().tagAssignments, created) });
          return;
        }
        const platform = get().system?.platform ?? "win32";
        for (const item of completed) {
          const parent = parentPath(item.source, platform);
          if (!parent) throw new Error("无法确定原始文件夹");
          const { paths } = await api.move([item.destination], parent);
          set({ tagAssignments: remapTagPairs(get().tagAssignments, [item.destination], paths) });
        }
      },
    });
  }

  async function control(id: string, action: "pauseTask" | "resumeTask" | "cancelTask") {
    try {
      await api[action](id);
      monitor.schedule(id, 0);
    } catch (error) { get().notify(errorMessage(error)); }
  }

  return {
    commit,
    requestFor: (id: string) => requests.get(id),
    forget: (id: string) => requests.delete(id),
    pauseTask: (id: string) => control(id, "pauseTask"),
    resumeTask: (id: string) => control(id, "resumeTask"),
    cancelTask: (id: string) => control(id, "cancelTask"),
    async retryTask(id: string) {
      if (retrying.has(id)) return;
      retrying.add(id);
      try {
        const original = requests.get(id);
        const remaining = get().tasks[id]?.items?.filter(item =>
          ["failed", "pending", "cancelled"].includes(item.status)).map(item => item.source);
        const task = await api.retryTask(id);
        register(task, original && { ...original, sources: remaining ?? original.sources }, true);
      } catch (error) { get().notify(errorMessage(error)); }
      finally { retrying.delete(id); }
    },
    async submitTransfer(kind: TransferKind, paths: string[], target: string, policy: ConflictPolicy) {
      try {
        const sources = [...paths];
        register(await api.transfer(kind, sources, target, policy), { sources, target, policy });
      } catch (error) { set({ dialog: { kind: "error", message: errorMessage(error) } }); }
    },
    async downloadUpdate(urls: string[], name: string, size = 0, quiet = false) {
      try {
        const task = await api.downloadUpdate(urls, name, size);
        register(task, undefined, !quiet);
        return task.id;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return null;
      }
    },
  };
}

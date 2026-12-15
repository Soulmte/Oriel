import type { ConflictPolicy, TaskProgressDto, TransferKind } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import { terminal } from "../../services/taskMonitor";
import { isArchivePath } from "../../lib/archivePath";
import type { UndoAction, SliceContext } from "../types";

export interface TransferSlice {
  /** Ctrl+D: copies the selection next to itself with fresh names. */
  duplicateSelection: () => Promise<void>;
  /** Download a release asset and track it in the operations center. */
  downloadUpdate: (
    urls: string[],
    name: string,
    size?: number,
    quiet?: boolean,
  ) => Promise<string | null>;
  /** Background copy/move tasks keyed by id. */
  tasks: Record<string, TaskProgressDto>;
  activeTaskId: string | null;
  /** Byte-per-second per task, derived from successive progress events. */
  taskSpeeds: Record<string, number>;
  operationsOpen: boolean;
  toggleOperations: () => void;
  pauseTask: (id: string) => Promise<void>;
  resumeTask: (id: string) => Promise<void>;
  retryTask: (id: string) => Promise<void>;
  cancelTask: (id: string) => Promise<void>;
  clearFinishedTasks: () => void;
  undoStack: UndoAction[];
  undo: () => Promise<void>;
  pushUndo: (action: UndoAction) => void;
  startTransfer: (
    kind: TransferKind,
    paths: string[],
    target: string,
  ) => Promise<void>;
  submitTransfer: (
    kind: TransferKind,
    paths: string[],
    target: string,
    policy: ConflictPolicy,
  ) => Promise<void>;
  applyTask: (task: TaskProgressDto) => void;
}

export function createTransferSlice({ set, get, runtime }: SliceContext): TransferSlice {
  /** Byte/time samples used to derive transfer speed. */
  const taskSamples = new Map<string, { at: number; bytes: number }>();

  return {
    tasks: {},

    activeTaskId: null,

    taskSpeeds: {},

    operationsOpen: false,

    undoStack: [],

    async duplicateSelection() {
      const state = get();
      if (state.selected.length === 0 || !state.path) return;
      if (isArchivePath(state.path)) {
        state.notify("归档内容只读，请先解压到文件夹");
        return;
      }
      if (state.layout !== "1") return;
      // "rename" keeps both files instead of opening the conflict dialog.
      await get().submitTransfer("copy", [...state.selected], state.path, "rename");
    },

    downloadUpdate: runtime.transfers.downloadUpdate,

    async startTransfer(kind, paths, target) {
      if (paths.length === 0) return;
      try {
        const { conflicts } = await api.conflicts(paths, target);
        if (conflicts.length > 0) {
          set({
            dialog: { kind: "conflict", action: kind, sources: paths, target, conflicts },
          });
          return;
        }
        await get().submitTransfer(kind, paths, target, "rename");
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    submitTransfer: runtime.transfers.submitTransfer,

    toggleOperations() {
      set({ operationsOpen: !get().operationsOpen });
    },

    pauseTask: runtime.transfers.pauseTask,
    resumeTask: runtime.transfers.resumeTask,
    retryTask: runtime.transfers.retryTask,
    cancelTask: runtime.transfers.cancelTask,

    clearFinishedTasks() {
      const tasks = { ...get().tasks };
      for (const [id, task] of Object.entries(tasks)) {
        if (task.status === "done" || task.status === "cancelled" || task.status === "failed") {
          runtime.transfers.forget(id);
          delete tasks[id];
        }
      }
      set({ tasks });
    },

    applyTask(task) {
      if (!runtime.monitor.accept(task)) return;
      // Speed = byte delta over time; smoothed so the number does not jump.
      const sample = taskSamples.get(task.id);
      const now = Date.now();
      const speeds = { ...get().taskSpeeds };

      if (typeof task.bytesDone === "number") {
        if (sample && now > sample.at) {
          const instant = ((task.bytesDone - sample.bytes) / (now - sample.at)) * 1000;
          if (instant >= 0 && Number.isFinite(instant)) {
            const previous = speeds[task.id] ?? instant;
            speeds[task.id] = previous * 0.6 + instant * 0.4;
          }
        }
        taskSamples.set(task.id, { at: now, bytes: task.bytesDone });
      }

      if (task.status === "done" || task.status === "failed" || task.status === "cancelled") {
        delete speeds[task.id];
        taskSamples.delete(task.id);
      }

      const tasks = { ...get().tasks, [task.id]: task };
      set({ tasks, taskSpeeds: speeds });

      if (!terminal(task)) return;
      if (get().activeTaskId === task.id) set({ activeTaskId: null });
      runtime.transfers.commit(task);
      if (task.kind !== "download") void get().refreshFromWatcher();
      if (task.status === "failed") {
        get().notify(`操作失败：${task.error ?? "未知错误"}`);
      } else if (task.status === "cancelled") {
        get().notify(`已取消，完成 ${task.created.length} 项`);
      } else if (task.kind !== "download") {
        const skipped = task.items?.filter(item => item.status === "skipped").length ?? 0;
        const action = task.kind === "copy" ? "复制" : "移动";
        get().notify(`已${action} ${task.created.length} 个项目${skipped ? "，跳过 " + skipped + " 项" : ""}`);
      }
    },

    pushUndo(action) {
      set({ undoStack: [...get().undoStack.slice(-19), action] });
    },

    async undo() {
      const stack = get().undoStack;
      const action = stack[stack.length - 1];
      if (!action) {
        get().notify("没有可撤销的操作");
        return;
      }

      set({ undoStack: stack.slice(0, -1) });

      try {
        await action.run();
        await get().refreshFromWatcher();
        get().notify(`已撤销：${action.label}`);
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}

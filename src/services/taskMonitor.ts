import type { TaskProgressDto } from "@oriel/shared";
import { api, ApiRequestError } from "../lib/api";
import type { SliceContext } from "../store/types";

export function terminal(task: TaskProgressDto) {
  return task.status === "done" || task.status === "failed" || task.status === "cancelled";
}

export function createTaskMonitor(get: SliceContext["get"]) {
  let source: EventSource | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const finished = new Set<string>();

  function stop(id: string) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }

  // A new timer supersedes even a poll whose request is already in flight.
  function schedule(id: string, delay = 1200) {
    if (disposed || finished.has(id)) return;
    stop(id);
    const timer = setTimeout(async () => {
      const before = get().tasks[id];
      if (!before || terminal(before)) return stop(id);
      let next = 1200;
      try {
        const latest = await api.task(id);
        if (timers.get(id) !== timer) return;
        if (get().tasks[id] === before || terminal(latest)) get().applyTask(latest);
      } catch (error) {
        if (timers.get(id) !== timer) return;
        if (error instanceof ApiRequestError && error.status === 404) {
          get().applyTask({ ...before, status: "failed", error: "服务已无法查询此任务，请核对文件状态" });
        } else {
          next = Math.min(30000, Math.max(1200, delay * 2));
        }
      }
      if (timers.get(id) === timer) schedule(id, next);
    }, delay);
    timers.set(id, timer);
  }

  function accept(task: TaskProgressDto) {
    const old = get().tasks[task.id];
    if (disposed || finished.has(task.id) || (old && terminal(old))) return false;
    if (old && !terminal(task)) {
      if (task.done < old.done || (task.status === "queued" && old.status !== "queued")) return false;
      if (task.revision != null && old.revision != null && task.revision <= old.revision) return false;
      if (task.revision == null && old.status === task.status && old.done === task.done &&
          old.bytesDone === task.bytesDone && old.bytesTotal === task.bytesTotal && old.current === task.current) return false;
    }
    if (terminal(task)) {
      stop(task.id);
      finished.add(task.id);
      if (finished.size > 1024) finished.delete(finished.values().next().value!);
    } else if (!timers.has(task.id)) schedule(task.id);
    return true;
  }

  function connect() {
    if (disposed || source || typeof EventSource === "undefined") return;
    const stream = new EventSource(api.eventsUrl(""));
    source = stream;
    stream.addEventListener("task", event => {
      if (source !== stream) return;
      let task: TaskProgressDto;
      try { task = JSON.parse((event as MessageEvent).data); } catch { return; }
      if (task?.id && Array.isArray(task.created)) get().applyTask(task);
    });
    stream.onopen = () => {
      if (source !== stream) return;
      for (const task of Object.values(get().tasks)) if (!terminal(task)) schedule(task.id, 0);
    };
    stream.onerror = () => {
      // CONNECTING streams are retried by the browser itself.
      if (source !== stream || stream.readyState !== EventSource.CLOSED) return;
      source = undefined;
      clearTimeout(reconnect);
      reconnect = setTimeout(connect, 2000);
    };
  }

  function dispose() {
    disposed = true;
    source?.close();
    source = undefined;
    clearTimeout(reconnect);
    for (const id of timers.keys()) stop(id);
    finished.clear();
  }
  return { connect, accept, schedule, dispose };
}

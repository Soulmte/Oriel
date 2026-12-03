import { useEffect } from "react";
import { isTauri } from "../lib/window";
import { nativeDragPaths } from "../lib/nativeDrag";
import { startsWithPath } from "../lib/format";
import { useExplorer } from "../store/explorer";

const HOVER_DELAY = 600;

function driveOf(path: string): string {
  return /^[a-zA-Z]:/.test(path) ? path.slice(0, 2).toLowerCase() : "";
}

/**
 * Routes native (OS) drags onto the app's own drop targets.
 *
 * `onDragDropEvent` reports physical coordinates relative to the webview; the
 * element under the pointer decides the destination folder, falling back to the
 * listing that owns the canvas. Drops inside the window are handled here, so
 * the same code path serves internal moves and files dragged in from Explorer.
 */
export function useNativeDrop(): void {
  useEffect(() => {
    if (!isTauri()) return;

    let disposed = false;
    let unlisten: (() => void) | undefined;
    let hoverTimer: number | null = null;
    let hoverPath: string | null = null;
    let currentPaths: string[] = [];
    let highlighted: string | null = null;
    const keys = { ctrl: false, alt: false };

    const setHighlight = (path: string | null) => {
      if (highlighted === path) return;
      highlighted = path;
      useExplorer.getState().setNativeDropPath(path);
    };

    const clearHover = () => {
      if (hoverTimer !== null) {
        window.clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      hoverPath = null;
    };

    const resolveTarget = (position: { x: number; y: number }) => {
      const ratio = window.devicePixelRatio || 1;
      const element = document.elementFromPoint(
        position.x / ratio,
        position.y / ratio,
      ) as HTMLElement | null;
      const folder = element?.closest<HTMLElement>("[data-drop-path]");
      if (folder?.dataset.dropPath) {
        // Spring-load only folders shown inside a listing canvas, so hovering a
        // sidebar shortcut highlights it without navigating mid-drag.
        return {
          target: folder.dataset.dropPath,
          spring: Boolean(folder.closest("[data-drop-root]")),
        };
      }
      const root = element?.closest<HTMLElement>("[data-drop-root]");
      const state = useExplorer.getState();
      return {
        target: root?.dataset.dropRoot || state.path || null,
        spring: false,
      };
    };

    const scheduleHover = (target: string | null, spring: boolean) => {
      if (!spring || !target) return;
      const state = useExplorer.getState();
      // Split panes keep their own listing; only single view has one canvas.
      if (state.route !== "files" || state.layout !== "1") return;
      if (target === state.path || hoverPath === target) return;
      clearHover();
      hoverPath = target;
      const platform = state.system?.platform ?? "win32";
      if (currentPaths.some((path) => startsWithPath(target, path, platform))) {
        return;
      }
      hoverTimer = window.setTimeout(() => {
        hoverTimer = null;
        void useExplorer.getState().navigate(target);
      }, HOVER_DELAY);
    };

    const onKey = (event: KeyboardEvent) => {
      keys.ctrl = event.ctrlKey;
      keys.alt = event.altKey;
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);

    void (async () => {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      if (disposed) return;
      unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "leave") {
          currentPaths = [];
          clearHover();
          setHighlight(null);
          return;
        }

        if (payload.type === "enter") currentPaths = payload.paths;
        const { target, spring } = resolveTarget(payload.position);
        setHighlight(target);

        if (payload.type === "drop") {
          clearHover();
          setHighlight(null);
          const state = useExplorer.getState();
          const paths = payload.paths;
          currentPaths = [];
          if (paths.length === 0 || !target || state.route !== "files") return;

          const own = nativeDragPaths();
          const copy = keys.ctrl || keys.alt;
          let kind: "copy" | "move";
          if (own && paths.every((path) => own.includes(path))) {
            kind = copy ? "copy" : "move";
          } else {
            const source = driveOf(paths[0] ?? "");
            // Explorer's default: move within a volume, copy across volumes.
            kind = copy || !source || source !== driveOf(target) ? "copy" : "move";
          }
          void state.dropPaths(paths, target, kind);
          return;
        }

        scheduleHover(target, spring);
      });
    })();

    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      clearHover();
      useExplorer.getState().setNativeDropPath(null);
      unlisten?.();
    };
  }, []);
}

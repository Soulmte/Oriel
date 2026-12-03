import { Channel, invoke } from "@tauri-apps/api/core";
import { useCallback } from "react";
import { useExplorer } from "../store/explorer";
import { isTauri } from "./window";

/**
 * Native file drag (CF_HDROP) for the desktop build.
 *
 * The HTML5 drag API can only hand text/URI to the OS, which is why dragging a
 * file out of the window used to paste a path instead of the file. The Tauri
 * plugin runs the OLE drag loop, and drops back into the window arrive through
 * `onDragDropEvent` (see `useNativeDrop`).
 */
export function nativeDragAvailable(): boolean {
  return isTauri();
}

let activePaths: string[] | null = null;

/** Paths of the native drag in flight, or null. */
export function nativeDragPaths(): string[] | null {
  return activePaths;
}

/** A small rounded card with the first item's shell icon and a count badge. */
async function makeDragImage(paths: string[]): Promise<string> {
  const size = 112;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return "";

  context.beginPath();
  context.roundRect(4, 4, size - 8, size - 8, 14);
  context.fillStyle = "rgba(255,255,255,0.97)";
  context.shadowColor = "rgba(0,0,0,0.24)";
  context.shadowBlur = 10;
  context.shadowOffsetY = 3;
  context.fill();
  context.shadowColor = "transparent";

  const icon = useExplorer.getState().shellIcons[paths[0] ?? ""];
  if (icon) {
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = reject;
        element.src = icon;
      });
      const box = 62;
      const ratio = Math.min(box / image.width, box / image.height);
      const width = image.width * ratio;
      const height = image.height * ratio;
      const offset = paths.length > 1 ? 8 : 0;
      context.drawImage(
        image,
        (size - width) / 2,
        (size - height) / 2 - offset,
        width,
        height,
      );
    } catch {
      // Keep the plain card; the drag still carries the files.
    }
  }

  if (paths.length > 1) {
    const label = `${paths.length} 项`;
    context.font = "600 14px 'Segoe UI', sans-serif";
    const width = context.measureText(label).width + 16;
    context.beginPath();
    context.roundRect((size - width) / 2, size - 30, width, 20, 10);
    context.fillStyle = "#0a84ff";
    context.fill();
    context.fillStyle = "#ffffff";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, size / 2, size - 20);
  }

  return canvas.toDataURL("image/png");
}

/** Starts the OS drag loop; resolves when the drop/cancel finishes. */
export async function startFileDrag(paths: string[]): Promise<void> {
  if (!nativeDragAvailable() || paths.length === 0) return;
  activePaths = paths;
  try {
    const image = await makeDragImage(paths);
    const onEvent = new Channel<unknown>();
    onEvent.onmessage = () => {};
    await invoke("plugin:drag|start_drag", {
      item: paths,
      image,
      options: { mode: "copy" },
      onEvent,
    });
  } catch {
    useExplorer.getState().notify("拖拽启动失败，请稍后重试");
  } finally {
    // The drop event can arrive a tick after the command resolves.
    window.setTimeout(() => {
      if (activePaths === paths) activePaths = null;
    }, 400);
  }
}

/**
 * Pointer-based drag start: HTML5 drag cannot coexist with the native drop
 * handler on Windows, so a small pointer threshold replaces `draggable`.
 */
export function useNativeDrag(getPaths: () => string[], enabled = true) {
  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (!enabled || !nativeDragAvailable() || event.button !== 0) return;
      const startX = event.clientX;
      const startY = event.clientY;
      let settled = false;

      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
      };

      const move = (nativeEvent: PointerEvent) => {
        if (settled) return;
        if (
          Math.hypot(nativeEvent.clientX - startX, nativeEvent.clientY - startY) <
          6
        ) {
          return;
        }
        settled = true;
        cleanup();
        const paths = getPaths();
        if (paths.length > 0) void startFileDrag(paths);
      };

      const up = () => {
        settled = true;
        cleanup();
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    },
    [enabled, getPaths],
  );

  return { onPointerDown };
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * A secondary window is a second WebviewWindow opened from the running app.
 * It gets its own store, but must not read or write the main window's saved
 * last folder, recents or tab session.
 */
export function isSecondaryWindow(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("secondary") === "1";
}

/** Folder the secondary window was opened at, if any. */
export function secondaryStartPath(): string | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("path");
  return value?.trim() || null;
}

/** File the secondary window should select inside its starting folder. */
export function secondaryStartSelect(): string | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("select");
  return value?.trim() || null;
}

let windowSequence = 0;

/** Opens `path` (a folder) in a fresh, decorated-less Oriel window. */
export async function openWindowAt(
  path: string,
  select?: string,
): Promise<void> {
  if (!isTauri() || !path) return;
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  windowSequence += 1;
  const label = `secondary-${Date.now().toString(36)}-${windowSequence}`;
  const query = new URLSearchParams({ path, secondary: "1" });
  if (select) query.set("select", select);
  const window = new WebviewWindow(label, {
    url: `index.html?${query.toString()}`,
    title: "Oriel",
    width: 1120,
    height: 760,
    minWidth: 760,
    minHeight: 520,
    center: true,
    decorations: false,
    resizable: true,
    shadow: true,
    dragDropEnabled: true,
  });
  await new Promise<void>((resolve) => {
    void window.once("tauri://created", () => resolve());
    void window.once("tauri://error", () => resolve());
  });
}

async function currentWindow() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauri()) return;
  await (await currentWindow()).minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isTauri()) return;
  await (await currentWindow()).toggleMaximize();
}

export async function closeWindow(): Promise<void> {
  if (!isTauri()) return;
  await (await currentWindow()).close();
}

/**
 * Starts a native window drag. A maximized frame has to be restored first:
 * Windows ignores a drag on a maximized window, which is exactly the
 * "title bar does nothing" case.
 */
export async function startWindowDrag(): Promise<void> {
  if (!isTauri()) return;
  const window = await currentWindow();
  if (await window.isMaximized()) await window.unmaximize();
  await window.startDragging();
}

export async function isMaximized(): Promise<boolean> {
  if (!isTauri()) return false;
  return (await currentWindow()).isMaximized();
}

/** Reports the window's maximized state now and whenever it is resized. */
export async function onMaximizedChange(
  callback: (maximized: boolean) => void,
): Promise<() => void> {
  if (!isTauri()) {
    callback(false);
    return () => {};
  }
  const window = await currentWindow();
  callback(await window.isMaximized());
  return window.onResized(async () => {
    callback(await window.isMaximized());
  });
}

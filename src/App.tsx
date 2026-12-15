import { lazy, Suspense, useEffect } from "react";
import { useExplorer } from "./store/explorer";
import { isSecondaryWindow, isTauri, openWindowAt } from "./lib/window";
import type { StartupTarget } from "./lib/system";
import { useShortcuts } from "./hooks/useShortcuts";
import { useTabPersistence } from "./hooks/useTabPersistence";
import { useClipboardSync } from "./hooks/useClipboardSync";
import { useAppearanceEffects } from "./hooks/useAppearanceEffects";
import { useViewResize } from "./hooks/useViewResize";
import { useNativeDrop } from "./hooks/useNativeDrop";
import { AppProviders } from "./components/app/AppProviders";
import { TitleBar } from "./components/chrome/TitleBar";
import { Sidebar } from "./components/chrome/Sidebar";
import { Toolbar } from "./components/chrome/Toolbar";
import { ContentArea } from "./components/files/ContentArea";
import { PreviewPanel } from "./components/preview/PreviewPanel";
import { QuickLook } from "./components/preview/QuickLook";
import { StatusBar } from "./components/chrome/StatusBar";
import { ContextMenuLayer } from "./components/files/ContextMenuLayer";
import { Dialogs } from "./components/dialogs/Dialogs";
import { BatchRenameDialog } from "./components/dialogs/BatchRenameDialog";
import { ToastHost } from "./components/shared/ToastHost";
import { UpdatePopup } from "./components/dialogs/UpdatePopup";
import { HomePage } from "./components/pages/HomePage";
import { RecycleBin } from "./components/pages/RecycleBin";
import { OperationsPanel } from "./components/shared/OperationsPanel";
import { MultiPane } from "./components/files/multi/MultiPane";
import { SplitToolbar } from "./components/files/multi/SplitToolbar";

const SettingsPage = lazy(() => import("./components/settings/SettingsPage").then(m => ({ default: m.SettingsPage })));
const ProcessesPage = lazy(() => import("./components/tools/ProcessesPage").then(m => ({ default: m.ProcessesPage })));
const PortsPage = lazy(() => import("./components/tools/PortsPage").then(m => ({ default: m.PortsPage })));
const DiskCleanupPage = lazy(() => import("./components/tools/DiskCleanupPage").then(m => ({ default: m.DiskCleanupPage })));
const UninstallerPage = lazy(() => import("./components/tools/UninstallerPage").then(m => ({ default: m.UninstallerPage })));
const DuplicatesPage = lazy(() => import("./components/tools/DuplicatesPage").then(m => ({ default: m.DuplicatesPage })));
const ImageBedPage = lazy(() => import("./components/tools/ImageBedPage").then(m => ({ default: m.ImageBedPage })));

function ExplorerShell() {
  const init = useExplorer((state) => state.init);
  const route = useExplorer((state) => state.route);
  const layout = useExplorer((state) => state.layout);

  useEffect(() => {
    void init();
  }, [init]);

  // A second launch (desktop shortcut, folder handler) focuses the running
  // window in Rust; this event carries the folder that was passed in, plus the
  // file to select when the caller opened a document.
  useEffect(() => {
    if (!isTauri() || isSecondaryWindow()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const stop = await listen<StartupTarget>("oriel:open-path", (event) => {
        const target = event.payload;
        if (!target?.path?.trim()) return;
        const state = useExplorer.getState();
        // The user chose where an external “open with Oriel” lands. A window
        // is a separate scratch view; a tab joins the current window without
        // losing whatever the user was already browsing.
        if (state.externalOpenMode === "window") {
          void openWindowAt(target.path, target.select ?? undefined);
          return;
        }
        if (state.layout !== "1") state.setLayout("1");
        void state.openExternal(target.path, target.select ?? null);
      });
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea")) return;
      event.preventDefault();
    };
    window.addEventListener("contextmenu", handler);
    return () => window.removeEventListener("contextmenu", handler);
  }, []);

  useShortcuts();
  useTabPersistence();
  useClipboardSync();
  useAppearanceEffects();
  useViewResize();
  useNativeDrop();

  // USB sticks and phones come and go while the window is open. The native
  // device watcher (src-tauri/src/device_watch.rs) emits an event the moment
  // Windows reports the change; the slow interval is only a fallback for the
  // browser dev server, and focus catches anything missed while hidden.
  useEffect(() => {
    const refresh = () => void useExplorer.getState().loadDrives(true);
    const timer = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if (isTauri()) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const stop = await listen("oriel:drives-changed", refresh);
        if (disposed) stop();
        else unlisten = stop;
      });
    }
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      unlisten?.();
    };
  }, []);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-mac-bg text-mac-text">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main
          data-file-canvas={route === "files" ? "" : undefined}
          className="relative flex min-w-0 flex-1 flex-col bg-mac-canvas"
        >
          <Suspense fallback={<div role="status" className="m-auto text-sm text-mac-muted">正在加载…</div>}>
          {route === "home" ? (
            <HomePage />
          ) : route === "settings" ? (
            <SettingsPage />
          ) : route === "recycle" ? (
            <RecycleBin />
          ) : route === "processes" ? (
            <ProcessesPage />
          ) : route === "ports" ? (
            <PortsPage />
          ) : route === "cleanup" ? (
            <DiskCleanupPage />
          ) : route === "uninstaller" ? (
            <UninstallerPage />
          ) : route === "duplicates" ? (
            <DuplicatesPage />
          ) : route === "imagebed" ? (
            <ImageBedPage />
          ) : layout !== "1" ? (
            <>
              <SplitToolbar />
              <MultiPane />
            </>
          ) : (
            <>
              <Toolbar />
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <div className="flex min-w-0 flex-1">
                  <ContentArea />
                </div>
                <PreviewPanel />
              </div>
              <StatusBar />
            </>
          )}
          </Suspense>
        </main>
      </div>
      <OperationsPanel />
      <QuickLook />
      <ContextMenuLayer />
      <Dialogs />
      <BatchRenameDialog />
      <ToastHost />
      <UpdatePopup />
    </div>
  );
}

export default function App() {
  return (
    <AppProviders>
      <ExplorerShell />
    </AppProviders>
  );
}

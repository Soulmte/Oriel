import { useEffect } from "react";
import type { EntryDto } from "@oriel/shared";
import { useExplorer } from "../store/explorer";
import { EDIT_PATH_EVENT } from "../lib/pathEvents";
import { openWindowAt } from "../lib/window";

/** Finder-style type-ahead: printable keys accumulate for a moment. */
let typeAheadBuffer = "";
let typeAheadTimer: ReturnType<typeof setTimeout> | undefined;

function findEntry(entryPath: string | undefined): EntryDto | undefined {
  if (!entryPath) return undefined;
  const state = useExplorer.getState();
  return (
    state.entries.find((entry) => entry.path === entryPath) ??
    state.results?.find((entry) => entry.path === entryPath) ??
    state.tagResults?.find((entry) => entry.path === entryPath)
  );
}

export function useShortcuts() {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const state = useExplorer.getState();
      const element = event.target instanceof Element ? event.target : null;
      const typing = element?.closest(
        "input, textarea, select, [contenteditable='true']",
      );

      if (typing) {
        if (event.key === "Escape") {
          state.clearSearch();
          if (typing instanceof HTMLElement) typing.blur();
        }
        return;
      }

      // Let HeroUI collections and overlays handle their own keyboard
      // interactions instead of hijacking them for file actions.
      if (element?.closest("[role='listbox'], [role='menu'], [role='dialog']")) {
        return;
      }

      const key = event.key.toLowerCase();
      const ctrl = event.ctrlKey || event.metaKey;

      // Space is the Quick Look toggle; never let an IME's composition event
      // (or the auto-repeat of a held key) turn it into a second toggle.
      if (event.isComposing) return;

      // Toolbar and title-bar controls keep their own unmodified keys (Space,
      // Enter, arrows, type-ahead), but global Ctrl shortcuts must still work
      // after clicking a tab or a toolbar button.
      if (element?.closest("[data-toolbar], [data-titlebar]") && !ctrl) {
        return;
      }

      if (state.dialog) return;

      // A gallery slideshow runs fullscreen and handles its own keys (arrows,
      // Space, Escape). Do not let the file shortcuts act behind it.
      if (document.body.dataset.slideshow) return;

      // Quick Look's capture listener already consumed this key (it handles
      // Space and Escape itself while open). Acting again would toggle the
      // overlay straight back closed.
      if (state.quickLookOpen && event.defaultPrevented) return;

      if (ctrl && event.key === ",") {
        event.preventDefault();
        state.openSettings();
        return;
      }

      // The start page is a launcher, not a listing: none of the file
      // shortcuts should act on the folder behind it.
      if (state.route === "home") return;

      // Standalone tool pages only answer to Escape (back to the listing).
      if (state.route === "processes") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeProcesses();
        }
        return;
      }

      if (state.route === "ports") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closePorts();
        }
        return;
      }

      if (state.route === "cleanup") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeCleanup();
        }
        return;
      }

      if (state.route === "uninstaller") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeUninstaller();
        }
        return;
      }

      if (state.route === "duplicates") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeDuplicates();
        }
        return;
      }

      if (state.route === "imagebed") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeImageBed();
        }
        return;
      }

      // Split view owns its own selection, navigation and menus. Let the
      // focused pane handle the key; only global actions above still apply.
      if (state.layout !== "1") return;

      if (ctrl && key === "n" && !event.shiftKey) {
        event.preventDefault();
        if (state.path) void openWindowAt(state.path);
        return;
      }
      if (ctrl && key === "t") {
        event.preventDefault();
        void state.openTab();
        return;
      }
      if (ctrl && key === "w") {
        event.preventDefault();
        state.closeTab(state.activeTabId);
        return;
      }
      if (ctrl && event.key === "Tab") {
        event.preventDefault();
        const { tabs, activeTabId } = state;
        if (tabs.length < 2) return;
        const index = Math.max(0, tabs.findIndex((tab) => tab.id === activeTabId));
        const delta = event.shiftKey ? -1 : 1;
        const next = tabs[(index + delta + tabs.length) % tabs.length];
        if (next) state.switchTab(next.id);
        return;
      }

      if (ctrl && key === "f") {
        event.preventDefault();
        const input = document.querySelector<HTMLInputElement>("[data-search-input]");
        input?.focus();
        input?.select();
        return;
      }

      if (ctrl && key === "i") {
        event.preventDefault();
        const targets =
          state.selected.length > 0
            ? state.selected
            : state.path
              ? [state.path]
              : [];
        if (targets.length > 0) {
          state.openDialog({ kind: "properties", paths: targets });
        }
        return;
      }

      if (ctrl && event.key === "1") {
        event.preventDefault();
        state.setView("grid");
        return;
      }

      if (ctrl && event.key === "2") {
        event.preventDefault();
        state.setView("list");
        return;
      }

      if (state.route === "recycle") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeRecycle();
        }
        if (event.key === "F5") {
          event.preventDefault();
          void state.loadRecycle();
        }
        return;
      }

      if (state.route === "settings") {
        if (event.key === "Escape") {
          event.preventDefault();
          state.closeSettings();
        }
        return;
      }

      if (event.key === "Escape") {
        if (state.contextMenu) state.setContextMenu(null);
        else if (state.query) state.clearSearch();
        else if (state.quickLookOpen) state.setQuickLookOpen(false);
        else if (state.tagFilter.length > 0) state.clearTagFilter();
        else if (state.previewOpen) state.setPreviewOpen(false);
        else state.clearSelection();
        return;
      }

      if (event.code === "Space" || event.key === " ") {
        if (event.repeat) return;
        if (state.quickLookOpen) {
          event.preventDefault();
          state.setQuickLookOpen(false);
        } else if (state.selected.length > 0) {
          event.preventDefault();
          state.setQuickLookOpen(true);
        }
        return;
      }

      // Type-ahead selection: one printable character at a time.
      if (
        !ctrl &&
        !event.altKey &&
        !event.metaKey &&
        event.key.length === 1 &&
        event.key !== " "
      ) {
        event.preventDefault();
        typeAheadBuffer += event.key;
        if (typeAheadTimer) clearTimeout(typeAheadTimer);
        typeAheadTimer = setTimeout(() => {
          typeAheadBuffer = "";
        }, 700);
        state.selectByPrefix(typeAheadBuffer.toLowerCase());
        return;
      }

      if (ctrl && event.shiftKey && key === "n") {
        event.preventDefault();
        state.openDialog({ kind: "new-folder" });
        return;
      }

      if (ctrl && key === "a") {
        event.preventDefault();
        state.selectAll();
        return;
      }
      if (ctrl && key === "c") {
        event.preventDefault();
        state.copySelection("copy");
        return;
      }
      if (ctrl && key === "x") {
        event.preventDefault();
        state.copySelection("cut");
        return;
      }
      if (ctrl && key === "v") {
        event.preventDefault();
        void state.paste();
        return;
      }
      if (ctrl && key === "r") {
        event.preventDefault();
        state.reload();
        return;
      }
      if (ctrl && key === "h") {
        event.preventDefault();
        state.toggleHidden();
        return;
      }
      if (ctrl && event.key === "[") {
        event.preventDefault();
        state.goBack();
        return;
      }
      if (ctrl && event.key === "]") {
        event.preventDefault();
        state.goForward();
        return;
      }
      if (ctrl && key === "l") {
        event.preventDefault();
        window.dispatchEvent(new Event(EDIT_PATH_EVENT));
        return;
      }
      if (ctrl && event.shiftKey && key === "g") {
        event.preventDefault();
        window.dispatchEvent(new Event(EDIT_PATH_EVENT));
        return;
      }
      if (ctrl && key === "o") {
        const entry = findEntry(state.selected[0]);
        if (entry) {
          event.preventDefault();
          void state.openEntry(entry);
        }
        return;
      }
      if (ctrl && key === "d") {
        event.preventDefault();
        void state.duplicateSelection();
        return;
      }
      if (ctrl && key === "y") {
        event.preventDefault();
        if (state.quickLookOpen) state.setQuickLookOpen(false);
        else if (state.selected.length > 0) state.setQuickLookOpen(true);
        return;
      }
      if (ctrl && key === "z") {
        event.preventDefault();
        void state.undo();
        return;
      }

      if (event.key === "F2") {
        if (state.selected.length > 1) {
          event.preventDefault();
          state.openDialog({ kind: "batch-rename", paths: [...state.selected] });
          return;
        }
        const entry = findEntry(state.selected[0]);
        if (entry) {
          event.preventDefault();
          state.beginRename(entry.path);
        }
        return;
      }

      if (event.key === "F5") {
        event.preventDefault();
        state.reload();
        return;
      }

      if (event.key === "Delete") {
        if (state.selected.length > 0) {
          event.preventDefault();
          void state.removePaths(state.selected, event.shiftKey);
        }
        return;
      }

      if (event.key === "Enter") {
        const entry = findEntry(state.selected[0]);
        if (entry) {
          event.preventDefault();
          void state.openEntry(entry);
        }
        return;
      }

      if (event.key === "Backspace") {
        event.preventDefault();
        // The tag view is a library-wide query; going “up” from the folder
        // behind it would be a surprise. Leave the tag filter instead.
        if (state.tagFilter.length > 0) state.clearTagFilter();
        else state.goUp();
        return;
      }

      if (
        [
          "ArrowDown",
          "ArrowUp",
          "ArrowLeft",
          "ArrowRight",
          "Home",
          "End",
          "PageUp",
          "PageDown",
        ].includes(event.key)
      ) {
        event.preventDefault();
        const direction =
          event.key === "ArrowDown"
            ? "down"
            : event.key === "ArrowUp"
              ? "up"
              : event.key === "ArrowLeft"
                ? "left"
                : event.key === "ArrowRight"
                  ? "right"
                  : event.key === "Home"
                    ? "home"
                    : event.key === "End"
                      ? "end"
                      : event.key === "PageUp"
                        ? "pageup"
                        : "pagedown";
        state.moveCursor(direction, event.shiftKey);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}

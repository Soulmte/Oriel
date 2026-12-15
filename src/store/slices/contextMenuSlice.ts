import { errorMessage } from "../../lib/api";
import { invokeShellVerb, isNativeShellAvailable, listShellVerbs } from "../../lib/shell";
import type { ShellVerb } from "../../lib/shell";
import { readContextMenuPrefs, writeContextMenuPrefs } from "../../lib/contextMenuPrefs";
import type { ContextMenuPrefs } from "../../lib/contextMenuPrefs";
import type { ContextMenuState, SliceContext } from "../types";
import { shellVerbKey } from "../runtime";

export interface ContextMenuSlice {
  contextMenu: ContextMenuState | null;
  /** Which entries the context menu shows. */
  contextMenuPrefs: ContextMenuPrefs;
  /** Shell verbs discovered for the entry under the cursor. */
  shellVerbs: ShellVerb[];
  setContextMenuPref: <K extends keyof ContextMenuPrefs>(
    key: K,
    value: ContextMenuPrefs[K],
  ) => void;
  toggleContextMenuItem: (id: string) => void;
  toggleShellVerb: (label: string) => void;
  resetContextMenuPrefs: () => void;
  loadShellVerbs: (path: string) => Promise<void>;
  runShellVerb: (path: string, id: number) => Promise<void>;
  setContextMenu: (menu: ContextMenuState | null) => void;
}

export function createContextMenuSlice({ set, get, runtime }: SliceContext): ContextMenuSlice {
  let contextMenuSeq = 0;

  return {
    contextMenu: null,

    contextMenuPrefs: readContextMenuPrefs(),

    shellVerbs: [],

    setContextMenu(menu) {
      const seq = (contextMenuSeq += 1);

      if (!menu) {
        set({ contextMenu: null, shellVerbs: [] });
        return;
      }

      // Verbs belong to one entry; never show the previous entry's list.
      if (!menu.entry || !isNativeShellAvailable()) {
        set({ contextMenu: menu, shellVerbs: [] });
        return;
      }

      const key = shellVerbKey(menu.entry);
      const cached = runtime.shellVerbCache.get(key);

      // Open immediately at the pointer. Shell verbs are fetched by COM and can
      // take hundreds of milliseconds; waiting for them made the menu feel like
      // it was lagging behind the cursor. They stream in a moment later.
      set({ contextMenu: menu, shellVerbs: cached ?? [] });
      if (cached) return;

      void listShellVerbs(menu.entry.path)
        .then((verbs) => {
          runtime.rememberShellVerbs(key, verbs);
          if (seq !== contextMenuSeq) return;
          set({ shellVerbs: verbs });
        })
        .catch(() => {
          // No verbs is a valid outcome; the menu is already on screen.
        });
    },

    setContextMenuPref(key, value) {
      const next = { ...get().contextMenuPrefs, [key]: value };
      set({ contextMenuPrefs: next });
      writeContextMenuPrefs(next);
    },

    toggleContextMenuItem(id) {
      const { hidden } = get().contextMenuPrefs;
      get().setContextMenuPref(
        "hidden",
        hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id],
      );
    },

    toggleShellVerb(label) {
      const { hiddenVerbs } = get().contextMenuPrefs;
      get().setContextMenuPref(
        "hiddenVerbs",
        hiddenVerbs.includes(label)
          ? hiddenVerbs.filter((item) => item !== label)
          : [...hiddenVerbs, label],
      );
    },

    resetContextMenuPrefs() {
      const next = { ...readContextMenuPrefs(), hidden: [], hiddenVerbs: [] };
      set({ contextMenuPrefs: next });
      writeContextMenuPrefs(next);
      get().notify("已恢复默认右键菜单");
    },

    async loadShellVerbs(path) {
      try {
        const verbs = await listShellVerbs(path);
        // Only apply if the menu still points at the same entry.
        if (get().contextMenu?.entry?.path === path) set({ shellVerbs: verbs });
      } catch {
        set({ shellVerbs: [] });
      }
    },

    async runShellVerb(path, id) {
      try {
        await invokeShellVerb(path, id);
        await get().refreshFromWatcher();
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}

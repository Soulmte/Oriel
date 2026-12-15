import type { TransferKind } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import { parentPath, samePath, startsWithPath } from "../../lib/format";
import { isArchivePath } from "../../lib/archivePath";
import type { ClipboardState, SliceContext } from "../types";

export interface ClipboardSlice {
  clipboard: ClipboardState | null;
  copySelection: (mode: "copy" | "cut") => void;
  paste: () => Promise<void>;
  /** Mirrors the Windows clipboard into the in-app clipboard state. */
  syncClipboard: () => Promise<void>;
  /** Moves (or copies, with Ctrl held) dropped paths into `target`. */
  dropPaths: (paths: string[], target: string, kind?: TransferKind) => Promise<void>;
}

function clipboardEquals(
  a: ClipboardState | null,
  b: ClipboardState | null,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.mode === b.mode &&
    a.paths.length === b.paths.length &&
    a.paths.every((item, index) => item === b.paths[index])
  );
}

export function createClipboardSlice({ set, get }: SliceContext): ClipboardSlice {
  /**
   * While a write to the system clipboard is in flight it still holds the
   * previous owner's data, so the sync has to wait for it to land.
   */
  let clipboardWrites = 0;

  let clipboardTouchedAt = 0;

  return {
    clipboard: null,

    copySelection(mode) {
      const { selected } = get();
      if (selected.length === 0) return;

      const paths = [...selected];
      set({ clipboard: { mode, paths } });
      get().notify(mode === "cut" ? `已剪切 ${paths.length} 个项目` : `已复制 ${paths.length} 个项目`);

      // Mirror to the real Windows clipboard so the files can be pasted into
      // other programs (QQ, Explorer, Word). The internal clipboard above keeps
      // in-app paste fast and independent of the shell.
      clipboardWrites += 1;
      clipboardTouchedAt = Date.now();
      void api
        .clipboard(paths, mode === "cut")
        .catch((error) => {
          get().notify(`写入系统剪贴板失败：${errorMessage(error)}`);
        })
        .finally(() => {
          clipboardWrites = Math.max(0, clipboardWrites - 1);
          clipboardTouchedAt = Date.now();
        });
    },

    async syncClipboard() {
      if (clipboardWrites > 0) return;
      if (Date.now() - clipboardTouchedAt < 700) return;

      let external: { paths: string[]; cut: boolean };
      try {
        external = await api.readClipboard();
      } catch {
        return;
      }

      const current = get().clipboard;
      if (external.paths.length === 0) {
        // The clipboard now holds text or nothing; Ctrl+V should do nothing.
        if (current) set({ clipboard: null });
        return;
      }

      const mode: "copy" | "cut" = external.cut ? "cut" : "copy";
      const next = { mode, paths: external.paths };
      if (clipboardEquals(get().clipboard, next)) return;
      set({ clipboard: next });
    },

    async paste() {
      const target = get().path;
      if (!target) return;

      // The system clipboard is the source of truth: Explorer, QQ and our own
      // Ctrl+C all write it, and the helper answers in a few milliseconds. The
      // local mirror is only trusted while one of our own writes is in flight.
      let source = get().clipboard;
      if (clipboardWrites === 0) {
        const external = await api.readClipboard().catch(() => null);
        if (external) {
          const next: ClipboardState | null =
            external.paths.length > 0
              ? { mode: external.cut ? "cut" : "copy", paths: external.paths }
              : null;
          if (!clipboardEquals(get().clipboard, next)) set({ clipboard: next });
          source = next;
        }
      }

      if (!source || source.paths.length === 0) {
        get().notify("剪贴板里没有可粘贴的项目");
        return;
      }

      if (isArchivePath(target)) {
        await get().addToArchive(target, source.paths);
        return;
      }

      const platform = get().system?.platform ?? "win32";
      const kind: TransferKind = source.mode === "copy" ? "copy" : "move";
      let sources = [...source.paths];

      // A cut pasted back into its own folder should do nothing rather than
      // silently renaming the entry to "name (1)".
      if (kind === "move") {
        sources = sources.filter(
          (item) => !samePath(parentPath(item, platform) ?? "", target, platform),
        );
        if (sources.length === 0) {
          set({ clipboard: null });
          get().notify("项目已在该文件夹中");
          return;
        }
      }

      if (source.mode === "cut") set({ clipboard: null });
      await get().startTransfer(kind, sources, target);
    },

    async dropPaths(paths, target, kind = "move") {
      if (isArchivePath(target)) {
        await get().addToArchive(target, paths);
        return;
      }
      const platform = get().system?.platform ?? "win32";
      const current =
        get().layout === "1" ? get().path : get().paneActivePath || get().path;

      // Dropping something back where it already lives, or into its own subtree,
      // is a no-op that would otherwise spam the task list with failures.
      const filtered = paths.filter((item) => {
        if (samePath(item, target, platform)) return false;
        if (startsWithPath(target, item, platform)) return false;
        if (current && samePath(parentPath(item, platform) ?? "", target, platform)) {
          return false;
        }
        return true;
      });

      if (filtered.length === 0) return;
      await get().startTransfer(kind, filtered, target);
    },
  };
}

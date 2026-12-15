import { api, errorMessage } from "../../lib/api";
import { isNativeShellAvailable, shellDelete } from "../../lib/shell";
import { powershellShell } from "../../lib/terminal";
import type { TerminalShell } from "../../lib/terminal";
import { basename, parentPath, startsWithPath } from "../../lib/format";
import { isArchivePath } from "../../lib/archivePath";
import { remapTagAssignments, remapTagPairs } from "../../lib/tags";
import type { SliceContext } from "../types";

export interface FilesSlice {
  /** Path whose name is being edited inline, or null. */
  renamingPath: string | null;
  beginRename: (path: string) => void;
  cancelRename: () => void;
  /** Commits an inline rename; resolves false when the name is unchanged. */
  renameTo: (path: string, name: string) => Promise<boolean>;
  createFolder: (name: string) => Promise<boolean>;
  createFile: (
    name: string,
    content?: string,
    template?: "docx" | "xlsx" | "pptx",
  ) => Promise<boolean>;
  openTerminal: (shell?: TerminalShell, targetPath?: string) => Promise<void>;
  renameEntry: (name: string) => Promise<boolean>;
  /** Applies an already-previewed batch rename (paths + final names). */
  batchRename: (items: Array<{ path: string; name: string }>) => Promise<boolean>;
  removePaths: (paths: string[], permanent?: boolean) => Promise<void>;
  /** Performs the delete after the confirmation dialog was accepted. */
  performRemove: (paths: string[], permanent: boolean) => Promise<void>;
}

export function createFilesSlice({ set, get }: SliceContext): FilesSlice {
  return {
    renamingPath: null,

    async createFolder(name) {
      const { path } = get();
      if (isArchivePath(path)) {
        get().notify("归档内容只读，请先解压到文件夹");
        return false;
      }
      try {
        const created = await api.mkdir(path, name);
        await get().reload();
        set({ selected: [created.path], anchor: created.path });
        get().notify("已新建文件夹");
        return true;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async createFile(name, content = "", template) {
      const { path } = get();
      if (isArchivePath(path)) {
        get().notify("归档内容只读，请先解压到文件夹");
        return false;
      }
      try {
        const created = template
          ? await api.newOfficeFile(path, name, template)
          : await api.newFile(path, name, content);
        await get().reload();
        set({ selected: [created.path], anchor: created.path });
        get().notify("已新建文件");
        return true;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async openTerminal(shell, targetPath) {
      const path = targetPath || get().path;
      if (!path || isArchivePath(path)) {
        get().notify("归档内不能打开终端");
        return;
      }
      try {
        await api.openTerminal(path, shell ?? powershellShell());
      } catch (error) {
        get().notify(errorMessage(error));
      }
    },

    beginRename(path) {
      set({ renamingPath: path });
    },

    cancelRename() {
      set({ renamingPath: null });
    },

    async renameTo(path, name) {
      const trimmed = name.trim();
      const previous = basename(path);
      if (!trimmed || trimmed === previous) {
        set({ renamingPath: null });
        return false;
      }
      if (isArchivePath(path)) {
        set({ renamingPath: null });
        get().notify("归档内容只读，请先解压到文件夹");
        return false;
      }

      try {
        const renamed = await api.rename(path, trimmed);
        const assignments = remapTagAssignments(
          get().tagAssignments,
          path,
          renamed.path,
        );
        if (assignments !== get().tagAssignments) {
          set({ tagAssignments: assignments });
        }
        set({ renamingPath: null });
        await get().reload();
        set({ selected: [renamed.path], anchor: renamed.path });
        get().pushUndo({
          label: `重命名 “${previous}”`,
          run: async () => {
            await api.rename(renamed.path, previous);
            const back = remapTagAssignments(
              get().tagAssignments,
              renamed.path,
              path,
            );
            if (back !== get().tagAssignments) {
              set({ tagAssignments: back });
            }
          },
        });
        get().notify("已重命名");
        return true;
      } catch (error) {
        // Keep the input open so the user can fix the name after closing the
        // error dialog.
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async renameEntry(name) {
      const { dialog } = get();
      if (dialog?.kind !== "rename") return false;
      if (isArchivePath(dialog.entry.path)) {
        get().notify("归档内容只读，请先解压到文件夹");
        return false;
      }

      try {
        const previous = dialog.entry;
        const renamed = await api.rename(previous.path, name);
        const assignments = remapTagAssignments(
          get().tagAssignments,
          previous.path,
          renamed.path,
        );
        if (assignments !== get().tagAssignments) {
          set({ tagAssignments: assignments });
        }
        await get().reload();
        set({ selected: [renamed.path], anchor: renamed.path });
        get().pushUndo({
          label: `重命名 “${previous.name}”`,
          run: async () => {
            await api.rename(renamed.path, previous.name);
            const back = remapTagAssignments(
              get().tagAssignments,
              renamed.path,
              previous.path,
            );
            if (back !== get().tagAssignments) {
              set({ tagAssignments: back });
            }
          },
        });
        get().notify("已重命名");
        return true;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async batchRename(items) {
      if (items.length === 0) return false;

      try {
        const { renamed } = await api.batchRename(items);
        const assignments = remapTagPairs(
          get().tagAssignments,
          renamed.map((item) => item.from),
          renamed.map((item) => item.to),
        );
        if (assignments !== get().tagAssignments) {
          set({ tagAssignments: assignments });
        }
        await get().reload();
        const paths = renamed.map((item) => item.to);
        set({ selected: paths, anchor: paths[0] ?? null });
        if (renamed.length > 0) {
          get().pushUndo({
            label: `批量重命名 ${renamed.length} 项`,
            run: async () => {
              await api.batchRename(
                renamed.map((item) => ({
                  path: item.to,
                  name: basename(item.from),
                })),
              );
              const back = remapTagPairs(
                get().tagAssignments,
                renamed.map((item) => item.to),
                renamed.map((item) => item.from),
              );
              if (back !== get().tagAssignments) {
                set({ tagAssignments: back });
              }
            },
          });
        }
        get().notify(`已重命名 ${renamed.length} 项`);
        return true;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async removePaths(paths, permanent = false) {
      if (paths.length === 0) return;
      if (paths.some((item) => isArchivePath(item))) {
        get().notify("归档内容只读，请先解压到文件夹");
        return;
      }

      // Permanent deletion cannot be undone, and the recycle bin still deserves
      // a second look when the user asked for one.
      if (permanent || get().confirmDelete) {
        set({ dialog: { kind: "confirm-remove", paths: [...paths], permanent } });
        return;
      }

      await get().performRemove(paths, false);
    },

    async performRemove(paths, permanent) {
      if (paths.length === 0) return;
      const state = get();
      const platform = state.system?.platform ?? "win32";
      const removingCurrent = paths.some((target) =>
        startsWithPath(state.path, target, platform),
      );

      try {
        let handled = false;
        if (isNativeShellAvailable()) {
          // The shell owns the recycle bin record, so deleting through it keeps
          // Explorer's own "还原" working for entries removed from here.
          try {
            handled = await shellDelete(paths, permanent);
          } catch {
            handled = false;
          }
        }
        if (!handled) {
          await api.remove(paths, permanent);
        }
        get().notify(
          permanent
            ? paths.length === 1
              ? "已永久删除 1 个项目"
              : `已永久删除 ${paths.length} 个项目`
            : paths.length === 1
              ? "已将 1 个项目移到废纸篓"
              : `已将 ${paths.length} 个项目移到废纸篓`,
        );

        if (!permanent) {
          const deleted = [...paths];
          get().pushUndo({
            label:
              deleted.length === 1
                ? `还原 “${basename(deleted[0])}”`
                : `还原 ${deleted.length} 个项目`,
            run: async () => {
              // The shell (or the service) owns the recycle record; find it by the
              // original path recorded when the item was deleted.
              const { items } = await api.recycle();
              const platform = get().system?.platform ?? "win32";
              const key = (value: string) =>
                platform === "win32" ? value.toLowerCase() : value;
              const wanted = new Set(deleted.map(key));
              const matches = items.filter((item) => wanted.has(key(item.originalPath)));
              if (matches.length === 0) {
                get().notify("这些项目已不在废纸篓中，无法撤销");
                return;
              }

              const { restored } = await api.restoreRecycle(
                matches.map((item) => item.id),
              );
              await get().reload();
              const restoredKeys = new Set(restored.map(key));
              const back = deleted.filter((item) => restoredKeys.has(key(item)));
              if (back.length > 0) {
                set({ selected: back, anchor: back[0] ?? null });
              }
              if (restored.length > 0) {
                get().notify(`已还原 ${restored.length} 个项目`);
              }
            },
          });
        }

        if (removingCurrent) {
          const fallback =
            parentPath(state.path, platform) ??
            state.specials.find((folder) => folder.id === "home")?.path ??
            state.system?.home;
          if (fallback) await get().navigate(fallback);
        } else {
          await get().reload();
        }
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}

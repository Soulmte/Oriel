import { api, ApiRequestError, errorMessage } from "../../lib/api";
import { basename, parentPath } from "../../lib/format";
import { isArchivePath, parseArchivePath } from "../../lib/archivePath";
import type { SliceContext } from "../types";

export interface ArchivesSlice {
  /** Extract an archive entry / archive into a real folder next to it. */
  extractArchive: (target: string, mode: "here" | "folder") => Promise<void>;
  /** Opens the archive-format dialog for the current selection. */
  compressSelection: () => Promise<void>;
  createArchive: (
    paths: string[],
    target: string,
    name: string,
    options: {
      format: "zip" | "7z" | "tar" | "rar";
      password: string;
      encryptNames: boolean;
    },
  ) => Promise<boolean>;
  /** Remove entries addressed by virtual archive:// paths. */
  deleteArchiveEntries: (paths: string[]) => Promise<void>;
  /** Add real filesystem paths to the archive currently being browsed. */
  addToArchive: (target: string, sources: string[]) => Promise<void>;
  /** Retries the pending encrypted-archive add/delete with a password. */
  submitArchivePassword: (password: string) => Promise<string | null>;
}

export function createArchivesSlice({ set, get }: SliceContext): ArchivesSlice {
  return {
    async extractArchive(target, mode) {
      try {
        const { archive, inner } = parseArchivePath(target);
        const platform = get().system?.platform ?? "win32";
        const parent = parentPath(archive, platform) ?? archive;
        const stem = (basename(archive).replace(/\.[^.]+$/, "") || "解压").trim();
        const separator = platform === "win32" ? "\\" : "/";
        const destination =
          mode === "here" ? parent : `${parent}${separator}${stem}`;

        await api.extractArchive(target, destination, "skip");
        get().notify(`已解压到 ${destination}`);
        if (get().path && !isArchivePath(get().path)) await get().reload();
        else void get().refreshFromWatcher();
        void inner;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async compressSelection() {
      const { selected, path } = get();
      if (selected.length === 0) {
        get().notify("先选择要压缩的项目");
        return;
      }
      if (isArchivePath(path)) {
        get().notify("归档内容只读，请先解压到文件夹");
        return;
      }
      const stem = (
        basename(selected[0]).replace(/\.[^.]+$/, "") || "压缩文件"
      ).trim();
      set({
        dialog: {
          kind: "compress",
          paths: [...selected],
          target: path,
          defaultName: `${stem}.zip`,
        },
      });
    },

    async createArchive(paths, target, name, options) {
      try {
        const created = await api.createArchive(paths, target, name, options);
        await get().reload();
        set({ selected: [created.path], anchor: created.path });
        get().pushUndo({
          label: "创建压缩包",
          run: async () => {
            await api.remove([created.path]);
          },
        });
        get().notify("已创建压缩包");
        return true;
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return false;
      }
    },

    async deleteArchiveEntries(paths) {
      if (paths.length === 0) return;
      try {
        const { removed } = await api.archiveDelete(paths);
        await get().reload();
        set({ selected: [], anchor: null });
        get().notify(`已从压缩包删除 ${removed} 项`);
      } catch (error) {
        if (
          error instanceof ApiRequestError &&
          error.code === "ARCHIVE_PASSWORD_REQUIRED"
        ) {
          set({
            dialog: { kind: "archive-password", action: "delete", paths: [...paths] },
          });
          return;
        }
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async submitArchivePassword(password) {
      const dialog = get().dialog;
      if (!dialog || dialog.kind !== "archive-password") return null;
      try {
        if (dialog.action === "add") {
          const { added } = await api.archiveAdd(
            dialog.archive,
            dialog.paths,
            password,
          );
          await get().reload();
          get().notify(`已向压缩包添加 ${added} 项`);
        } else {
          const { removed } = await api.archiveDelete(dialog.paths, password);
          await get().reload();
          set({ selected: [], anchor: null });
          get().notify(`已从压缩包删除 ${removed} 项`);
        }
        set({ dialog: null });
        return null;
      } catch (error) {
        if (
          error instanceof ApiRequestError &&
          error.code === "ARCHIVE_PASSWORD_INCORRECT"
        ) {
          return "密码不正确，请重试";
        }
        set({ dialog: { kind: "error", message: errorMessage(error) } });
        return null;
      }
    },

    async addToArchive(target, sources) {
      const real = sources.filter((source) => !isArchivePath(source));
      if (real.length === 0) {
        get().notify("没有可添加的本地文件");
        return;
      }
      try {
        const { added } = await api.archiveAdd(target, real);
        await get().reload();
        get().notify(`已向压缩包添加 ${added} 项`);
      } catch (error) {
        if (
          error instanceof ApiRequestError &&
          error.code === "ARCHIVE_PASSWORD_REQUIRED"
        ) {
          set({
            dialog: {
              kind: "archive-password",
              action: "add",
              archive: target,
              paths: real,
            },
          });
          return;
        }
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}

import type { EntryDto } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import {
  imageMimeForPath,
  isImageBedConfigured,
  isImagePath,
  readImageBedConfig,
  readImageBedHistory,
  writeImageBedHistory,
} from "../../lib/imageBed";
import type { ImageBedRecord } from "../../lib/imageBed";
import { isSecondaryWindow } from "../../lib/window";
import { basename } from "../../lib/format";
import { buildArchivePath, isBrowsableArchive } from "../../lib/archivePath";
import type { SliceContext } from "../types";
import { RECENT_FILES_KEY, readRecentFiles } from "../persistence";

export interface EntrySlice {
  /** Uploads image files to the configured GitHub/Gitee image host. */
  publishToImageBed: (paths: string[]) => Promise<void>;
  /** Files opened through Oriel recently, newest first; shown on the start page. */
  recentFiles: EntryDto[];
  openEntry: (entry: EntryDto) => Promise<void>;
  reveal: (target: string) => Promise<void>;
  createShortcut: (path: string) => Promise<void>;
  setReadonly: (paths: string[], readonly: boolean) => Promise<void>;
  openWith: (path: string, handler?: string) => Promise<void>;
  share: (path: string) => Promise<void>;
  sendTo: (target: string, paths: string[]) => Promise<void>;
}

export function createEntrySlice({ set, get }: SliceContext): EntrySlice {
  return {
    recentFiles: readRecentFiles(),

    async openEntry(entry) {
      if (entry.kind === "directory") {
        await get().navigate(entry.path);
        return;
      }
      if (isBrowsableArchive(entry.ext)) {
        await get().navigate(buildArchivePath(entry.path, ""));
        return;
      }
      try {
        await api.openPath(entry.path);
        // The start page shows what was opened lately; a moved or deleted file
        // simply stops working when clicked, so this needs no invalidation.
        const recentFiles = [
          entry,
          ...get().recentFiles.filter((item) => item.path !== entry.path),
        ].slice(0, 8);
        set({ recentFiles });
        if (!isSecondaryWindow()) {
          try {
            localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(recentFiles));
          } catch {
            // Quota or private mode: keep the in-memory list only.
          }
        }
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async reveal(target) {
      try {
        await api.reveal(target);
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async createShortcut(path) {
      try {
        const created = await api.createShortcut(path);
        await get().reload();
        set({ selected: [created.path], anchor: created.path });
        get().notify("已创建快捷方式");
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async setReadonly(paths, readonly) {
      if (paths.length === 0) return;
      try {
        await api.setReadonly(paths, readonly);
        await get().reload();
        get().notify(
          readonly
            ? `已设为只读（${paths.length} 项）`
            : `已取消只读（${paths.length} 项）`,
        );
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async publishToImageBed(paths) {
      const images = paths.filter((path) => isImagePath(path));
      if (images.length === 0) {
        get().notify("选中的项目里没有图片");
        return;
      }
      const config = readImageBedConfig();
      if (!isImageBedConfigured(config)) {
        set({
          dialog: {
            kind: "error",
            message:
              "还没有配置图床。请打开 设置 → 图床，填写 GitHub 或 Gitee 仓库、分支和 Token 后再试。",
          },
        });
        return;
      }

      const updateProgress = (
        completed: number,
        failed: number,
        current: string,
      ) => {
        const dialog = get().dialog;
        if (dialog?.kind !== "imagebed-progress") return;
        set({ dialog: { ...dialog, completed, failed, current } });
      };

      set({
        dialog: {
          kind: "imagebed-progress",
          provider: config.provider,
          total: images.length,
          completed: 0,
          failed: 0,
          current: basename(images[0]),
        },
      });

      const items: Array<{ name: string; url: string }> = [];
      const records: ImageBedRecord[] = [];
      const errors: string[] = [];
      let copied = false;

      let completed = 0;
      for (const path of images) {
        const name = basename(path);
        updateProgress(completed, errors.length, name);
        try {
          const response = await fetch(api.downloadUrl(path));
          if (!response.ok) throw new Error(`读取图片失败（HTTP ${response.status}）`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          let binary = "";
          const chunk = 0x8000;
          for (let index = 0; index < bytes.length; index += chunk) {
            binary += String.fromCharCode(
              ...bytes.subarray(index, index + chunk),
            );
          }
          const result = await api.uploadImage({
            provider: config.provider,
            token: config.token,
            owner: config.owner,
            repo: config.repo,
            branch: config.branch,
            pathPrefix: config.pathPrefix,
            cdnBase: config.cdnBase,
            filename: name,
            mime: imageMimeForPath(path),
            contentBase64: btoa(binary),
          });
          items.push({ name, url: result.url });
          records.push({
            id: `${Date.now()}-${items.length}`,
            url: result.url,
            path: result.path,
            name,
            provider: config.provider,
            uploadedAt: Date.now(),
          });
        } catch (error) {
          errors.push(`${name}：${errorMessage(error)}`);
        }
        completed += 1;
        updateProgress(completed, errors.length, "");
      }

      if (records.length > 0) {
        writeImageBedHistory([...records, ...readImageBedHistory()].slice(0, 100));
        const text = items.map((item) => item.url).join("\n");
        void navigator.clipboard?.writeText(text).catch(() => undefined);
      }

      if (items.length > 0) {
        set({
          dialog: {
            kind: "imagebed-result",
            provider: config.provider,
            items,
            errors,
            copied,
          },
        });
        const result = errors.length > 0
          ? `已发布 ${items.length} 张，${errors.length} 张失败`
          : `已发布 ${items.length} 张图片`;
        get().notify(copied ? `${result}，链接已复制` : result);
      } else {
        set({
          dialog: {
            kind: "error",
            message: errors.join("\n") || "图片上传失败",
          },
        });
      }
    },

    async openWith(path, handler) {
      try {
        await api.openWith(path, handler);
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async share(path) {
      try {
        const result = await api.share(path);
        get().notify(
          result.verb === "properties"
            ? "系统没有提供共享入口，已打开属性"
            : "已打开共享",
        );
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },

    async sendTo(target, paths) {
      if (paths.length === 0) return;
      try {
        await api.sendTo(target, paths);
        get().notify(`已发送到 ${basename(target) || target}`);
      } catch (error) {
        set({ dialog: { kind: "error", message: errorMessage(error) } });
      }
    },
  };
}

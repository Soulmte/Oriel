import type { DirectorySizeDto, EntryDto } from "@oriel/shared";
import { api } from "../../lib/api";
import { readCachedIcons, writeCachedIcons } from "../../lib/iconCache";
import type { CachedShellIcon } from "../../lib/iconCache";
import type { ExplorerState, SliceContext } from "../types";

export interface MetadataSlice {
  shellIcons: Record<string, string>;
  /** Cached recursive folder sizes, keyed by path. */
  folderSizes: Record<string, DirectorySizeDto>;
  loadShellIcons: (entries: EntryDto[]) => Promise<void>;
  /** Queues folder sizes; calls inside one tick are batched into one request. */
  requestFolderSizes: (paths: string[]) => void;
}

/** In-memory shell icon entries kept per session before evicting the oldest. */
const MAX_SHELL_ICONS = 800;

function capShellIcons(map: Record<string, string>): Record<string, string> {
  const keys = Object.keys(map);
  if (keys.length <= MAX_SHELL_ICONS) return map;

  const trimmed = { ...map };
  for (const key of keys.slice(0, keys.length - MAX_SHELL_ICONS)) {
    delete trimmed[key];
  }
  return trimmed;
}

/**
 * Entries whose own Windows icon says more than a generic document glyph:
 * shortcuts and executables, plus Office/PDF/ebook documents.
 */
export const SHELL_ICON_EXTENSIONS = new Set([
  "lnk",
  "url",
  "exe",
  "msi",
  "msix",
  "msixbundle",
  "appx",
  "appref-ms",
  "bat",
  "cmd",
  "com",
  "scr",
  "ps1",
  "vbs",
  "jar",
  "dll",
  "ico",
  "doc",
  "docx",
  "docm",
  "dotx",
  "rtf",
  "odt",
  "xls",
  "xlsx",
  "xlsm",
  "csv",
  "ods",
  "ppt",
  "pptx",
  "pptm",
  "ppsx",
  "odp",
  "pdf",
  "epub",
  "mobi",
  "azw",
  "azw3",
  "fb2",
  "djvu",
  "zip",
  "rar",
]);

type SetState = (partial: Partial<ExplorerState>) => void;

type GetState = () => ExplorerState;

export function createMetadataSlice({ set, get }: SliceContext): MetadataSlice {
  /** Folder sizes requested in the same tick are coalesced into one batch. */
  const pendingSizePaths = new Set<string>();

  const inflightSizePaths = new Set<string>();

  let sizeFlushTimer: ReturnType<typeof setTimeout> | null = null;

  function scheduleSizeFlush(set: SetState, get: GetState): void {
    if (sizeFlushTimer) return;

    sizeFlushTimer = setTimeout(() => {
      sizeFlushTimer = null;

      const batch = [...pendingSizePaths].slice(0, 24);
      for (const target of batch) pendingSizePaths.delete(target);
      if (batch.length === 0) return;

      for (const target of batch) inflightSizePaths.add(target);

      void api
        .directorySizes(batch)
        .then(({ sizes }) => {
          const next = { ...get().folderSizes };
          for (const [target, value] of Object.entries(sizes)) next[target] = value;
          set({ folderSizes: next });
        })
        .catch(() => undefined)
        .finally(() => {
          for (const target of batch) inflightSizePaths.delete(target);
          if (pendingSizePaths.size > 0) scheduleSizeFlush(set, get);
        });
    }, 120);
  }

  return {
    shellIcons: {},

    folderSizes: {},

    async loadShellIcons(entries) {
      const known = get().shellIcons;
      const pending = entries.filter(
        (entry) =>
          entry.kind === "file" &&
          (SHELL_ICON_EXTENSIONS.has(entry.ext) ||
            entry.name.toLowerCase().endsWith(".appref-ms")) &&
          !(entry.path in known),
      );

      if (pending.length === 0) return;

      // IndexedDB first: a cached icon renders on the very first paint instead of
      // popping in after a PowerShell round-trip.
      const cached = await readCachedIcons(pending.map((entry) => entry.path));
      if (cached.size > 0) {
        const next = { ...get().shellIcons };
        let changed = false;
        for (const entry of pending) {
          const hit = cached.get(entry.path);
          if (hit && Math.round(hit.mtimeMs) === Math.round(entry.mtimeMs)) {
            next[entry.path] = hit.value;
            changed = true;
          }
        }
        if (changed) set({ shellIcons: capShellIcons(next) });
      }

      const missing = pending
        .filter((entry) => {
          const hit = cached.get(entry.path);
          return !hit || Math.round(hit.mtimeMs) !== Math.round(entry.mtimeMs);
        })
        .slice(0, 120);

      if (missing.length === 0) return;

      const mtimeByPath = new Map(
        missing.map((entry) => [entry.path, entry.mtimeMs] as const),
      );

      try {
        const { icons } = await api.icons(missing.map((entry) => entry.path), 128);
        const next = { ...get().shellIcons };
        const toCache: CachedShellIcon[] = [];
        let changed = false;

        for (const [target, value] of Object.entries(icons)) {
          if (!value) continue;
          next[target] = value;
          changed = true;
          toCache.push({
            path: target,
            mtimeMs: mtimeByPath.get(target) ?? 0,
            value,
            savedAt: Date.now(),
          });
        }

        if (changed) {
          set({ shellIcons: capShellIcons(next) });
          void writeCachedIcons(toCache);
        }
      } catch {
        // Fall back to the SF Symbol icon; the next navigation retries.
      }
    },

    requestFolderSizes(paths) {
      const { folderSizes } = get();
      for (const target of paths) {
        if (!target) continue;
        if (
          folderSizes[target] ||
          inflightSizePaths.has(target) ||
          pendingSizePaths.has(target)
        ) {
          continue;
        }
        pendingSizePaths.add(target);
      }
      if (pendingSizePaths.size > 0) scheduleSizeFlush(set, get);
    },
  };
}

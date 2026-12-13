import { useEffect, useMemo, useState } from "react";
import { Button, Modal, Spinner } from "@heroui/react";
import { SFArrowUpRightSquare, SFFolderFill } from "sf-symbols-lib/dualtone";
import { clsx } from "clsx";
import type { EntryDto, FileInfoDto } from "@oriel/shared";
import { api } from "../../lib/api";
import { useExplorer } from "../../store/explorer";
import {
  basename,
  fileKindLabel,
  formatBytes,
  formatDate,
  parentPath,
} from "../../lib/format";
import { FileIcon } from "../../lib/fileIcons";
import { PathRow } from "../chrome/PathRow";
import { isArchivePath } from "../../lib/archivePath";

const BODY = "px-5 pb-0 pt-2.5";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-4";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;

/** Label on the left, right-aligned value — the same rhythm as the info pane. */
function Row({
  label,
  value,
  mono,
  title,
}: {
  label: string;
  value: string;
  mono?: boolean;
  title?: string;
}) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <span className="shrink-0 pt-px text-[11px] text-mac-muted">{label}</span>
      <span
        className={clsx(
          "min-w-0 flex-1 select-text text-right text-[12px] leading-[17px] text-mac-text",
          mono ? "break-all font-mono text-[11px] leading-4" : "break-words",
        )}
        title={title ?? value}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Finder's "显示简介" panel. One entry shows its full metadata; a multi
 * selection collapses to count, total size and the shared parent folder.
 */
export function PropertiesPanel({
  paths,
  onClose,
}: {
  paths: string[];
  onClose: () => void;
}) {
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const tagResults = useExplorer((state) => state.tagResults);
  const reveal = useExplorer((state) => state.reveal);
  const openDialog = useExplorer((state) => state.openDialog);
  const requestFolderSizes = useExplorer((state) => state.requestFolderSizes);
  const dirSize = useExplorer((state) =>
    paths.length === 1 ? state.folderSizes[paths[0]] : undefined,
  );

  const [info, setInfo] = useState<FileInfoDto | null>(null);
  const [loading, setLoading] = useState(false);

  const single = paths.length === 1 ? paths[0] : null;

  useEffect(() => {
    if (!single) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void api
      .info(single)
      .then((value) => {
        if (!cancelled) setInfo(value);
      })
      .catch(() => {
        if (!cancelled) setInfo(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [single]);

  // Directories are measured by the same batched walker the info pane uses.
  const isDirectory = info?.kind === "directory";
  useEffect(() => {
    if (single && isDirectory) requestFolderSizes([single]);
  }, [single, isDirectory, requestFolderSizes]);

  // Multi-selection is aggregated from what the listing already knows, which
  // avoids one request per file for something like "select all".
  const known: EntryDto[] = useMemo(() => {
    if (single) return [];
    return paths
      .map(
        (path) =>
          entries.find((entry) => entry.path === path) ??
          results?.find((entry) => entry.path === path) ??
          tagResults?.find((entry) => entry.path === path),
      )
      .filter((entry): entry is EntryDto => Boolean(entry));
  }, [entries, paths, results, tagResults, single]);

  const multi = useMemo(() => {
    let files = 0;
    let dirs = 0;
    let bytes = 0;
    for (const entry of known) {
      if (entry.kind === "directory") dirs += 1;
      else {
        files += 1;
        bytes += entry.size;
      }
    }
    return { files, dirs, bytes, missing: paths.length - known.length };
  }, [known, paths.length]);

  const name = single ? basename(single) : `${paths.length} 个项目`;
  // The shared parent is only needed for a multi-selection; a single entry
  // shows its own full path, like Finder's Get Info.
  const sharedParent =
    single === null
      ? (() => {
          const parents = new Set(
            paths.map((path) => parentPath(path, platform) ?? ""),
          );
          return parents.size === 1 ? [...parents][0] || null : null;
        })()
      : null;

  const hidden = single ? /(^|\\|\/)\./.test(single) : false;

  const iconEntry: EntryDto | null = single
    ? {
        name: basename(single),
        path: single,
        kind: info?.kind === "directory" ? "directory" : "file",
        size: info?.size ?? 0,
        mtimeMs: info?.mtimeMs ?? 0,
        birthtimeMs: info?.birthtimeMs ?? 0,
        ext: basename(single).includes(".")
          ? basename(single).split(".").pop()!.toLowerCase()
          : "",
        hidden,
        readonly: info?.readonly ?? false,
        isLink: info?.isLink ?? false,
      }
    : null;

  const kind = iconEntry
    ? fileKindLabel(iconEntry)
    : `${multi.files} 个文件 · ${multi.dirs} 个文件夹`;

  const attributes = [
    info?.readonly ? "只读" : null,
    info?.isLink ? "符号链接" : null,
    info?.cloud === "cloud" ? "云端" : null,
    info?.cloud === "offline" ? "离线" : null,
    hidden ? "隐藏" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // A folder's size comes from the recursive walker, not from `stat`.
  const sizeText = single
    ? loading
      ? "…"
      : isDirectory
        ? dirSize
          ? `${formatBytes(dirSize.size)}${dirSize.partial ? "＋" : ""}`
          : "正在计算…"
        : formatBytes(info?.size ?? 0)
    : "";

  const sizeTitle =
    isDirectory && dirSize
      ? `${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹${
          dirSize.partial ? "（已达扫描上限）" : ""
        }`
      : undefined;

  return (
    <>
      <Modal.Header className="justify-start px-5 pb-0 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-[11px] bg-black/[0.04] ring-1 ring-inset ring-black/[0.04] dark:bg-white/[0.06] dark:ring-white/[0.05]">
            {iconEntry ? (
              <FileIcon entry={iconEntry} size={30} />
            ) : (
              <SFFolderFill size={28} className="text-[var(--folder-tint)]" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <Modal.Heading className="truncate text-left text-[14px] font-semibold leading-5 text-mac-text">
              {name}
            </Modal.Heading>
            <p className="mt-0.5 truncate text-[11.5px] text-mac-muted">
              {kind}
            </p>
          </div>
          {loading && <Spinner size="sm" className="shrink-0" />}
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
          {single ? (
            <>
              <Row label="大小" value={sizeText} title={sizeTitle} />
              {isDirectory && dirSize && (
                <Row
                  label="包含"
                  value={`${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹`}
                />
              )}
              {info?.image && (
                <Row
                  label="尺寸"
                  value={`${info.image.width} × ${info.image.height}${
                    info.image.format
                      ? ` · ${info.image.format.toUpperCase()}`
                      : ""
                  }`}
                />
              )}
              <PathRow value={single} copyText={single} copiedHint="已复制路径" />
              <Row
                label="创建"
                value={info ? formatDate(info.birthtimeMs) : "—"}
              />
              <Row label="修改" value={info ? formatDate(info.mtimeMs) : "—"} />
              {info?.atimeMs ? (
                <Row label="访问" value={formatDate(info.atimeMs)} />
              ) : null}
              {attributes && <Row label="属性" value={attributes} />}
              {!isArchivePath(single) && (
                <div className="flex items-center gap-3 py-1.5">
                  <span className="shrink-0 text-[11px] text-mac-muted">权限</span>
                  <span className="flex-1" />
                  <button
                    type="button"
                    onClick={() =>
                      openDialog({ kind: "permissions", path: single })
                    }
                    className="rounded-[4px] text-[11.5px] text-mac-blue transition-colors hover:underline"
                  >
                    所有者与权限…
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <Row
                label="总计"
                value={`${formatBytes(multi.bytes)}${
                  multi.dirs > 0 ? " · 不含文件夹" : ""
                }`}
                title="只累加文件大小，文件夹未递归计算"
              />
              <PathRow
                value={sharedParent ?? "多个位置"}
                copyText={sharedParent ?? paths.join("\n")}
                copiedHint={
                  sharedParent ? "已复制路径" : `已复制 ${paths.length} 个路径`
                }
              />
              <Row label="包含" value={`${paths.length} 个项目`} />
              {multi.missing > 0 && (
                <Row
                  label="说明"
                  value={`其中 ${multi.missing} 个条目不在当前列表中，未计入大小`}
                />
              )}
            </>
          )}
        </div>
      </Modal.Body>

      <Modal.Footer className={FOOTER}>
        {single && (
          <Button
            className={SECONDARY}
            onPress={() => {
              void reveal(single);
              onClose();
            }}
          >
            <SFArrowUpRightSquare size={13} />
            在资源管理器中显示
          </Button>
        )}
        <Button className={PRIMARY} onPress={onClose}>
          好
        </Button>
      </Modal.Footer>
    </>
  );
}

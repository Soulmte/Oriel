import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EntryDto, FileInfoDto } from "@oriel/shared";
import { clsx } from "clsx";
import {
  SFArrowDownRightAndArrowUpLeft,
  SFArrowUpLeftAndArrowDownRight,
  SFChevronRight,
  SFEye,
  SFFolderFill,
  SFXmark,
} from "sf-symbols-lib/dualtone";
import { PathRow } from "./PathRow";
import { useExplorer } from "../store/explorer";
import { FileIcon, thumbnailFor } from "../lib/fileIcons";
import { api } from "../lib/api";
import { buildArchivePath, isArchivePath, isBrowsableArchive } from "../lib/archivePath";
import {
  fileKindLabel,
  formatAgo,
  formatBytes,
  formatDate,
  parentPath,
} from "../lib/format";

/** Entries listed under 内容 / 归档内容. */
const CHILD_LIMIT = 10;
/** Icons shown in the multi-selection collage. */
const MULTI_ICON_LIMIT = 6;
/** Rows listed under 选中的项目. */
const MULTI_ROW_LIMIT = 12;
const ROW_BUTTON =
  "flex w-full items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-left text-[11.5px] text-mac-text " +
  "transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]";
const MIN_WIDTH = 220;
const MAX_WIDTH = 560;
const WIDTH_KEY = "oriel:pref-preview-width";

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

function readWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampWidth(raw) : 300;
  } catch {
    return 300;
  }
}

function InfoRow({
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
    <div className="flex items-start gap-2 py-1.5">
      <span className="shrink-0 pt-0.5 text-[11px] text-mac-muted">{label}</span>
      <span
        className={clsx(
          "min-w-0 flex-1 select-text break-words text-right text-[12px] text-mac-text",
          mono && "font-mono text-[11px]",
        )}
        title={title ?? value}
      >
        {value}
      </span>
    </div>
  );
}

/** Section heading shared by 内容, 归档内容 and 选中的项目. */
function SectionTitle({ label, hint }: { label: string; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline gap-1">
      <span className="text-[11px] font-medium text-mac-muted">{label}</span>
      {hint && (
        <span className="text-[10.5px] text-mac-muted/70">{hint}</span>
      )}
    </div>
  );
}

/**
 * Right-edge inspector: metadata, folder contents and multi-selection totals.
 * The actual file preview lives in the Quick Look overlay (`QuickLook`), which
 * Space opens on top of the listing.
 */
export function PreviewPanel() {
  const open = useExplorer((state) => state.previewOpen);
  const selected = useExplorer((state) => state.selected);
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const query = useExplorer((state) => state.query);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const setPreviewOpen = useExplorer((state) => state.setPreviewOpen);
  const setQuickLookOpen = useExplorer((state) => state.setQuickLookOpen);
  const openEntry = useExplorer((state) => state.openEntry);
  const navigate = useExplorer((state) => state.navigate);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const shellIcons = useExplorer((state) => state.shellIcons);
  const requestFolderSizes = useExplorer((state) => state.requestFolderSizes);

  const [width, setWidth] = useState(readWidth);
  const wide = width >= 500;
  const toggleWide = useCallback(() => {
    const next = clampWidth(wide ? 300 : MAX_WIDTH);
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // Persisting is best effort.
    }
  }, [wide]);
  const layoutEpoch = useExplorer((state) => state.layoutEpoch);
  const widthRef = useRef(width);
  widthRef.current = width;
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const [info, setInfo] = useState<FileInfoDto | null>(null);
  const [children, setChildren] = useState<EntryDto[] | null>(null);
  const [childCount, setChildCount] = useState(0);
  /** 256 px shell icon for the header; the listing only caches 64 px. */
  const [previewIcon, setPreviewIcon] = useState<string | null>(null);

  const sourceEntries = useMemo(
    () => (query.trim() && results ? results : entries),
    [entries, results, query],
  );

  const selectedEntries = useMemo(() => {
    if (selected.length <= 1) return [];
    const byPath = new Map<string, EntryDto>();
    for (const item of sourceEntries) byPath.set(item.path, item);
    return selected
      .map((path) => byPath.get(path))
      .filter((item): item is EntryDto => Boolean(item));
  }, [selected, sourceEntries]);

  const entry = useMemo<EntryDto | null>(() => {
    if (selected.length === 0) return null;
    const last = selected[selected.length - 1];
    return sourceEntries.find((item) => item.path === last) ?? null;
  }, [selected, sourceEntries]);

  const isMulti = selected.length > 1;

  const entryPath = entry?.path ?? "";
  const shellIcon = entry ? shellIcons[entry.path] : undefined;
  const entryExt = entry?.ext ?? "";
  const isDirectory = entry?.kind === "directory";

  const dirSize = useExplorer((state) =>
    entryPath ? state.folderSizes[entryPath] : undefined,
  );

  /** Viewing an entry that lives inside an archive virtual path. */
  const archiveNode = isArchivePath(entryPath);
  /** A real archive file selected in the listing. */
  const archiveFile =
    Boolean(entry) && !isDirectory && !archiveNode && isBrowsableArchive(entryExt);
  /** Both of these can be listed, but their children may not open like real files. */
  const virtualTree = archiveNode || archiveFile;
  const listable = isDirectory || archiveFile;

  // The listing caches 64 px shell icons; request 256 px for the one item on
  // screen so executable artwork stays sharp in the header.
  useEffect(() => {
    setPreviewIcon(null);
    if (!open || !entryPath || !shellIcon) return;
    let cancelled = false;
    api
      .icons([entryPath], 256)
      .then((result) => {
        if (!cancelled) setPreviewIcon(result.icons[entryPath] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, entryPath, shellIcon]);

  // "重置布局" in the settings bumps this counter.
  useEffect(() => {
    if (layoutEpoch === 0) return;
    setWidth(clampWidth(300));
    try {
      localStorage.setItem(WIDTH_KEY, "300");
    } catch {
      // Ignore.
    }
  }, [layoutEpoch]);

  useEffect(() => {
    setInfo(null);
    if (!open || !entryPath) return;
    let cancelled = false;
    api
      .info(entryPath)
      .then((response) => {
        if (!cancelled) setInfo(response);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, entryPath]);

  // Recursive folder size comes from the shared cache so the list view and the
  // panel never walk the same folder twice.
  useEffect(() => {
    if (open && entryPath && isDirectory) requestFolderSizes([entryPath]);
  }, [open, entryPath, isDirectory, requestFolderSizes]);

  // A folder's first few entries (or an archive's), so the panel shows what is
  // inside instead of just an icon. A real .zip has to be addressed through its
  // archive:// virtual root; the raw file path lists the file itself.
  useEffect(() => {
    setChildren(null);
    setChildCount(0);
    if (!open || !entryPath || !listable) return;
    let cancelled = false;
    api
      .list(archiveFile ? buildArchivePath(entryPath, "") : entryPath, false)
      .then((response) => {
        if (cancelled) return;
        setChildCount(response.entries.length);
        setChildren(response.entries.slice(0, CHILD_LIMIT));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, entryPath, listable, archiveFile]);

  const startDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragRef.current = { startX: event.clientX, startWidth: width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [width]);

  const moveDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setWidth(clampWidth(drag.startWidth - (event.clientX - drag.startX)));
  }, []);

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    try {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
    } catch {
      // Persisting is best effort.
    }
  }, []);

  if (!open) return null;

  const previewShellIcon = previewIcon ?? shellIcon;

  const sizeLabel = (() => {
    if (!entry) return "—";
    if (!isDirectory) return formatBytes(entry.size);
    if (archiveNode) return "—";
    if (dirSize) {
      return `${formatBytes(dirSize.size)}${dirSize.partial ? "＋" : ""}`;
    }
    return "正在计算…";
  })();

  const subtitle = entry
    ? `${fileKindLabel(entry)}${entry.mtimeMs ? ` · ${formatAgo(entry.mtimeMs)}` : ""}`
    : "";

  const totals = (() => {
    let files = 0;
    let dirs = 0;
    let bytes = 0;
    for (const item of selectedEntries) {
      if (item.kind === "directory") dirs += 1;
      else {
        files += 1;
        bytes += item.size;
      }
    }
    return { files, dirs, bytes, missing: selected.length - selectedEntries.length };
  })();

  const sharedParent = (() => {
    if (selected.length === 0) return null;
    const parents = new Set(
      selected.map((path) => parentPath(path, platform) ?? ""),
    );
    return parents.size === 1 ? [...parents][0] || null : null;
  })();

  const childAction = (child: EntryDto): (() => void) | null => {
    if (virtualTree) {
      // Navigating inside an archive only works for folders; files there are
      // opened by browsing, not by a virtual path the shell cannot see.
      return child.kind === "directory" ? () => void navigate(child.path) : null;
    }
    return () => void openEntry(child);
  };

  return (
    <aside
      className="relative flex shrink-0 flex-col border-l border-mac-line bg-mac-chrome/50"
      style={{ width }}
      aria-label="信息"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整信息面板宽度"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="absolute -left-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize"
      />

      <div className="flex h-8 shrink-0 items-center border-b border-mac-line pl-3 pr-2">
        <span className="text-[11.5px] font-medium text-mac-text/70">信息</span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={wide ? "还原信息面板" : "展开信息面板"}
          title={wide ? "还原宽度" : "展开宽度"}
          onClick={toggleWide}
          className="grid size-6 place-items-center rounded-[6px] text-mac-text/55 transition-colors duration-100 hover:bg-black/[0.07] hover:text-mac-text dark:hover:bg-white/[0.1]"
        >
          {wide ? (
            <SFArrowDownRightAndArrowUpLeft size={11} />
          ) : (
            <SFArrowUpLeftAndArrowDownRight size={11} />
          )}
        </button>
        <button
          type="button"
          aria-label="关闭信息"
          onClick={() => setPreviewOpen(false)}
          className="grid size-6 place-items-center rounded-[6px] text-mac-text/55 transition-colors duration-100 hover:bg-black/[0.07] hover:text-mac-text dark:hover:bg-white/[0.1]"
        >
          <SFXmark size={11} />
        </button>
      </div>

      {isMulti ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-4 pb-2 pt-4">
            <div className="grid min-h-[110px] place-items-center">
              {selectedEntries.length > 0 ? (
                <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
                  {selectedEntries.slice(0, MULTI_ICON_LIMIT).map((item) => (
                    <FileIcon
                      key={item.path}
                      entry={item}
                      size={44}
                      shellIcon={shellIcons[item.path]}
                    />
                  ))}
                </div>
              ) : (
                <SFFolderFill size={72} className="text-[var(--folder-tint)]" />
              )}
            </div>
            <div className="mt-2 text-center text-[13px] font-medium leading-5 text-mac-text">
              {selected.length} 个项目
            </div>
            <div className="mt-0.5 text-center text-[11px] text-mac-muted">
              {totals.files} 个文件 · {totals.dirs} 个文件夹
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-mac-line px-4 py-3">
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              <InfoRow
                label="总计"
                value={`${formatBytes(totals.bytes)}${totals.dirs > 0 ? " · 不含文件夹" : ""}`}
                title="只累加文件大小，文件夹未递归计算"
              />
              <PathRow
                value={sharedParent ?? "多个位置"}
                copyText={sharedParent ?? selected.join("\n")}
                copiedHint={
                  sharedParent ? "已复制路径" : `已复制 ${selected.length} 个路径`
                }
              />
              {totals.missing > 0 && (
                <InfoRow
                  label="说明"
                  value={`${totals.missing} 项不在当前列表中，未计入统计`}
                />
              )}
            </div>

            <div className="mt-3">
              <SectionTitle
                label="选中的项目"
                hint={`共 ${selected.length} 项`}
              />
              <div className="flex flex-col gap-0.5">
                {selectedEntries.slice(0, MULTI_ROW_LIMIT).map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => selectOnly(item.path)}
                    title={`只选中 ${item.name}`}
                    className={ROW_BUTTON}
                  >
                    <FileIcon
                      entry={item}
                      size={14}
                      shellIcon={shellIcons[item.path]}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.kind === "file" && (
                      <span className="shrink-0 text-[10.5px] text-mac-muted">
                        {formatBytes(item.size)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {selected.length > MULTI_ROW_LIMIT && (
                <p className="mt-1 px-1 text-[10.5px] text-mac-muted">
                  …以及另外 {selected.length - MULTI_ROW_LIMIT} 项
                </p>
              )}
            </div>
          </div>
        </div>
      ) : !entry ? (
        <div className="grid flex-1 place-items-center px-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <SFEye size={22} className="text-mac-muted" />
            <p className="text-[12px] leading-5 text-mac-muted">
              选择一个项目查看信息
            </p>
            <p className="text-[11px] leading-5 text-mac-muted/70">
              按空格快速预览图片、视频、PDF、文本与压缩包
            </p>
            <p className="text-[10.5px] text-mac-muted/60">
              Ctrl+Y 也可预览 · 拖动左侧边缘调整宽度
            </p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-4 pb-3 pt-4">
            <div className="flex items-start gap-3">
              <FileIcon
                entry={entry}
                size={52}
                shellIcon={previewShellIcon}
                thumbnailUrl={thumbnailFor(entry, 160)}
              />
              <div className="min-w-0 flex-1">
                <div className="break-words text-[13px] font-medium leading-5 text-mac-text">
                  {entry.name}
                </div>
                <div className="mt-0.5 text-[11px] text-mac-muted">{subtitle}</div>
                <button
                  type="button"
                  onClick={() => setQuickLookOpen(true)}
                  className="mt-1.5 inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] text-mac-blue transition-colors hover:bg-mac-blue/10"
                >
                  <SFEye size={11} />
                  快速预览
                </button>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-mac-line px-4 pb-3 pt-2">
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              {info && (
                <InfoRow label="创建" value={formatDate(info.birthtimeMs)} />
              )}
              <InfoRow label="修改" value={formatDate(entry.mtimeMs)} />
              {info?.atimeMs ? (
                <InfoRow label="访问" value={formatDate(info.atimeMs)} />
              ) : null}
              <PathRow
                value={entry.path}
                copyText={entry.path}
                copiedHint="已复制路径"
              />
              <InfoRow
                label="大小"
                value={sizeLabel}
                title={
                  dirSize
                    ? `${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹${dirSize.partial ? "（已达扫描上限）" : ""}`
                    : undefined
                }
              />
              <InfoRow label="种类" value={fileKindLabel(entry)} />
              {isDirectory && dirSize && (
                <InfoRow
                  label="包含"
                  value={`${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹`}
                />
              )}
              {archiveFile && childCount > 0 && (
                <InfoRow label="归档" value={`${childCount} 个项目`} />
              )}
              {info?.image && (
                <InfoRow
                  label="尺寸"
                  value={`${info.image.width} × ${info.image.height}${
                    info.image.format ? ` · ${info.image.format.toUpperCase()}` : ""
                  }`}
                />
              )}
              {info?.pdf?.pages && (
                <InfoRow label="页数" value={`${info.pdf.pages} 页`} />
              )}
              {info?.readonly && <InfoRow label="属性" value="只读" />}
              {info?.isLink && <InfoRow label="属性" value="链接" />}
            </div>

            {listable && children && (
              children.length > 0 ? (
                <div className="mt-3">
                  <div className="flex items-baseline gap-1">
                    <SectionTitle
                      label={virtualTree ? "归档内容" : "内容"}
                      hint={`共 ${childCount} 项`}
                    />
                    {virtualTree && (
                      <button
                        type="button"
                        onClick={() => void openEntry(entry)}
                        className="ml-auto flex items-center gap-0.5 text-[10.5px] text-mac-blue hover:underline"
                      >
                        浏览
                        <SFChevronRight size={8} />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {children.map((child) => {
                      const action = childAction(child);
                      const content = (
                        <>
                          <FileIcon entry={child} size={14} />
                          <span className="min-w-0 flex-1 truncate">{child.name}</span>
                          {child.kind === "file" && (
                            <span className="shrink-0 text-[10.5px] text-mac-muted">
                              {formatBytes(child.size)}
                            </span>
                          )}
                        </>
                      );
                      return action ? (
                        <button
                          key={child.path}
                          type="button"
                          onClick={action}
                          title={child.name}
                          className={ROW_BUTTON}
                        >
                          {content}
                        </button>
                      ) : (
                        <div
                          key={child.path}
                          title={child.name}
                          className="flex w-full items-center gap-1.5 px-1 py-0.5 text-[11.5px] text-mac-text"
                        >
                          {content}
                        </div>
                      );
                    })}
                  </div>
                  {childCount > children.length && (
                    <p className="mt-1 px-1 text-[10.5px] text-mac-muted">
                      …以及另外 {childCount - children.length} 项
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-3">
                  <SectionTitle
                    label={virtualTree ? "归档内容" : "内容"}
                    hint="空"
                  />
                  <p className="px-1 text-[11px] text-mac-muted">
                    {virtualTree ? "这个归档里没有项目" : "这个文件夹是空的"}
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

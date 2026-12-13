import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  ClipboardPaste,
  Copy,
  FolderOpen,
  Info,
  Link2,
  MoreHorizontal,
  MonitorUp,
  PackageOpen,
  Pencil,
  Scissors,
  Trash2,
} from "lucide-react";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { isArchivePath } from "../../lib/archivePath";
import { isNativeShellAvailable, showShellContextMenu } from "../../lib/shell";
import { PopupMenu } from "../shared/PopupMenu";
import type { MenuItem } from "../shared/PopupMenu";

const ACTION =
  "flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] px-1.5 text-[11.5px] text-mac-text/85 " +
  "transition-colors duration-100 hover:bg-black/[0.07] hover:text-mac-text dark:hover:bg-white/[0.1] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50 " +
  "disabled:pointer-events-none disabled:opacity-35";
const DANGER = clsx(ACTION, "text-[#ff453a]/90 hover:bg-[#ff453a]/15 hover:text-[#ff453a]");
const DIVIDER = "mx-0.5 h-3.5 w-px shrink-0 bg-mac-line";

/** Below this footer width the labels are dropped; icons plus tooltips remain. */
const COMPACT_WIDTH = 620;

/**
 * Selection actions, docked into the status bar instead of floating over the
 * listing. The status bar already knows the selection, so the two never
 * disagree, and no row is ever hidden behind a popup strip.
 */
export function SelectionActions() {
  const selectionBar = useExplorer((state) => state.selectionBar);
  const selected = useExplorer((state) => state.selected);
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const tagResults = useExplorer((state) => state.tagResults);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const query = useExplorer((state) => state.query);
  const dragging = useExplorer((state) => state.dragging);
  const clipboard = useExplorer((state) => state.clipboard);
  const path = useExplorer((state) => state.path);

  const openEntry = useExplorer((state) => state.openEntry);
  const openDialog = useExplorer((state) => state.openDialog);
  const beginRename = useExplorer((state) => state.beginRename);
  const copySelection = useExplorer((state) => state.copySelection);
  const paste = useExplorer((state) => state.paste);
  const removePaths = useExplorer((state) => state.removePaths);
  const compressSelection = useExplorer((state) => state.compressSelection);
  const reveal = useExplorer((state) => state.reveal);
  const reload = useExplorer((state) => state.reload);
  const notify = useExplorer((state) => state.notify);

  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [compact, setCompact] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const pool = query.trim()
    ? results ?? []
    : tagFilter.length > 0
      ? tagResults ?? []
      : entries;

  const selectedEntries = useMemo(() => {
    const byPath = new Map(pool.map((entry) => [entry.path, entry]));
    return selected.map((item) => byPath.get(item));
  }, [pool, selected]);

  // A menu anchored to an old selection would act on the wrong paths.
  useEffect(() => {
    setMore(null);
  }, [selected]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    // Measure the footer, not this row: the row shrinks with its labels.
    const host = node.parentElement ?? node;
    const measure = () =>
      setCompact(host.getBoundingClientRect().width < COMPACT_WIDTH);
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    return () => observer.disconnect();
    // Re-observing on selection changes covers the row mounting after the
    // component first rendered null (nothing to measure back then).
  }, [selected.length, selectionBar, dragging]);

  const count = selected.length;
  if (!selectionBar || count === 0 || dragging) return null;

  const single = count === 1 ? selectedEntries[0] : undefined;
  const inArchive = selected.some((item) => isArchivePath(item));
  const currentIsArchive = isArchivePath(path);
  const pastable = !currentIsArchive && (clipboard?.paths.length ?? 0) > 0;
  const nativeShell = isNativeShellAvailable();
  /** Labels vanish in compact mode; the icon plus tooltip still says it. */
  const text = (value: string) => (compact ? null : value);

  const copyPaths = () => {
    void navigator.clipboard
      .writeText(selected.join("\n"))
      .then(() => notify(count > 1 ? `已复制 ${count} 条路径` : "已复制路径"))
      .catch(() => notify("复制路径失败"));
  };

  const openMore = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    // Anchored by its bottom edge so the menu clears the status bar instead of
    // opening under the pointer.
    setMore({ x: Math.round(rect.left), y: Math.round(rect.top) });
  };

  const moreItems: MenuItem[] = [
    ...(pastable
      ? [
          {
            id: "paste-into",
            label: "粘贴到此文件夹",
            icon: <ClipboardPaste className="size-3.5" />,
            onSelect: () => void paste(),
          } as MenuItem,
          { id: "sep-paste", separator: true } as MenuItem,
        ]
      : []),
    {
      id: "properties",
      label: "显示简介",
      icon: <Info className="size-3.5" />,
      onSelect: () => openDialog({ kind: "properties", paths: [...selected] }),
    },
    {
      id: "copy-path",
      label: count > 1 ? `复制 ${count} 条路径` : "复制路径",
      icon: <Link2 className="size-3.5" />,
      onSelect: copyPaths,
    },
    ...(single
      ? [
          {
            id: "reveal",
            label: "在资源管理器中显示",
            icon: <MonitorUp className="size-3.5" />,
            onSelect: () => void reveal(single.path),
          } as MenuItem,
        ]
      : []),
    { id: "sep-more", separator: true },
    {
      id: "delete",
      label: "永久删除",
      icon: <Trash2 className="size-3.5" />,
      danger: true,
      disabled: inArchive,
      onSelect: () => void removePaths([...selected], true),
    },
    ...(single && nativeShell
      ? [
          { id: "sep-native", separator: true } as MenuItem,
          {
            id: "native-menu",
            label: "显示更多选项…",
            icon: <MoreHorizontal className="size-3.5" />,
            onSelect: () => {
              void showShellContextMenu(single.path)
                .catch((error: unknown) => {
                  notify(error instanceof Error ? error.message : String(error));
                })
                .finally(() => void reload());
            },
          } as MenuItem,
        ]
      : []),
  ];

  return (
    <>
      <div
        ref={rootRef}
        role="toolbar"
        aria-label="选中项目操作"
        className="flex shrink-0 items-center gap-0.5"
      >
        <span className={DIVIDER} />

        {single && (
          <button
            type="button"
            className={ACTION}
            title="打开"
            aria-label="打开"
            onClick={() => void openEntry(single)}
          >
            <FolderOpen className="size-3.5 shrink-0" />
            {text("打开")}
          </button>
        )}

        <button
          type="button"
          className={ACTION}
          title={count > 1 ? `批量重命名 ${count} 项` : "重命名"}
          aria-label={count > 1 ? "批量重命名" : "重命名"}
          disabled={inArchive}
          onClick={() => {
            if (single) beginRename(single.path);
            else openDialog({ kind: "batch-rename", paths: [...selected] });
          }}
        >
          <Pencil className="size-3.5 shrink-0" />
          {text(count > 1 ? "批量重命名" : "重命名")}
        </button>

        <span className={DIVIDER} />

        <button
          type="button"
          className={ACTION}
          title="复制"
          aria-label="复制"
          onClick={() => copySelection("copy")}
        >
          <Copy className="size-3.5 shrink-0" />
          {text("复制")}
        </button>
        <button
          type="button"
          className={ACTION}
          title="剪切"
          aria-label="剪切"
          onClick={() => copySelection("cut")}
        >
          <Scissors className="size-3.5 shrink-0" />
          {text("剪切")}
        </button>
        <button
          type="button"
          className={ACTION}
          title="压缩为 ZIP"
          aria-label="压缩为 ZIP"
          disabled={inArchive}
          onClick={() => void compressSelection()}
        >
          <PackageOpen className="size-3.5 shrink-0" />
          {text("压缩")}
        </button>

        <span className={DIVIDER} />

        <button
          type="button"
          className={DANGER}
          title="移到废纸篓"
          aria-label="移到废纸篓"
          disabled={inArchive}
          onClick={() => void removePaths([...selected])}
        >
          <Trash2 className="size-3.5 shrink-0" />
          {text("移到废纸篓")}
        </button>

        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={more !== null}
          className={clsx(ACTION, "px-1")}
          title="更多操作"
          aria-label="更多操作"
          onClick={openMore}
        >
          <MoreHorizontal className="size-4 shrink-0" />
        </button>
      </div>

      {more && (
        <PopupMenu
          x={more.x}
          y={more.y}
          above
          items={moreItems}
          onClose={() => setMore(null)}
          minWidth={200}
        />
      )}
    </>
  );
}

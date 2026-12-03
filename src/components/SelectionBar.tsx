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
import { useExplorer } from "../store/explorer";
import { isArchivePath } from "../lib/archivePath";
import { basename } from "../lib/format";
import { isNativeShellAvailable, showShellContextMenu } from "../lib/shell";
import { PopupMenu } from "./PopupMenu";
import type { MenuItem } from "./PopupMenu";

const BAR_BUTTON =
  "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-[12px] text-mac-text " +
  "transition-colors duration-100 hover:bg-black/[0.06] dark:hover:bg-white/[0.09] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50 " +
  "disabled:pointer-events-none disabled:opacity-35";

const BAR_BUTTON_DANGER = clsx(
  BAR_BUTTON,
  "text-[#ff453a] hover:bg-[#ff453a] hover:text-white",
);

const DIVIDER = "mx-1 h-5 w-px shrink-0 bg-black/[0.08] dark:bg-white/10";

const BAR_SURFACE =
  "rounded-[12px] border border-black/10 bg-[#fbfbfd]/92 shadow-[0_14px_40px_rgba(0,0,0,0.22)] " +
  "backdrop-blur-2xl dark:border-white/10 dark:bg-[#2c2c2e]/92";

const CLOSE_MENU_HEIGHT = 220;
/** Below this the labels are dropped so the bar cannot run under the preview. */
const COMPACT_WIDTH = 700;

/**
 * Floating quick-action bar for the current selection.
 *
 * Finder keeps these commands in the context menu; a bottom strip makes the
 * common ones (rename / copy / cut / compress / trash) reachable without a
 * right-click, which is what Windows users expect from a selection.
 */
export function SelectionBar() {
  const selectionBar = useExplorer((state) => state.selectionBar);
  const selected = useExplorer((state) => state.selected);
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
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
  const barRef = useRef<HTMLDivElement | null>(null);

  const pool = query.trim() ? results ?? [] : entries;

  const selectedEntries = useMemo(() => {
    const byPath = new Map(pool.map((entry) => [entry.path, entry]));
    return selected.map((item) => byPath.get(item));
  }, [pool, selected]);

  // A bar anchored to an old selection would act on the wrong paths. Watcher
  // patches preserve the array when nothing was removed, so this only fires on
  // real selection changes rather than on every filesystem event.
  useEffect(() => {
    setMore(null);
  }, [selected]);

  const count = selected.length;
  const visible = selectionBar && count > 0 && !dragging;

  useEffect(() => {
    if (!visible) return;
    const node = barRef.current;
    if (!node) return;
    // Measure the content column, not the bar: the bar shrinks with its labels,
    // so observing it would oscillate around the threshold.
    const host = node.parentElement ?? node;
    const measure = () =>
      setCompact(host.getBoundingClientRect().width < COMPACT_WIDTH);
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) return null;

  const single = count === 1 ? selectedEntries[0] : undefined;
  const inArchive = selected.some((item) => isArchivePath(item));
  const currentIsArchive = isArchivePath(path);
  const pastable =
    !currentIsArchive && (clipboard?.paths.length ?? 0) > 0;
  const nativeShell = isNativeShellAvailable();
  const label = single?.name ?? basename(selected[0] ?? "");
  /** Labels vanish in compact mode; the icon plus tooltip still says it. */
  const text = (value: string) => (compact ? null : value);

  const copyPaths = () => {
    void navigator.clipboard
      .writeText(selected.join("\n"))
      .then(() =>
        notify(count > 1 ? `已复制 ${count} 条路径` : "已复制路径"),
      )
      .catch(() => notify("复制路径失败"));
  };

  const openMore = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMore({
      x: Math.round(rect.left),
      y: Math.max(8, Math.round(rect.top) - CLOSE_MENU_HEIGHT),
    });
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
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
        <div
          ref={barRef}
          data-selection-bar
          role="toolbar"
          aria-label="选中项目操作"
          className={clsx(BAR_SURFACE, "animate-fade-in pointer-events-auto flex items-center gap-0.5 p-1")}
        >
          <span
            className={clsx(
              "truncate pl-2 pr-1 text-[12px] font-medium text-mac-text",
              compact ? "max-w-[150px]" : "max-w-[200px]",
            )}
            title={count === 1 ? label : `${count} 个项目`}
          >
            {count === 1 ? label : `${count} 个项目`}
          </span>
          <span className={DIVIDER} />

          {single && (
            <button
              type="button"
              className={BAR_BUTTON}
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
            className={BAR_BUTTON}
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
            className={BAR_BUTTON}
            title="复制"
            aria-label="复制"
            onClick={() => copySelection("copy")}
          >
            <Copy className="size-3.5 shrink-0" />
            {text("复制")}
          </button>
          <button
            type="button"
            className={BAR_BUTTON}
            title="剪切"
            aria-label="剪切"
            onClick={() => copySelection("cut")}
          >
            <Scissors className="size-3.5 shrink-0" />
            {text("剪切")}
          </button>
          <button
            type="button"
            className={BAR_BUTTON}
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
            className={BAR_BUTTON_DANGER}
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
            className={clsx(BAR_BUTTON, "px-1.5")}
            title="更多操作"
            aria-label="更多操作"
            onClick={openMore}
          >
            <MoreHorizontal className="size-4 shrink-0" />
          </button>
        </div>
      </div>

      {more && (
        <PopupMenu
          x={more.x}
          y={more.y}
          items={moreItems}
          onClose={() => setMore(null)}
          minWidth={200}
        />
      )}
    </>
  );
}

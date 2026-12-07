import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EntryDto } from "@oriel/shared";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import { useExplorer } from "../store/explorer";
import { useVirtualRows } from "../hooks/useVirtualRows";
import { useMarqueeSelection } from "../hooks/useMarquee";
import { useDropTarget } from "../hooks/useDropTarget";
import { useDoubleClickOpen } from "../hooks/useDoubleClickOpen";
import { displayName, sortEntriesCached, startsWithPath } from "../lib/format";
import { groupEntries } from "../lib/grouping";
import { GRID_METRICS } from "../lib/appearance";
import type { GridSize } from "../lib/appearance";
import { dragKind, getDraggedPaths, setDragPayload } from "../lib/dnd";
import { isTauri } from "../lib/window";
import { useNativeDrag } from "../lib/nativeDrag";
import { FileIcon, thumbnailFor } from "../lib/fileIcons";
import { InlineRenameInput } from "./InlineRenameInput";
import { TagDots } from "./TagDots";

const GAP_X = 8;
const GAP_Y = 12;
const PADDING_X = 20;
const PADDING_Y = 16;
const GROUP_HEADER_HEIGHT = 30;

function metricsFor(size: GridSize) {
  const base = GRID_METRICS[size];
  return { ...base, rowHeight: base.itemHeight + GAP_Y };
}

function GridTile({
  entry,
  isSelected,
  metrics,
  showExtensions,
}: {
  entry: EntryDto;
  isSelected: boolean;
  metrics: ReturnType<typeof metricsFor>;
  showExtensions: boolean;
}) {
  const shellIcon = useExplorer((state) =>
    entry.kind === "file" ? state.shellIcons[entry.path] : undefined,
  );
  const selectOnly = useExplorer((state) => state.selectOnly);
  const toggleSelect = useExplorer((state) => state.toggleSelect);
  const selectRange = useExplorer((state) => state.selectRange);
  const openEntry = useExplorer((state) => state.openEntry);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const navigate = useExplorer((state) => state.navigate);
  const dropPaths = useExplorer((state) => state.dropPaths);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const singleClickOpen = useExplorer((state) => state.singleClickOpen);
  const showThumbnails = useExplorer((state) => state.showThumbnails);
  const itemCheckboxes = useExplorer((state) => state.itemCheckboxes);
  const renaming = useExplorer((state) => state.renamingPath === entry.path);
  const nativeDrop = useExplorer((state) => state.nativeDropPath === entry.path);
  const openOnClick = useDoubleClickOpen(() => void openEntry(entry), singleClickOpen);
  const tauri = isTauri();

  const drop = useDropTarget({
    enabled: entry.kind === "directory",
    onDrop: (paths, event) => void dropPaths(paths, entry.path, dragKind(event)),
    // Hovering a folder mid-drag opens it, but never into the dragged subtree.
    onHover: () => {
      const dragging = getDraggedPaths();
      if (dragging.some((item) => startsWithPath(entry.path, item, platform))) return;
      void navigate(entry.path);
    },
  });
  const nativeDrag = useNativeDrag(() => {
    const state = useExplorer.getState();
    const paths =
      state.selected.includes(entry.path) && state.selected.length > 0
        ? [...state.selected]
        : [entry.path];
    if (!state.selected.includes(entry.path)) state.selectOnly(entry.path);
    return paths;
  });
  const active = drop.active || nativeDrop;

  return (
    <div
      className="relative"
      data-drop-path={entry.kind === "directory" ? entry.path : undefined}
      style={{ width: metrics.itemWidth, height: metrics.itemHeight }}
    >
      <button
        type="button"
        data-entry
        data-entry-path={entry.path}
        data-selected={isSelected}
        data-drop-active={active || undefined}
        draggable={!tauri && !renaming}
        style={{ width: "100%", height: "100%" }}
        onClick={(event) => {
          if (renaming) return;
          if (event.shiftKey) selectRange(entry.path);
          else if (event.ctrlKey || event.metaKey) toggleSelect(entry.path);
          else selectOnly(entry.path);
          openOnClick(entry.path, event);
        }}
        onDragStart={(event) => {
          if (renaming) {
            event.preventDefault();
            return;
          }
          const state = useExplorer.getState();
          const paths =
            state.selected.includes(entry.path) && state.selected.length > 0
              ? [...state.selected]
              : [entry.path];
          if (!state.selected.includes(entry.path)) state.selectOnly(entry.path);
          setDragPayload(event, paths);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!isSelected) selectOnly(entry.path);
          setContextMenu({
            x: event.clientX,
            y: event.clientY,
            entry,
          });
        }}
        {...nativeDrag}
        {...(tauri ? {} : drop.dropProps)}
        className="group flex touch-manipulation flex-col items-center gap-1.5 rounded-lg py-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/60"
      >
        <span
          style={{ width: metrics.labelWidth }}
          className={clsx(
            "flex flex-col items-center gap-1.5 rounded-[8px] px-1.5 pb-1.5 pt-1 transition-colors",
            active
              ? "bg-mac-blue/25 ring-2 ring-mac-blue"
              : isSelected
                ? "accent-fill shadow-sm"
                : "group-hover:bg-black/[0.05] dark:group-hover:bg-white/[0.08]",
          )}
        >
          <FileIcon
            entry={entry}
            size={metrics.iconSize}
            shellIcon={shellIcon}
            selected={isSelected && !active}
            thumbnailUrl={
              showThumbnails ? thumbnailFor(entry, metrics.iconSize * 2) : undefined
            }
          />
          {renaming ? (
            <InlineRenameInput
              path={entry.path}
              name={entry.name}
              className="w-full rounded-[4px] border border-mac-blue bg-white px-1 py-0.5 text-center text-[12px] leading-4 text-black outline-none"
            />
          ) : (
            <span
              title={entry.name}
              className={clsx(
                "line-clamp-2 w-full break-words text-[12px] leading-4",
                isSelected && !active ? "text-white" : "text-mac-text",
              )}
            >
              {displayName(entry, showExtensions)}
            </span>
          )}
        </span>
      </button>

      <TagDots
        path={entry.path}
        size={5}
        max={3}
        className="absolute right-1.5 top-1.5 z-[5]"
      />

      {itemCheckboxes && (
        <button
          type="button"
          role="checkbox"
          tabIndex={-1}
          aria-checked={isSelected}
          aria-label={isSelected ? `取消选择 ${entry.name}` : `选择 ${entry.name}`}
          title={isSelected ? "取消选择" : "选择"}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            if (event.shiftKey) selectRange(entry.path);
            else toggleSelect(entry.path);
          }}
          className={clsx(
            "absolute left-1 top-1 z-10 grid size-[15px] cursor-default place-items-center rounded-[3px] border transition-colors",
            isSelected
              ? "border-mac-blue bg-mac-blue text-white"
              : "border-black/25 bg-white/90 text-transparent hover:border-mac-blue dark:border-white/40 dark:bg-black/45",
          )}
        >
          <Check className="size-2.5" strokeWidth={3.5} />
        </button>
      )}
    </div>
  );
}

export function FileGrid({
  entries,
  preserveOrder = false,
}: {
  entries: EntryDto[];
  /** Search results arrive already ranked; do not re-sort them locally. */
  preserveOrder?: boolean;
}) {
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);
  const path = useExplorer((state) => state.path);
  const selected = useExplorer((state) => state.selected);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const selectPaths = useExplorer((state) => state.selectPaths);
  const clearSelection = useExplorer((state) => state.clearSelection);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const dropPaths = useExplorer((state) => state.dropPaths);
  const appearance = useExplorer((state) => state.appearance);
  const rememberedScroll = useExplorer((state) => state.pendingScrollTop);
  const rememberScrollTop = useExplorer((state) => state.rememberScrollTop);
  const setGridColumns = useExplorer((state) => state.setGridColumns);
  const groupKey = useExplorer((state) => state.groupKey);

  const metrics = useMemo(() => metricsFor(appearance.gridSize), [appearance.gridSize]);

  const list = useMemo(
    () =>
      preserveOrder
        ? entries
        : sortEntriesCached(entries, sortKey, sortDir, foldersFirst),
    [entries, preserveOrder, sortKey, sortDir, foldersFirst],
  );
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const [columns, setColumns] = useState(1);

  type GridRow =
    | { type: "header"; id: string; label: string; count: number }
    | { type: "items"; key: string; items: EntryDto[] };

  // Chunk entries into rows of `columns`. Grouped folders add a full-width
  // header row in front of each bucket; search results keep their ranking.
  const rowModel = useMemo<GridRow[]>(() => {
    const groups =
      preserveOrder || groupKey === "none" ? null : groupEntries(list, groupKey);
    const out: GridRow[] = [];
    if (!groups) {
      for (let index = 0; index < list.length; index += columns) {
        out.push({
          type: "items",
          key: `r${index}`,
          items: list.slice(index, index + columns),
        });
      }
      return out;
    }
    for (const group of groups) {
      out.push({
        type: "header",
        id: group.id,
        label: group.label,
        count: group.entries.length,
      });
      for (let index = 0; index < group.entries.length; index += columns) {
        out.push({
          type: "items",
          key: `${group.id}:${index}`,
          items: group.entries.slice(index, index + columns),
        });
      }
    }
    return out;
  }, [list, columns, groupKey, preserveOrder]);

  const heights = useMemo(
    () =>
      rowModel.map((row) =>
        row.type === "header" ? GROUP_HEADER_HEIGHT : metrics.rowHeight,
      ),
    [rowModel, metrics.rowHeight],
  );

  const virtual = useVirtualRows({ heights });
  const { ref, onScroll, first, last, offsets, totalHeight } = virtual;

  const getSelection = useCallback(() => useExplorer.getState().selected, []);
  const marquee = useMarqueeSelection({
    containerRef: ref,
    getSelection,
    onSelect: selectPaths,
  });

  // Column count follows the container width; ResizeObserver keeps it correct
  // when the preview panel is toggled or resized.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;

    const update = () => {
      const usable = node.clientWidth - PADDING_X * 2;
      setColumns(
        Math.max(1, Math.floor((usable + GAP_X) / (metrics.itemWidth + GAP_X))),
      );
    };

    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, metrics.itemWidth]);

  // Publish the live column count so Shift+Arrow can move by a row.
  useEffect(() => {
    setGridColumns(columns);
  }, [columns, setGridColumns]);

  // Keep the selected entry visible without relying on it being rendered.
  const selectionEffect = useCallback(() => {
    // Only chase single selections: Ctrl+A / shift ranges should not jump the
    // viewport to the last item.
    if (selected.length !== 1) return;
    const target = selected[0];
    const index = rowModel.findIndex(
      (row) => row.type === "items" && row.items.some((entry) => entry.path === target),
    );
    if (index < 0 || !offsets) return;

    const node = ref.current;
    if (!node) return;

    const rowTop = offsets[index];
    const viewTop = node.scrollTop;
    const viewBottom = viewTop + node.clientHeight - PADDING_Y * 2;

    if (rowTop < viewTop) {
      node.scrollTop = Math.max(0, rowTop - PADDING_Y);
    } else if (rowTop + metrics.itemHeight > viewBottom) {
      node.scrollTop = rowTop - node.clientHeight + metrics.rowHeight + PADDING_Y;
    }
  }, [rowModel, offsets, ref, selected, metrics]);

  useEffect(selectionEffect, [selectionEffect]);

  // Dropping on empty canvas moves into the folder being viewed.
  const canvas = useDropTarget({
    onDrop: (paths, event) => {
      const target = useExplorer.getState().path;
      if (target) void dropPaths(paths, target, dragKind(event));
    },
  });

  // Restore the scroll offset the folder had last time, once per navigation.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || rememberedScroll === null) return;
    node.scrollTop = rememberedScroll;
    useExplorer.setState({ pendingScrollTop: null });
  }, [ref, rememberedScroll, list.length]);

  const handleScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      onScroll(event);
      rememberScrollTop(event.currentTarget.scrollTop);
    },
    [onScroll, rememberScrollTop],
  );

  const rendered: number[] = [];
  for (let row = first; row < last; row += 1) rendered.push(row);

  return (
    <div
      ref={ref}
      onScroll={handleScroll}
      data-drop-root={path}
      className="relative h-full overflow-y-auto"
      style={{ padding: `${PADDING_Y}px ${PADDING_X}px` }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("[data-entry]")) return;
        clearSelection();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if ((event.target as HTMLElement).closest("[data-entry]")) return;
        // Keep the selection; the blank-area menu acts on the current one.
        setContextMenu({ x: event.clientX, y: event.clientY });
      }}
      {...canvas.dropProps}
    >
      <div style={{ position: "relative", height: totalHeight }}>
        {rendered.map((index) => {
          const row = rowModel[index];
          if (!row) return null;
          const top = offsets ? offsets[index] : index * metrics.rowHeight;

          if (row.type === "header") {
            return (
              <div
                key={`h:${row.id}`}
                data-group-header={row.id}
                style={{ position: "absolute", top, left: 0, right: 0, height: GROUP_HEADER_HEIGHT }}
                className="flex items-end gap-2 pb-1 pl-0.5 text-[11px] font-semibold tracking-wide text-mac-muted"
              >
                <span className="truncate">{row.label}</span>
                <span className="font-normal tabular-nums text-mac-muted">{row.count}</span>
              </div>
            );
          }

          return (
            <div
              key={row.key}
              style={{ position: "absolute", top, left: 0, right: 0, height: metrics.itemHeight, gap: GAP_X }}
              className="flex"
            >
              {row.items.map((entry) => (
                <GridTile
                  key={entry.path}
                  entry={entry}
                  isSelected={selectedSet.has(entry.path)}
                  metrics={metrics}
                  showExtensions={appearance.showExtensions}
                />
              ))}
            </div>
          );
        })}
      </div>

      {marquee && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20 rounded-[2px] border border-mac-blue/80 bg-mac-blue/15"
          style={{
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height,
          }}
        />
      )}
    </div>
  );
}

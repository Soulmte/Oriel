import { useEffect, useMemo, useRef, useState } from "react";
import type { EntryDto } from "@oriel/shared";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { api, errorMessage } from "../../lib/api";
import {
  basename,
  parentPath,
  sortEntriesCached,
} from "../../lib/format";
import { FileName } from "./FileName";
import { EntryIcon } from "./EntryIcon";
import {
  ENTRY_ACTIVE,
  ENTRY_HOVER,
  ENTRY_SELECTED,
} from "../styles/entry";

import { isArchivePath } from "../../lib/archivePath";
import { useVirtualRows } from "../../hooks/useVirtualRows";
import { useNativeDrag } from "../../lib/nativeDrag";
import { useDropTarget } from "../../hooks/useDropTarget";
import { dragKind } from "../../lib/dnd";
import { isTauri } from "../../lib/window";
import { TagDots } from "./TagDots";

const ROW_HEIGHT = 26;
const MAX_COLUMNS = 8;

/** Every ancestor of `path`, from the drive/UNC root down to the folder. */
function ancestorChain(path: string, platform: string): string[] {
  const chain: string[] = [];
  let current = path;
  let guard = 0;
  while (current && guard < 40) {
    chain.push(current);
    const parent = parentPath(current, platform);
    if (!parent || parent === current) break;
    current = parent;
    guard += 1;
  }
  chain.reverse();
  return chain.length > MAX_COLUMNS
    ? chain.slice(chain.length - MAX_COLUMNS)
    : chain;
}

function ColumnRow({
  entry,
  dirPath,
  selected,
  currentColumn,
  showExtensions,
  onOpen,
}: {
  entry: EntryDto;
  /** The folder this column is showing; files select inside it. */
  dirPath: string;
  selected: boolean;
  /** This column is the folder the store is currently showing. */
  currentColumn: boolean;
  showExtensions: boolean;
  onOpen: (entry: EntryDto) => void;
}) {
  const selectOnly = useExplorer((state) => state.selectOnly);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const dropPaths = useExplorer((state) => state.dropPaths);
  const navigate = useExplorer((state) => state.navigate);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");

  const drop = useDropTarget({
    enabled: entry.kind === "directory",
    onDrop: (paths, event) =>
      void dropPaths(paths, entry.path, dragKind(event)),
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

  const handleClick = () => {
    if (entry.kind === "directory") {
      // Current column: select the folder and show its contents in the next
      // column. Older columns: jump to it, which truncates the deeper columns.
      if (currentColumn) selectOnly(entry.path);
      else void navigate(entry.path);
      return;
    }
    if (currentColumn) {
      selectOnly(entry.path);
      return;
    }
    // A single click selects the file in its own column so the right-hand
    // information panel can preview it. Double-click is what opens it.
    void navigate(dirPath).then(() => {
      useExplorer.getState().selectPath(entry.path);
    });
  };

  return (
    <div
      data-entry
      data-entry-path={entry.path}
      data-drop-path={entry.kind === "directory" ? entry.path : undefined}
      onClick={handleClick}
      onDoubleClick={() => onOpen(entry)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (currentColumn) selectOnly(entry.path);
        setContextMenu({ x: event.clientX, y: event.clientY, entry });
      }}
      {...nativeDrag}
      {...(isTauri() ? {} : drop.dropProps)}
      className={clsx(
        "flex cursor-default items-center gap-1.5 rounded-[5px] px-1.5 text-[12px] text-mac-text",
        drop.active
          ? ENTRY_ACTIVE
          : selected
            ? ENTRY_SELECTED
            : ENTRY_HOVER,
      )}
      style={{ height: ROW_HEIGHT }}
      title={entry.path}
    >
      <EntryIcon entry={entry} size={16} />
      <FileName
        entry={entry}
        showExtensions={showExtensions}
        className="min-w-0 flex-1 leading-[18px]"
      />
      <TagDots path={entry.path} size={5} max={2} />
    </div>
  );
}

function ColumnPane({
  dirPath,
  entries: supplied,
  selectedPaths,
  currentColumn,
  showExtensions,
}: {
  dirPath: string;
  /** The current folder's listing, already known by the store. */
  entries?: EntryDto[];
  selectedPaths: string[];
  currentColumn: boolean;
  showExtensions: boolean;
}) {
  const showHidden = useExplorer((state) => state.showHidden);
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);
  const openEntry = useExplorer((state) => state.openEntry);
  const clearSelection = useExplorer((state) => state.clearSelection);
  const columnWidth = useExplorer((state) => state.appearance.columnWidth);
  const [loaded, setLoaded] = useState<EntryDto[] | null>(supplied ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!supplied);

  useEffect(() => {
    if (supplied) {
      setLoaded(supplied);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void api
      .list(dirPath, showHidden)
      .then((response) => {
        if (cancelled) return;
        setLoaded(response.entries);
        setError(null);
        void useExplorer.getState().loadShellIcons(response.entries);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(errorMessage(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dirPath, showHidden, supplied]);

  const sorted = useMemo(
    () =>
      loaded
        ? sortEntriesCached(loaded, sortKey, sortDir, foldersFirst)
        : [],
    [loaded, sortKey, sortDir, foldersFirst],
  );
  const selectedSet = useMemo(
    () => new Set(selectedPaths),
    [selectedPaths],
  );

  const virtual = useVirtualRows({
    count: sorted.length,
    rowHeight: ROW_HEIGHT,
  });
  const { ref, onScroll, first, last, rows } = virtual;

  // Keep the highlighted row visible when the user moves through another
  // column. A path from the parent chain is usually one entry away.
  useEffect(() => {
    const node = ref.current;
    if (!node || selectedSet.size !== 1) return;
    const target = [...selectedSet][0];
    const index = sorted.findIndex((entry) => entry.path === target);
    if (index < 0) return;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    if (top < node.scrollTop) node.scrollTop = Math.max(0, top - ROW_HEIGHT);
    else if (bottom > node.scrollTop + node.clientHeight) {
      node.scrollTop = bottom - node.clientHeight + ROW_HEIGHT;
    }
  }, [ref, selectedSet, sorted]);

  const rendered: number[] = [];
  for (let row = first; row < last; row += 1) rendered.push(row);

  return (
    <div
      style={{ width: columnWidth }}
      className="flex h-full shrink-0 flex-col border-r border-mac-line last:border-r-0"
    >
      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-mac-line px-2 text-[10.5px] font-medium text-mac-muted">
        <span className="truncate">{basename(dirPath) || dirPath}</span>
        {loading && <span className="text-[10px]">…</span>}
      </div>

      <div
        ref={ref}
        onScroll={onScroll}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("[data-entry]")) return;
          if (currentColumn) clearSelection();
        }}
        className="relative min-h-0 flex-1 overflow-y-auto p-1"
      >
        {error ? (
          <p className="px-2 py-2 text-[11px] leading-4 text-mac-muted">
            {error}
          </p>
        ) : sorted.length === 0 && !loading ? (
          <p className="px-2 py-2 text-[11px] text-mac-muted/70">空文件夹</p>
        ) : (
          <div style={{ height: rows * ROW_HEIGHT }}>
            {first > 0 && <div style={{ height: first * ROW_HEIGHT }} />}
            {rendered.map((index) => {
              const entry = sorted[index];
              if (!entry) return null;
              return (
                <ColumnRow
                  key={entry.path}
                  entry={entry}
                  dirPath={dirPath}
                  selected={selectedSet.has(entry.path)}
                  currentColumn={currentColumn}
                  showExtensions={showExtensions}
                  onOpen={(item) => void openEntry(item)}
                />
              );
            })}
            {last < rows && (
              <div style={{ height: (rows - last) * ROW_HEIGHT }} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Finder-style Miller columns. Ancestors are rebuilt from the current path;
 * selecting a folder in the current column appends a read-only preview column
 * without navigating, and clicking a folder in an older column jumps there.
 */
export function ColumnView({ entries }: { entries: EntryDto[] }) {
  const path = useExplorer((state) => state.path);
  const selected = useExplorer((state) => state.selected);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const showExtensions = useExplorer((state) => state.appearance.showExtensions);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const archive = isArchivePath(path);

  const chain = useMemo(
    () => (path && !archive ? ancestorChain(path, platform) : []),
    [path, platform, archive],
  );

  const selectedFolder =
    selected.length === 1
      ? entries.find(
          (entry) =>
            entry.path === selected[0] && entry.kind === "directory",
        )
      : undefined;

  // A newly opened folder or a freshly selected subfolder should be visible;
  // the horizontal scroll would otherwise leave the new column off-screen.
  const selectedKey = selected.length === 1 ? selected[0] : "";
  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;
    node.scrollLeft = node.scrollWidth;
  }, [path, selectedKey]);

  if (archive) return null;

  return (
    <div
      ref={scrollerRef}
      className="flex h-full min-h-0 overflow-x-auto overflow-y-hidden bg-mac-canvas"
    >
      {chain.map((dirPath, index) => {
        const isCurrent = index === chain.length - 1;
        const nextPath = chain[index + 1];
        return (
          <ColumnPane
            key={dirPath}
            dirPath={dirPath}
            entries={isCurrent ? entries : undefined}
            selectedPaths={
              isCurrent
                ? selected
                : nextPath
                  ? [nextPath]
                  : []
            }
            currentColumn={isCurrent}
            showExtensions={showExtensions}
          />
        );
      })}
      {selectedFolder && (
        <ColumnPane
          key={`preview:${selectedFolder.path}`}
          dirPath={selectedFolder.path}
          selectedPaths={[]}
          currentColumn={false}
          showExtensions={showExtensions}
        />
      )}
    </div>
  );
}

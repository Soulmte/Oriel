import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  SFExclamationmarkTriangleFill,
  SFFolder,
  SFMagnifyingglass,
} from "sf-symbols-lib/dualtone";
import { Spinner } from "@heroui/react";
import { Tag } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { useDropTarget } from "../../hooks/useDropTarget";
import { dragKind } from "../../lib/dnd";
import { isArchivePath } from "../../lib/archivePath";
import { SEARCH_RESULT_LIMIT } from "../../lib/searchQuery";
import { FileGrid } from "./FileGrid";
import { FileList } from "./FileList";
import { ColumnView } from "./ColumnView";
import { GalleryView } from "./GalleryView";
import { filterEntriesByTags } from "../../lib/tags";
import { sortEntriesCached } from "../../lib/format";

function SkeletonGrid() {
  return (
    <div className="h-full overflow-hidden px-5 py-4">
      <div className="grid grid-cols-[repeat(auto-fill,104px)] justify-start gap-x-2 gap-y-4">
        {Array.from({ length: 24 }).map((_, index) => (
          <div key={index} className="flex flex-col items-center gap-2">
            <div className="size-12 animate-pulse rounded-lg bg-black/[0.06] dark:bg-white/[0.08]" />
            <div className="h-2 w-12 animate-pulse rounded-full bg-black/[0.06] dark:bg-white/[0.08]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The placeholder has to match the view, or a list folder flashes a card grid. */
function SkeletonList() {
  return (
    <div className="h-full overflow-hidden py-1">
      {Array.from({ length: 16 }).map((_, index) => (
        <div key={index} className="flex h-7 items-center gap-2.5 px-3">
          <div className="size-4 shrink-0 animate-pulse rounded bg-black/[0.06] dark:bg-white/[0.08]" />
          <div className="h-2 w-[34%] animate-pulse rounded-full bg-black/[0.06] dark:bg-white/[0.08]" />
          <div className="ml-auto h-2 w-16 animate-pulse rounded-full bg-black/[0.04] dark:bg-white/[0.06]" />
        </div>
      ))}
    </div>
  );
}

/**
 * Local folders load in a few dozen milliseconds, so the skeleton is delayed:
 * a fast restore shows nothing at all instead of flashing placeholder cards.
 */
function useDelayedFlag(active: boolean, delay = 180): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(timer);
  }, [active, delay]);
  return visible;
}

const STATE_BUTTON =
  "h-7 min-w-[72px] rounded-[6px] bg-mac-canvas px-3 text-[12.5px] font-normal text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.08]";

function CenteredState({
  icon,
  title,
  detail,
  action,
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid h-full place-items-center px-6 pb-6">
      <div className="flex max-w-[300px] flex-col items-center text-center">
        {/* macOS empty states are a bare symbol: no tinted tile behind it. */}
        <div className="mb-3 text-mac-muted/45">{icon}</div>
        <div className="text-[13px] font-semibold text-mac-text/90">{title}</div>
        {detail && (
          <div className="mt-1 text-[11.5px] leading-5 text-mac-muted">{detail}</div>
        )}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  );
}

export function ContentArea() {
  const ready = useExplorer((state) => state.ready);
  const loading = useExplorer((state) => state.loading);
  const error = useExplorer((state) => state.error);
  const entries = useExplorer((state) => state.entries);
  const view = useExplorer((state) => state.view);
  const query = useExplorer((state) => state.query);
  const results = useExplorer((state) => state.results);
  const searching = useExplorer((state) => state.searching);
  const searchTruncated = useExplorer((state) => state.searchTruncated);
  const searchScanned = useExplorer((state) => state.searchScanned);
  const searchTimedOut = useExplorer((state) => state.searchTimedOut);
  const searchScanCapped = useExplorer((state) => state.searchScanCapped);
  const searchLimitReached = useExplorer((state) => state.searchLimitReached);
  const stopSearch = useExplorer((state) => state.stopSearch);
  const reload = useExplorer((state) => state.reload);
  const path = useExplorer((state) => state.path);
  const dragging = useExplorer((state) => state.dragging);
  const frozenEntries = useExplorer((state) => state.frozenEntries);
  const frozenPath = useExplorer((state) => state.frozenPath);
  const openDialog = useExplorer((state) => state.openDialog);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const dropPaths = useExplorer((state) => state.dropPaths);
  const tagDefinitions = useExplorer((state) => state.tagDefinitions);
  const tagAssignments = useExplorer((state) => state.tagAssignments);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const tagResults = useExplorer((state) => state.tagResults);
  const tagLoading = useExplorer((state) => state.tagLoading);
  const clearTagFilter = useExplorer((state) => state.clearTagFilter);
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);

  const visibleEntries = useMemo(
    () => filterEntriesByTags(entries, tagAssignments, tagFilter),
    [entries, tagAssignments, tagFilter],
  );
  const visibleResults = useMemo(
    () =>
      results
        ? filterEntriesByTags(results, tagAssignments, tagFilter)
        : null,
    [results, tagAssignments, tagFilter],
  );
  const activeTags = useMemo(
    () =>
      tagDefinitions.filter((tag) => tagFilter.includes(tag.id)),
    [tagDefinitions, tagFilter],
  );
  const folderEmpty = entries.length === 0;
  const tagSorted = useMemo(
    () =>
      tagResults
        ? sortEntriesCached(
            tagResults,
            sortKey,
            sortDir,
            foldersFirst,
          )
        : null,
    [tagResults, sortKey, sortDir, foldersFirst],
  );
  const globalTagMode = !query.trim() && tagFilter.length > 0;

  // The empty state covers the whole canvas; it still has to accept drops and
  // the blank-area context menu. Gallery/Column can render nothing underneath.
  const emptyDrop = useDropTarget({
    onDrop: (paths, event) => {
      if (path) void dropPaths(paths, path, dragKind(event));
    },
  });

  // Hover-navigation during a drag swaps the folder under the pointer. The
  // listing that owns the dragged tile has to stay in the document or the
  // browser cancels the drag, so it is parked off-screen until the drag ends.
  const frozen = dragging && frozenEntries !== null && frozenPath !== path;

  // Truncation has several causes; naming the right one keeps a precise
  // query from looking like the keyword itself was too broad.
  const renderEntries = (
    list: typeof entries,
    preserveOrder = false,
  ): React.ReactNode => {
    if (view === "grid") {
      return <FileGrid entries={list} preserveOrder={preserveOrder} />;
    }
    if (view === "column") {
      // Miller columns describe a folder hierarchy; a flat search result set
      // and a virtual archive have no hierarchy, so fall back to the list.
      if (preserveOrder || isArchivePath(path)) {
        return <FileList entries={list} preserveOrder={preserveOrder} />;
      }
      return <ColumnView entries={list} />;
    }
    if (view === "gallery") {
      return <GalleryView entries={list} preserveOrder={preserveOrder} />;
    }
    return <FileList entries={list} preserveOrder={preserveOrder} />;
  };

  const truncationNotice = searchTimedOut
    ? `已扫描 ${searchScanned.toLocaleString()} 项后超时，结果可能不完整`
    : searchScanCapped
      ? `已扫描 ${searchScanned.toLocaleString()} 项，未覆盖全部位置；切到「此磁盘」或「当前文件夹」可获完整结果`
      : searchLimitReached
        ? `结果达到 ${SEARCH_RESULT_LIMIT.toLocaleString()} 条上限，可缩小关键词`
        : "搜索已停止，结果是停止前的部分结果";

  const skeletonVisible = useDelayedFlag(
    (!ready || loading) && entries.length === 0 && !error,
  );

  // Tag filtering is library-wide: show every tagged item, wherever it lives,
  // instead of narrowing the folder the user happens to be standing in.
  if (globalTagMode) {
    if (!tagSorted) {
      return (
        <div className="grid min-h-0 flex-1 place-items-center bg-mac-canvas">
          <div className="flex flex-col items-center gap-2 text-[12px] text-mac-muted">
            <Spinner size="sm" />
            正在收集所有位置中带标签的项目…
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-mac-canvas">
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-mac-line px-3 text-[11px] text-mac-muted">
          <span>全部位置</span>
          {activeTags.map((tag) => (
            <span key={tag.id} className="flex items-center gap-1">
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: tag.color }}
              />
              {tag.name}
            </span>
          ))}
          <span className="tabular-nums">· {tagSorted.length} 项</span>
          {tagLoading && <span>· 更新中…</span>}
          <button
            type="button"
            onClick={clearTagFilter}
            className="rounded-[4px] px-1.5 py-0.5 transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
          >
            清除
          </button>
        </div>
        {tagSorted.length === 0 ? (
          <div className="min-h-0 flex-1">
            <CenteredState
              icon={<Tag size={38} strokeWidth={1.4} />}
              title="没有带这些标签的项目"
              detail="标签会在所有位置中查找。给文件添加标签后，它们会出现在这里。"
              action={
                <button type="button" onClick={clearTagFilter} className={STATE_BUTTON}>
                  清除筛选
                </button>
              }
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden">
            {renderEntries(tagSorted, true)}
          </div>
        )}
      </div>
    );
  }

  if ((!ready || loading) && entries.length === 0 && !error) {
    return (
      <div className="min-h-0 flex-1 bg-mac-canvas">
        {skeletonVisible &&
          (view === "grid" ? <SkeletonGrid /> : <SkeletonList />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-0 flex-1 bg-mac-canvas">
        <CenteredState
          icon={<SFExclamationmarkTriangleFill size={38} className="text-[#ff9f0a]/80" />}
          title="无法打开此位置"
          detail={error}
          action={
            <button type="button" onClick={reload} className={STATE_BUTTON}>
              重试
            </button>
          }
        />
      </div>
    );
  }

  if (query.trim()) {
    // Streaming search: the first matches land after a few dozen milliseconds,
    // so only an empty result set shows the progress state.
    if (searching && (!results || results.length === 0)) {
      return (
        <div className="grid min-h-0 flex-1 place-items-center bg-mac-canvas">
          <div className="flex flex-col items-center gap-2 text-[12px] tabular-nums text-mac-muted">
            <Spinner size="sm" />
            <span>
              正在搜索{searchScanned > 0 ? `，已扫描 ${searchScanned.toLocaleString()} 项` : "…"}
            </span>
            <button
              type="button"
              onClick={stopSearch}
              className="rounded-[5px] px-2 py-0.5 text-[11.5px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              停止
            </button>
          </div>
        </div>
      );
    }

    if (!visibleResults) {
      return (
        <div className="min-h-0 flex-1 bg-mac-canvas">
          {view === "grid" ? <SkeletonGrid /> : <SkeletonList />}
        </div>
      );
    }

    if (visibleResults.length === 0) {
      return (
        <div className="min-h-0 flex-1 bg-mac-canvas">
          <CenteredState
            icon={<SFMagnifyingglass size={38} className="text-mac-muted/50" />}
            title={
              results && results.length > 0 && tagFilter.length > 0
                ? "搜索结果里没有带这些标签的项目"
                : `找不到 “${query.trim()}”`
            }
            detail={
              results && results.length > 0 && tagFilter.length > 0
                ? "清除标签筛选可以查看全部搜索结果。"
                : searchTimedOut
                  ? `已扫描 ${searchScanned.toLocaleString()} 项后超时，结果可能不完整。可以把搜索范围切到「当前文件夹」，或换个关键词再试。`
                  : searchScanCapped
                    ? `已扫描 ${searchScanned.toLocaleString()} 项，未覆盖全部位置。把范围切到「此磁盘」或「当前文件夹」再试。`
                    : `已扫描 ${searchScanned.toLocaleString()} 项。请尝试其他关键词，或换一个文件夹再搜索。`
            }
            action={
              tagFilter.length > 0 ? (
                <button type="button" onClick={clearTagFilter} className={STATE_BUTTON}>
                  清除标签筛选
                </button>
              ) : undefined
            }
          />
        </div>
      );
    }

    return (
      <div className="min-h-0 flex-1 overflow-hidden bg-mac-canvas">
        <div className="flex h-7 items-center gap-2 border-b border-mac-line px-3 text-[11px] text-mac-muted">
          <span className="tabular-nums">
            {visibleResults.length} 个搜索结果
          </span>
          {searching && (
            <>
              <span className="tabular-nums">
                · 搜索中，已扫描 {searchScanned.toLocaleString()} 项
              </span>
              <button
                type="button"
                onClick={stopSearch}
                className="rounded-[4px] px-1.5 py-0.5 transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                停止
              </button>
            </>
          )}
          {!searching && searchTruncated && (
            <span className="text-[#ff9f0a]">· {truncationNotice}</span>
          )}
        </div>
        {renderEntries(visibleResults, true)}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-mac-canvas">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          className="h-full"
          data-drop-root={path}
          onContextMenu={(event) => {
            if (
              event.defaultPrevented ||
              (event.target as HTMLElement).closest("[data-entry]")
            ) {
              return;
            }
            event.preventDefault();
            if (path) {
              setContextMenu({
                x: event.clientX,
                y: event.clientY,
              });
            }
          }}
          {...(folderEmpty && view === "gallery"
            ? emptyDrop.dropProps
            : {})}
        >
          {renderEntries(
            frozenEntries
              ? filterEntriesByTags(
                  frozenEntries,
                  tagAssignments,
                  tagFilter,
                )
              : visibleEntries,
          )}
        </div>

        {folderEmpty && (
          <div className="pointer-events-none absolute inset-0">
            <CenteredState
              icon={<SFFolder size={48} className="text-mac-muted/40" />}
              title={isArchivePath(path) ? "归档为空" : "文件夹为空"}
              detail={
                isArchivePath(path)
                  ? "归档内容只读，先解压再编辑。"
                  : "右键或按 Ctrl+Shift+N 新建文件夹"
              }
              action={
                !isArchivePath(path) ? (
                  <button
                    type="button"
                    onClick={() => openDialog({ kind: "new-folder" })}
                    className="pointer-events-auto h-7 rounded-[8px] border border-black/[0.14] bg-[#f7f7f9] px-3.5 text-[12.5px] font-medium text-mac-text/90 shadow-[0_0.5px_1.5px_rgba(0,0,0,0.08)] outline-none transition-colors hover:bg-[#f1f1f4] focus-visible:ring-2 focus-visible:ring-mac-blue/60 active:bg-[#e7e7ea] dark:border-white/[0.14] dark:bg-white/[0.1] dark:hover:bg-white/[0.16] dark:active:bg-white/[0.07]"
                  >
                    新建文件夹
                  </button>
                ) : null
              }
            />
          </div>
        )}

        {frozen && (
          <div className="absolute inset-0 bg-mac-canvas">
            {renderEntries(entries)}
          </div>
        )}
      </div>
    </div>
  );
}

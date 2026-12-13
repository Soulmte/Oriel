import { useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import type { DriveDto, EntryDto } from "@oriel/shared";
import {
  SFArchiveboxFill,
  SFArrowClockwise,
  SFBoltFill,
  SFCalendar,
  SFChevronDown,
  SFChevronRight,
  SFClockFill,
  SFDocumentFill,
  SFFolderFill,
  SFGearshapeFill,
  SFMagnifyingglass,
  SFPhotoFill,
  SFSparkles,
  SFTrashFill,
  SFWandAndSparkles,
} from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import { basename, formatAgo, formatBytes } from "../../lib/format";
import { dateFilters, EMPTY_SEARCH_FILTERS } from "../../lib/searchFilters";
import type { SearchFilters } from "../../lib/searchFilters";
import { DRIVE_ICONS, FALLBACK_DRIVE_ICON } from "../../lib/locationIcons";
import { MENU_SURFACE_CLASS } from "../shared/PopupMenu";
import { EntryIcon } from "../files/EntryIcon";
import {
  DriveContextMenu,
  DriveDetailsDialog,
  DriveRenameDialog,
} from "../drives/DriveDialogs";

const CARD =
  "rounded-[10px] border border-mac-line bg-black/[0.015] text-left " +
  "transition-colors duration-100 dark:bg-white/[0.025]";
const CARD_HOVER =
  "hover:bg-black/[0.04] dark:hover:bg-white/[0.06] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50";
/** Icon tile inside cards: white chip on the tinted card, ring instead of shadow. */
const ICON_TILE =
  "grid size-8 shrink-0 place-items-center rounded-[8px] bg-mac-surface " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] dark:bg-white/[0.07]";
const TOOL_BUTTON =
  "inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-mac-surface px-2.5 text-[12px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] transition-colors duration-100 " +
  "hover:bg-black/[0.04] dark:hover:bg-white/[0.08] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50";
const ICON_BUTTON =
  "grid size-6 place-items-center rounded-[5px] text-mac-muted transition-colors " +
  "hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.09] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50";

function SectionHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center gap-2 px-0.5">
      <h2 className="text-[12px] font-semibold text-mac-text/85">{title}</h2>
      {hint && <span className="truncate text-[10.5px] text-mac-muted">{hint}</span>}
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </div>
  );
}

interface SmartGroup {
  id: string;
  label: string;
  hint: string;
  Icon: typeof SFClockFill;
  tint: string;
  filters: SearchFilters;
}

/** One opened file: artwork, name, where it lives and when it was last touched. */
function RecentFileRow({
  entry,
  onOpen,
  divided,
}: {
  entry: EntryDto;
  onOpen: () => void;
  divided: boolean;
}) {
  const parts = entry.path.split(/[\\/]/).filter(Boolean);
  const folder = parts.length > 1 ? parts[parts.length - 2] : "";
  return (
    <button
      type="button"
      title={entry.path}
      onClick={onOpen}
      className={clsx(
        "group flex w-full items-center gap-3 px-3.5 py-2.5 text-left",
        "transition-colors duration-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]",
        "outline-none focus-visible:bg-black/[0.04] dark:focus-visible:bg-white/[0.06]",
        divided && "border-t border-mac-line/70",
      )}
    >
      <EntryIcon entry={entry} size={32} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] text-mac-text">
          {entry.name}
        </span>
        <span className="mt-px block truncate text-[10.5px] text-mac-muted">
          {folder} · {formatBytes(entry.size)}
        </span>
      </span>
      <span className="shrink-0 text-[10.5px] tabular-nums text-mac-muted">
        {formatAgo(entry.mtimeMs)}
      </span>
      <SFChevronRight
        size={8}
        className="shrink-0 text-mac-muted opacity-0 transition-opacity group-hover:opacity-70"
      />
    </button>
  );
}

/**
 * Finder-like start page. The sidebar already lists places and tools, so this
 * page answers the three questions it cannot: what can I search right now,
 * how much room is left, and what have I worked on lately.
 */
export function HomePage() {
  const drives = useExplorer((state) => state.drives);
  const recentFolders = useExplorer((state) => state.recentFolders);
  const recentFiles = useExplorer((state) => state.recentFiles);
  const system = useExplorer((state) => state.system);
  const navigate = useExplorer((state) => state.navigate);
  const openEntry = useExplorer((state) => state.openEntry);
  const openSearch = useExplorer((state) => state.openSearch);
  const openRecycle = useExplorer((state) => state.openRecycle);
  const openSettings = useExplorer((state) => state.openSettings);
  const openCleanup = useExplorer((state) => state.openCleanup);
  const reloadDrives = useExplorer((state) => state.loadDrives);
  const notify = useExplorer((state) => state.notify);

  const [draft, setDraft] = useState("");
  const [smartOpen, setSmartOpen] = useState(false);
  const [menu, setMenu] = useState<{
    drive: DriveDto;
    x: number;
    y: number;
  } | null>(null);
  const [detailsDrive, setDetailsDrive] = useState<DriveDto | null>(null);
  const [renamingDrive, setRenamingDrive] = useState<DriveDto | null>(null);
  const smartRef = useRef<HTMLDivElement>(null);

  const groups = useMemo<SmartGroup[]>(() => {
    const dates = dateFilters();
    const today = dates[0]?.value ?? null;
    const week = dates[1]?.value ?? null;
    return [
      {
        id: "today",
        label: "今天修改",
        hint: "今天改动过的文件",
        Icon: SFClockFill,
        tint: "text-[#ff9f0a]",
        filters: { kinds: [], date: today, size: null },
      },
      {
        id: "week",
        label: "最近 7 天",
        hint: "一周内打开或保存过",
        Icon: SFCalendar,
        tint: "text-[#0a84ff]",
        filters: { kinds: [], date: week, size: null },
      },
      {
        id: "large",
        label: "大文件",
        hint: "大于 100 MB",
        Icon: SFBoltFill,
        tint: "text-[#bf5af2]",
        filters: { kinds: [], date: null, size: ">100mb" },
      },
      {
        id: "images",
        label: "图片",
        hint: "所有磁盘中的图片",
        Icon: SFPhotoFill,
        tint: "text-[#ff6482]",
        filters: { kinds: ["image"], date: null, size: null },
      },
      {
        id: "documents",
        label: "文档",
        hint: "文档、表格与演示",
        Icon: SFDocumentFill,
        tint: "text-[#0a84ff]",
        filters: { kinds: ["document"], date: null, size: null },
      },
      {
        id: "archives",
        label: "压缩包",
        hint: "zip、7z、rar 等",
        Icon: SFArchiveboxFill,
        tint: "text-[#30b45c]",
        filters: { kinds: ["archive"], date: null, size: null },
      },
    ];
  }, []);

  useEffect(() => {
    if (!smartOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!smartRef.current?.contains(event.target as Node)) setSmartOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSmartOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [smartOpen]);

  const go = (path: string) => void navigate(path);
  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (text) openSearch(text, EMPTY_SEARCH_FILTERS, "all");
  };

  const continuePath = recentFolders[0];
  const continueName = continuePath ? basename(continuePath) : "";
  const showContinuePath =
    !!continuePath &&
    continuePath.replace(/[\\/]+$/, "") !== continueName;
  const visibleFiles = recentFiles.slice(0, 8);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-mac-canvas">
      <div className="mx-auto w-full max-w-[1060px] px-8 pb-16 pt-8">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-mac-text">
              首页
            </h1>
            <p className="mt-1 truncate text-[11.5px] text-mac-muted">
              {system?.hostname ? `${system.hostname} · ` : ""}
              搜索、磁盘与最近活动
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={TOOL_BUTTON}
              onClick={() => void openRecycle()}
            >
              <SFTrashFill size={13} className="text-mac-muted" />
              废纸篓
            </button>
            <button type="button" className={TOOL_BUTTON} onClick={openSettings}>
              <SFGearshapeFill size={13} className="text-mac-muted" />
              设置
            </button>
          </div>
        </header>

        <div ref={smartRef} className="relative mb-3">
          <form onSubmit={submitSearch}>
            <div
              className={clsx(
                "flex items-center gap-2.5 rounded-[11px] border border-mac-line bg-mac-surface px-3.5 pr-1.5",
                "shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors",
                "focus-within:border-mac-blue/60 focus-within:ring-2 focus-within:ring-mac-blue/15",
              )}
            >
              <SFMagnifyingglass size={16} className="shrink-0 text-mac-muted" />
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                aria-label="搜索所有磁盘"
                placeholder="搜索所有磁盘上的文件、文件夹和类型…"
                spellCheck={false}
                className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-mac-text outline-none placeholder:text-mac-muted/80"
              />
              <span className="hidden shrink-0 text-[10.5px] text-mac-muted sm:inline">
                所有磁盘
              </span>
              <kbd className="hidden shrink-0 rounded-[4px] border border-mac-line bg-black/[0.03] px-1.5 py-0.5 text-[10px] text-mac-muted sm:block dark:bg-white/[0.06]">
                Enter
              </kbd>
              <span className="h-[18px] w-px shrink-0 bg-mac-line" />
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={smartOpen}
                aria-label="智能搜索"
                title="按类型或时间快速筛选"
                onClick={() => setSmartOpen((open) => !open)}
                className={clsx(
                  "flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] text-mac-text",
                  "transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]",
                  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50",
                  smartOpen && "bg-black/[0.05] dark:bg-white/[0.08]",
                )}
              >
                <SFWandAndSparkles size={13} className="shrink-0 text-mac-blue" />
                <span className="hidden sm:inline">智能搜索</span>
                <SFChevronDown
                  size={8}
                  className={clsx(
                    "shrink-0 text-mac-muted transition-transform",
                    smartOpen && "rotate-180",
                  )}
                />
              </button>
            </div>
          </form>

          {smartOpen && (
            <div
              role="menu"
              aria-label="智能搜索"
              className={clsx(
                MENU_SURFACE_CLASS,
                "animate-fade-in absolute right-0 top-[calc(100%+6px)] z-[60] w-[286px]",
              )}
            >
              {groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSmartOpen(false);
                    openSearch("", group.filters, "all");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left outline-none transition-colors hover:bg-black/[0.06] focus-visible:bg-black/[0.06] dark:hover:bg-white/[0.1] dark:focus-visible:bg-white/[0.1]"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-black/[0.04] dark:bg-white/[0.07]">
                    <group.Icon size={13} className={group.tint} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] text-mac-text">
                      {group.label}
                    </span>
                    <span className="block truncate text-[10px] text-mac-muted">
                      {group.hint}
                    </span>
                  </span>
                  <SFChevronRight size={8} className="shrink-0 text-mac-muted/70" />
                </button>
              ))}
            </div>
          )}
        </div>

        {continuePath && (
          <button
            type="button"
            title={continuePath}
            onClick={() => go(continuePath)}
            className={clsx(
              CARD,
              CARD_HOVER,
              "mb-7 flex w-full items-center gap-2.5 px-3 py-2",
            )}
          >
            <SFFolderFill size={16} className="shrink-0 text-[var(--folder-tint)]" />
            <span className="shrink-0 text-[10.5px] text-mac-muted">继续浏览</span>
            <span className="min-w-0 max-w-[45%] truncate text-[12.5px] font-medium text-mac-text">
              {continueName}
            </span>
            {showContinuePath && (
              <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-mac-muted">
                {continuePath}
              </span>
            )}
            <SFChevronRight size={9} className="shrink-0 text-mac-muted" />
          </button>
        )}

        <section className="mb-7">
          <SectionHeading
            title="磁盘分区"
            hint={
              drives.length > 0
                ? `${drives.length} 个分区 · 右键查看更多`
                : undefined
            }
            action={
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  title="打开磁盘清理"
                  aria-label="打开磁盘清理"
                  onClick={openCleanup}
                  className={ICON_BUTTON}
                >
                  <SFSparkles size={11} />
                </button>
                <button
                  type="button"
                  title="重新读取磁盘容量"
                  aria-label="重新读取磁盘容量"
                  onClick={() => void reloadDrives()}
                  className={ICON_BUTTON}
                >
                  <SFArrowClockwise size={11} />
                </button>
              </div>
            }
          />
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {drives.map((drive) => {
              const icon = DRIVE_ICONS[drive.kind] ?? FALLBACK_DRIVE_ICON;
              const percent =
                drive.total > 0
                  ? Math.round((drive.used / drive.total) * 100)
                  : 0;
              const tight = percent >= 90;
              return (
                <button
                  key={drive.path}
                  type="button"
                  title={drive.path}
                  onClick={() => go(drive.path)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ drive, x: event.clientX, y: event.clientY });
                  }}
                  className={clsx(CARD, CARD_HOVER, "flex flex-col gap-2 px-3.5 py-3")}
                >
                  <span className="flex items-start gap-2.5">
                    <span className={ICON_TILE}>
                      <icon.Icon size={16} className={icon.tint} />
                    </span>
                    <span className="min-w-0 flex-1 pt-px">
                      <span className="block truncate text-[12.5px] font-medium text-mac-text">
                        {drive.label || drive.name}
                      </span>
                      <span className="mt-px block truncate text-[10.5px] text-mac-muted">
                        {formatBytes(drive.free)} 可用 · 共{" "}
                        {formatBytes(drive.total)}
                      </span>
                    </span>
                    <span
                      className={clsx(
                        "shrink-0 text-[12px] font-semibold tabular-nums",
                        tight ? "text-[#ff9f0a]" : "text-mac-text",
                      )}
                    >
                      {percent}%
                    </span>
                  </span>
                  <span className="h-[5px] overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
                    <span
                      className={clsx(
                        "block h-full rounded-full transition-[width] duration-300",
                        tight ? "bg-[#ff9f0a]" : "bg-mac-blue",
                      )}
                      style={{ width: `${Math.min(100, percent)}%` }}
                    />
                  </span>
                  {tight && (
                    <span className="text-[10px] text-[#ff9f0a]">
                      空间不足，点右上角的清理按钮释放空间
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <SectionHeading
            title="最近文件"
            hint={
              recentFiles.length > 0
                ? `${recentFiles.length} 个文件`
                : "在文件列表中双击打开的文件会记在这里"
            }
          />
          {visibleFiles.length === 0 ? (
            <div className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-mac-line px-4 py-8 text-center">
              <SFClockFill size={22} className="text-mac-muted/60" />
              <p className="text-[11.5px] text-mac-muted">
                打开过的文件会出现在这里，随时可以继续
              </p>
              <p className="text-[10.5px] text-mac-muted/70">
                也可以直接用上面的搜索框查找
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-mac-line bg-black/[0.015] dark:bg-white/[0.025]">
              {visibleFiles.map((entry, index) => (
                <RecentFileRow
                  key={entry.path}
                  entry={entry}
                  divided={index > 0}
                  onOpen={() => void openEntry(entry)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {menu && (
        <DriveContextMenu
          drive={menu.drive}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onDetails={(drive) => setDetailsDrive(drive)}
          onRename={(drive) => setRenamingDrive(drive)}
        />
      )}
      <DriveDetailsDialog
        drive={detailsDrive}
        onClose={() => setDetailsDrive(null)}
        onRename={(drive) => setRenamingDrive(drive)}
      />
      <DriveRenameDialog
        drive={renamingDrive}
        onClose={() => setRenamingDrive(null)}
        onRenamed={(label) => {
          void reloadDrives(true);
          notify(label ? `磁盘卷标已改为「${label}」` : "已清除磁盘卷标");
        }}
      />
    </div>
  );
}

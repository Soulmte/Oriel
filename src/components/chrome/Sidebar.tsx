import { useEffect, useMemo, useRef, useState } from "react";
import {
  SFPhotoOnRectangle,
  SFBoltHorizontalFill,
  SFCpu,
  SFGearshapeFill,
  SFHouseFill,
  SFMagnifyingglass,
  SFNetwork,
  SFPlus,
  SFSidebarLeft,
  SFSidebarRight,
  SFSparkles,
  SFTrashFill,
  SFXmark,
  SFXmarkBinFill,
} from "sf-symbols-lib/dualtone";
import { Meter } from "@heroui/react";
import { clsx } from "clsx";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FolderOpen,
  MonitorUp,
  Smartphone,
  Trash2,
} from "lucide-react";
import type { DriveDto } from "@oriel/shared";
import { useExplorer } from "../../store/explorer";
import type { SidebarFavorite } from "../../store/explorer";
import { useDropTarget } from "../../hooks/useDropTarget";
import { dragKind } from "../../lib/dnd";
import {
  basename,
  formatBytes,
  samePath,
  startsWithPath,
} from "../../lib/format";
import { isTauri } from "../../lib/window";
import {
  DRIVE_ICONS,
  FALLBACK_DRIVE_ICON,
  FALLBACK_SPECIAL_ICON,
  SPECIAL_ICONS,
} from "../../lib/locationIcons";
import { PopupMenu } from "../shared/PopupMenu";
import type { MenuItem } from "../shared/PopupMenu";
import { ConnectServerDialog } from "../dialogs/ConnectServerDialog";
import {
  DriveContextMenu,
  DriveDetailsDialog,
  DriveRenameDialog,
} from "../drives/DriveDialogs";

const MIN_WIDTH = 180;
const MAX_WIDTH = 320;
const DEFAULT_WIDTH = 224;
const WIDTH_KEY = "oriel:pref-sidebar-width";
const COLLAPSED_WIDTH = 60;
const COLLAPSED_KEY = "oriel:pref-sidebar-collapsed";
const SECTIONS_KEY = "oriel:pref-sidebar-folded";

const SECTION_CLASS =
  "px-2.5 pb-1 pt-4 text-[10.5px] font-semibold text-mac-muted/85";

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

function readWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampWidth(raw) : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Which expandable groups the user folded shut. */
function readFoldedSections(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SECTIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, boolean>)
      : {};
  } catch {
    return {};
  }
}

function SidebarItem({
  active,
  icon,
  label,
  title,
  trailing,
  onSelect,
  dropPath,
  compact = false,
  onContextMenu,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  /** Full path or extra detail, shown on hover. */
  title?: string;
  /** Small muted text on the right, e.g. free space. */
  trailing?: React.ReactNode;
  onSelect: () => void;
  /** When set, dropping items on this row moves them into that folder. */
  dropPath?: string;
  /** Icon-only rail mode. */
  compact?: boolean;
  onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const dropPaths = useExplorer((state) => state.dropPaths);
  const go = useExplorer((state) => state.go);
  const nativeDrop = useExplorer((state) =>
    dropPath ? state.nativeDropPath === dropPath : false,
  );
  const tauri = isTauri();

  const drop = useDropTarget({
    enabled: Boolean(dropPath),
    onDrop: (paths, event) => {
      if (dropPath) void dropPaths(paths, dropPath, dragKind(event));
    },
    onHover: () => {
      if (dropPath) go(dropPath);
    },
  });

  return (
    <button
      type="button"
      onClick={onSelect}
      onContextMenu={onContextMenu}
      title={title ?? label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      data-drop-path={dropPath}
      {...(tauri ? {} : drop.dropProps)}
      className={clsx(
        "group flex items-center rounded-[6px] text-left text-[13px] leading-4 transition-colors duration-100",
        compact
          ? "mx-auto size-8 justify-center"
          : "h-7 w-full gap-2.5 px-2",
        "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/60",
        drop.active || nativeDrop
          ? "bg-mac-blue/25 ring-1 ring-inset ring-mac-blue"
          : active
            ? "bg-mac-blue/[0.14] text-mac-text dark:bg-mac-blue/[0.22]"
            : "text-mac-text hover:bg-black/[0.05] dark:hover:bg-white/[0.06]",
      )}
    >
      <span
        className={clsx(
          "grid shrink-0 place-items-center rounded-[6px] bg-black/[0.05] dark:bg-white/[0.08]",
          compact ? "size-6" : "size-[22px]",
        )}
      >
        {icon}
      </span>
      {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!compact && trailing && (
        <span className="shrink-0 text-[10px] tabular-nums text-mac-muted">
          {trailing}
        </span>
      )}
    </button>
  );
}


export function Sidebar() {
  const route = useExplorer((state) => state.route);
  const path = useExplorer((state) => state.path);
  const layout = useExplorer((state) => state.layout);
  const paneActivePath = useExplorer((state) => state.paneActivePath);
  const specials = useExplorer((state) => state.specials);
  const sidebarFavorites = useExplorer((state) => state.sidebarFavorites);
  const drives = useExplorer((state) => state.drives);
  const devices = useExplorer((state) => state.devices);
  const loadDrives = useExplorer((state) => state.loadDrives);
  const notify = useExplorer((state) => state.notify);
  const openDeviceLocation = useExplorer((state) => state.openDeviceLocation);
  const savedSearches = useExplorer((state) => state.savedSearches);
  const runSavedSearch = useExplorer((state) => state.runSavedSearch);
  const removeSavedSearch = useExplorer((state) => state.removeSavedSearch);
  const openDialog = useExplorer((state) => state.openDialog);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const go = useExplorer((state) => state.go);
  const openSettings = useExplorer((state) => state.openSettings);
  const openRecycle = useExplorer((state) => state.openRecycle);
  const openHome = useExplorer((state) => state.openHome);
  const openProcesses = useExplorer((state) => state.openProcesses);
  const openPorts = useExplorer((state) => state.openPorts);
  const openCleanup = useExplorer((state) => state.openCleanup);
  const openUninstaller = useExplorer((state) => state.openUninstaller);
  const openImageBed = useExplorer((state) => state.openImageBed);
  const layoutEpoch = useExplorer((state) => state.layoutEpoch);
  const favoriteFolders = useExplorer((state) => state.favoriteFolders);
  const addFavorite = useExplorer((state) => state.addFavorite);
  const removeFavorite = useExplorer((state) => state.removeFavorite);
  const moveFavorite = useExplorer((state) => state.moveFavorite);
  const sidebarSections = useExplorer((state) => state.sidebarSections);
  const hiddenSpecialFolders = useExplorer(
    (state) => state.hiddenSpecialFolders,
  );
  const tagDefinitions = useExplorer((state) => state.tagDefinitions);
  const tagAssignments = useExplorer((state) => state.tagAssignments);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const toggleTagFilter = useExplorer((state) => state.toggleTagFilter);
  const clearTagFilter = useExplorer((state) => state.clearTagFilter);
  const reveal = useExplorer((state) => state.reveal);
  const displayPath = layout === "1" ? path : paneActivePath || path;

  const [width, setWidth] = useState(readWidth);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [foldedSections, setFoldedSections] =
    useState<Record<string, boolean>>(readFoldedSections);
  const toggleSection = (id: string) => {
    setFoldedSections((previous) => {
      const next = { ...previous, [id]: !previous[id] };
      try {
        localStorage.setItem(SECTIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  };
  const [favoriteMenu, setFavoriteMenu] = useState<{
    x: number;
    y: number;
    id: string;
  } | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [savedMenu, setSavedMenu] = useState<{
    x: number;
    y: number;
    id: string;
  } | null>(null);
  const [driveMenu, setDriveMenu] = useState<{
    x: number;
    y: number;
    drive: DriveDto;
  } | null>(null);
  const [driveDetails, setDriveDetails] = useState<DriveDto | null>(null);
  const [driveRename, setDriveRename] = useState<DriveDto | null>(null);
  const [draggingFavoriteId, setDraggingFavoriteId] = useState<string | null>(
    null,
  );
  const favoriteListRef = useRef<HTMLDivElement | null>(null);
  const favoriteDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const suppressFavoriteClick = useRef(false);
  const widthRef = useRef(width);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  widthRef.current = width;

  const visibleSpecials = useMemo(
    () =>
      specials.filter(
        (folder) => !hiddenSpecialFolders.includes(folder.id),
      ),
    [specials, hiddenSpecialFolders],
  );

  // Counts describe the whole tagged library, not just the visible folder.
  const tagCounts = useMemo(() => {
    const counts = Object.fromEntries(
      tagDefinitions.map((tag) => [tag.id, 0]),
    ) as Record<string, number>;
    for (const tags of Object.values(tagAssignments)) {
      for (const tag of tags) {
        if (tag in counts) counts[tag] += 1;
      }
    }
    return counts;
  }, [tagDefinitions, tagAssignments]);

  const currentDrive = useMemo(() => {
    if (!displayPath) return undefined;
    return drives
      .filter((drive) => startsWithPath(displayPath, drive.path, platform))
      .sort((a, b) => b.path.length - a.path.length)[0];
  }, [drives, displayPath, platform]);

  // Two unlabelled volumes are both called “本地磁盘”; the drive letter is the
  // only thing that tells them apart, so add it when the label is ambiguous.
  const driveLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const drive of drives) {
      const label = drive.label || drive.name;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const labels = new Map<string, string>();
    for (const drive of drives) {
      const label = drive.label || drive.name;
      labels.set(
        drive.path,
        (counts.get(label) ?? 0) > 1 ? `${label} (${drive.name})` : label,
      );
    }
    return labels;
  }, [drives]);

  const usage = currentDrive?.total
    ? Math.min(100, Math.max(0, (currentDrive.used / currentDrive.total) * 100))
    : 0;
  const meterColor: "accent" | "warning" =
    usage >= 90 ? "warning" : "accent";

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // The rail still works for this session.
      }
      return next;
    });
  };

  const favoriteLabel = (favorite: SidebarFavorite) =>
    favorite.name.trim() || basename(favorite.path) || favorite.path;

  const favoriteIcon = (favorite: SidebarFavorite) => {
    const drive = drives.find((item) =>
      samePath(item.path, favorite.path, platform),
    );
    if (drive) {
      const icon = DRIVE_ICONS[drive.kind] ?? FALLBACK_DRIVE_ICON;
      return <icon.Icon size={16} className={clsx("shrink-0", icon.tint)} />;
    }
    const special = specials.find((item) =>
      samePath(item.path, favorite.path, platform),
    );
    const spec = special
      ? SPECIAL_ICONS[special.icon] ?? FALLBACK_SPECIAL_ICON
      : FALLBACK_SPECIAL_ICON;
    return <spec.Icon size={16} className={clsx("shrink-0", spec.tint)} />;
  };

  const canFavorite = route === "files" && Boolean(displayPath);
  const addCurrentFolder = () => {
    if (canFavorite && displayPath) addFavorite(displayPath);
  };

  const manageTags = () => {
    try {
      localStorage.setItem("oriel:pref-settings-section", "tags");
    } catch {
      // The settings page still opens on its default section.
    }
    openSettings();
  };

  const startFavoriteDrag = (
    event: React.PointerEvent<HTMLDivElement>,
    id: string,
  ) => {
    if (event.button !== 0) return;
    suppressFavoriteClick.current = false;
    favoriteDragRef.current = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  };

  const moveFavoriteDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = favoriteDragRef.current;
    if (!drag) return;
    if (!drag.moved) {
      if (
        Math.abs(event.clientX - drag.startX) < 4 &&
        Math.abs(event.clientY - drag.startY) < 4
      ) {
        return;
      }
      drag.moved = true;
      setDraggingFavoriteId(drag.id);
      document.body.style.userSelect = "none";
      // Capture on the list, not the row: reordering moves the row in the DOM
      // and would drop its pointer capture after the first swap.
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer already released: the drag ends on the next move.
      }
    }

    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-favorite-id]"),
    ).filter((node) => node.dataset.favoriteId !== drag.id);
    let target = rows.length;
    for (let index = 0; index < rows.length; index += 1) {
      const rect = rows[index].getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        target = index;
        break;
      }
    }
    moveFavorite(drag.id, target);
  };

  const endFavoriteDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = favoriteDragRef.current;
    favoriteDragRef.current = null;
    setDraggingFavoriteId(null);
    document.body.style.userSelect = "";
    if (!drag) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    suppressFavoriteClick.current = drag.moved;
    if (drag.moved) {
      // If the drag ended outside the row, no click follows to consume the flag.
      window.setTimeout(() => {
        suppressFavoriteClick.current = false;
      }, 0);
    }
  };

  const selectFavorite = (favorite: SidebarFavorite) => {
    if (suppressFavoriteClick.current) {
      suppressFavoriteClick.current = false;
      return;
    }
    go(favorite.path);
  };

  const favoriteMenuItems: MenuItem[] = (() => {
    if (!favoriteMenu) return [];
    const index = favoriteFolders.findIndex(
      (item) => item.id === favoriteMenu.id,
    );
    const favorite = favoriteFolders[index];
    if (!favorite) return [];
    return [
      {
        id: "favorite-open",
        label: "打开",
        icon: <FolderOpen className="size-3.5" />,
        onSelect: () => go(favorite.path),
      },
      {
        id: "favorite-reveal",
        label: "在资源管理器中显示",
        icon: <MonitorUp className="size-3.5" />,
        onSelect: () => void reveal(favorite.path),
      },
      { id: "favorite-sep-1", separator: true },
      {
        id: "favorite-up",
        label: "上移",
        icon: <ArrowUp className="size-3.5" />,
        disabled: index <= 0,
        onSelect: () => moveFavorite(favorite.id, index - 1),
      },
      {
        id: "favorite-down",
        label: "下移",
        icon: <ArrowDown className="size-3.5" />,
        disabled: index >= favoriteFolders.length - 1,
        onSelect: () => moveFavorite(favorite.id, index + 1),
      },
      { id: "favorite-sep-2", separator: true },
      {
        id: "favorite-remove",
        label: "从收藏中移除",
        icon: <Trash2 className="size-3.5" />,
        danger: true,
        onSelect: () => removeFavorite(favorite.id),
      },
    ];
  })();

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || collapsed) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-released pointer: dragging still works via events.
    }
    dragRef.current = { startX: event.clientX, startWidth: width };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const moveResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setWidth(clampWidth(drag.startWidth + (event.clientX - drag.startX)));
  };

  const endResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore: the pointer was already released.
    }
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    try {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
    } catch {
      // Storage disabled: the width just will not persist.
    }
  };

  useEffect(() => {
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []);

  // "重置布局" in the settings bumps this counter.
  useEffect(() => {
    if (layoutEpoch === 0) return;
    setWidth(DEFAULT_WIDTH);
    setCollapsed(false);
    try {
      localStorage.setItem(WIDTH_KEY, String(DEFAULT_WIDTH));
      localStorage.setItem(COLLAPSED_KEY, "0");
    } catch {
      // Ignore.
    }
  }, [layoutEpoch]);

  const sectionSeparator = (
    <div className="mx-2 mb-1.5 mt-2 h-px bg-mac-line" aria-hidden="true" />
  );

  return (
    <aside
      style={{ width: collapsed ? COLLAPSED_WIDTH : width }}
      className="relative flex shrink-0 flex-col border-r border-mac-line bg-mac-sidebar/85 backdrop-blur-2xl"
    >
      <div
        className={clsx(
          "flex shrink-0 items-center px-2 pt-2",
          collapsed ? "justify-center" : "justify-end",
        )}
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "展开边栏" : "收起边栏"}
          title={collapsed ? "展开边栏" : "收起边栏"}
          className="grid size-6 place-items-center rounded-[5px] text-mac-muted outline-none transition-colors hover:bg-black/[0.06] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.09]"
        >
          {collapsed ? <SFSidebarRight size={13} /> : <SFSidebarLeft size={13} />}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-1">
        <div className="mb-0.5 flex flex-col gap-0.5">
          <SidebarItem
            active={route === "home"}
            label="首页"
            title="搜索、磁盘与最近活动"
            onSelect={openHome}
            compact={collapsed}
            icon={<SFHouseFill size={16} className="shrink-0 text-[var(--folder-tint)]" />}
          />
        </div>

        {sidebarSections.pinned && favoriteFolders.length > 0 && (
          <>
        {collapsed ? sectionSeparator : (
          <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-4">
            <p className="text-[10.5px] font-semibold text-mac-muted/85">
              我的收藏
            </p>
            <button
              type="button"
              onClick={addCurrentFolder}
              disabled={!canFavorite}
              aria-label="添加当前文件夹到收藏"
              title="添加当前文件夹到收藏"
              className="grid size-[15px] shrink-0 place-items-center rounded-[3px] text-mac-muted/70 outline-none transition-colors hover:bg-black/[0.07] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 disabled:opacity-30 dark:hover:bg-white/[0.1]"
            >
              <SFPlus size={8} />
            </button>
          </div>
        )}
        <div
          ref={favoriteListRef}
          onPointerMove={moveFavoriteDrag}
          onPointerUp={endFavoriteDrag}
          onPointerCancel={endFavoriteDrag}
          className="flex flex-col gap-0.5"
        >
          {favoriteFolders.map((favorite) => (
            <div
              key={favorite.id}
              data-favorite-id={favorite.id}
              onPointerDown={(event) => startFavoriteDrag(event, favorite.id)}
              className={clsx(
                draggingFavoriteId === favorite.id && "opacity-55",
              )}
            >
              <SidebarItem
                active={
                  route === "files" &&
                  samePath(displayPath, favorite.path, platform)
                }
                label={favoriteLabel(favorite)}
                title={`${favorite.path} · 拖动排序，右键管理`}
                dropPath={favorite.path}
                onSelect={() => selectFavorite(favorite)}
                compact={collapsed}
                icon={favoriteIcon(favorite)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setFavoriteMenu({
                    x: event.clientX,
                    y: event.clientY,
                    id: favorite.id,
                  });
                }}
              />
            </div>
          ))}
        </div>
          </>
        )}

        {sidebarFavorites &&
          sidebarSections.favorites &&
          visibleSpecials.length > 0 && (
          <>
            {collapsed ? sectionSeparator : <p className={SECTION_CLASS}>常用位置</p>}
            <div className="flex flex-col gap-0.5">
              {visibleSpecials.map((folder) => {
                const spec = SPECIAL_ICONS[folder.icon] ?? FALLBACK_SPECIAL_ICON;
                const active =
                  route === "files" && samePath(displayPath, folder.path, platform);
                return (
                  <SidebarItem
                    key={folder.id}
                    active={active}
                    label={folder.name}
                    title={folder.path}
                    dropPath={folder.path}
                    onSelect={() => go(folder.path)}
                    compact={collapsed}
                    icon={
                      <spec.Icon size={16} className={clsx("shrink-0", spec.tint)} />
                    }
                  />
                );
              })}
            </div>
          </>
        )}

        {sidebarSections.locations && (
          <>
            {collapsed ? sectionSeparator : <p className={SECTION_CLASS}>位置</p>}
            <div className="flex flex-col gap-0.5">
              {drives.length === 0 && !collapsed && (
                <p className="px-2 py-1 text-[11px] text-mac-muted">未检测到磁盘</p>
              )}
          {drives.map((drive) => {
            const active =
              route === "files" && currentDrive?.path === drive.path;
            const icon = DRIVE_ICONS[drive.kind] ?? FALLBACK_DRIVE_ICON;
            const filled = drive.total > 0;
            const percent = filled
              ? Math.round((drive.used / drive.total) * 100)
              : 0;
            const detail = filled
              ? `${drive.name} · 可用 ${formatBytes(drive.free)} / 共 ${formatBytes(drive.total)}`
              : drive.name;

            return (
              <SidebarItem
                key={drive.path}
                active={active}
                label={driveLabels.get(drive.path) ?? drive.label ?? drive.name}
                title={detail}
                dropPath={drive.path}
                onSelect={() => go(drive.path)}
                compact={collapsed}
                icon={<icon.Icon size={16} className={clsx("shrink-0", icon.tint)} />}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setDriveMenu({
                    x: event.clientX,
                    y: event.clientY,
                    drive,
                  });
                }}
                trailing={
                  filled ? (
                    <span
                      className={clsx(
                        percent >= 90 && "font-medium text-[#ff9f0a]",
                      )}
                    >
                      {formatBytes(drive.free)}
                    </span>
                  ) : undefined
                }
              />
            );
          })}

          {devices.map((device) => (
            <SidebarItem
              key={device.id}
              active={false}
              label={device.name || device.manufacturer || "移动设备"}
              title={[device.manufacturer, device.description]
                .filter(Boolean)
                .join(" · ") || "在此电脑中浏览设备"}
              onSelect={() => void openDeviceLocation()}
              compact={collapsed}
              icon={<Smartphone size={16} className="shrink-0 text-[#30d158]" />}
            />
          ))}

          <SidebarItem
            active={false}
            label="连接服务器…"
            title="映射 SMB / 网络共享"
            onSelect={() => setConnectOpen(true)}
            compact={collapsed}
            icon={<SFNetwork size={16} className="shrink-0 text-[#5e5ce6]" />}
          />

          <SidebarItem
            active={route === "recycle"}
            label="废纸篓"
            title="Windows 回收站"
            onSelect={() => void openRecycle()}
            compact={collapsed}
            icon={<SFTrashFill size={16} className="shrink-0 text-[#98989f]" />}
          />
            </div>
          </>
        )}

        {sidebarSections.tags && (
          <>
            {collapsed ? (
              sectionSeparator
            ) : (
              <div className="flex items-center gap-1 px-2.5 pb-1 pt-4">
                <button
                  type="button"
                  onClick={() => toggleSection("tags")}
                  aria-expanded={!foldedSections.tags}
                  title={foldedSections.tags ? "展开标签" : "收起标签"}
                  className="flex min-w-0 items-center gap-1 rounded-[3px] text-left text-[10.5px] font-semibold text-mac-muted/85 outline-none transition-colors hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60"
                >
                  <ChevronDown
                    className={clsx(
                      "size-3 shrink-0 transition-transform",
                      foldedSections.tags && "-rotate-90",
                    )}
                  />
                  标签
                </button>
                {tagFilter.length > 0 && (
                  <button
                    type="button"
                    onClick={clearTagFilter}
                    aria-label="清除标签筛选"
                    title="清除标签筛选"
                    className="grid size-[15px] shrink-0 place-items-center rounded-[3px] text-mac-muted/70 outline-none transition-colors hover:bg-black/[0.07] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.1]"
                  >
                    <SFXmark size={7} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={manageTags}
                  aria-label="管理标签"
                  title="管理标签"
                  className="grid size-[15px] shrink-0 place-items-center rounded-[3px] text-mac-muted/70 outline-none transition-colors hover:bg-black/[0.07] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.1]"
                >
                  <SFGearshapeFill size={8} />
                </button>
              </div>
            )}
            {(!foldedSections.tags || collapsed) && (
            <div className="flex flex-col gap-0.5">
              {tagDefinitions.map((tag) => (
                <SidebarItem
                  key={tag.id}
                  active={tagFilter.includes(tag.id)}
                  label={tag.name}
                  title={`${tag.name}${
                    tagCounts[tag.id] > 0 ? ` · ${tagCounts[tag.id]} 项` : ""
                  } · 点击筛选`}
                  onSelect={() => toggleTagFilter(tag.id)}
                  compact={collapsed}
                  icon={
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                  }
                  trailing={
                    tagCounts[tag.id] > 0 ? tagCounts[tag.id] : undefined
                  }
                />
              ))}
              {tagDefinitions.length === 0 && !collapsed && (
                <button
                  type="button"
                  onClick={manageTags}
                  className="flex h-7 items-center rounded-[6px] px-2 text-left text-[11px] text-mac-muted outline-none transition-colors hover:bg-black/[0.04] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.05]"
                >
                  管理标签…
                </button>
              )}
            </div>
            )}
          </>
        )}

        {savedSearches.length > 0 && (
          <>
            {collapsed ? (
              sectionSeparator
            ) : (
              <div className="flex items-center px-2.5 pb-1 pt-4">
                <button
                  type="button"
                  onClick={() => toggleSection("searches")}
                  aria-expanded={!foldedSections.searches}
                  title={foldedSections.searches ? "展开搜索" : "收起搜索"}
                  className="flex min-w-0 items-center gap-1 rounded-[3px] text-left text-[10.5px] font-semibold text-mac-muted/85 outline-none transition-colors hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60"
                >
                  <ChevronDown
                    className={clsx(
                      "size-3 shrink-0 transition-transform",
                      foldedSections.searches && "-rotate-90",
                    )}
                  />
                  搜索
                </button>
              </div>
            )}
            {(!foldedSections.searches || collapsed) && (
              <div className="flex flex-col gap-0.5">
                {savedSearches.map((item) => (
                  <SidebarItem
                    key={item.id}
                    active={false}
                    label={item.name}
                    title={item.query || "仅筛选条件"}
                    onSelect={() => runSavedSearch(item.id)}
                    compact={collapsed}
                    icon={
                      <SFMagnifyingglass
                        size={16}
                        className="shrink-0 text-[#0a84ff]"
                      />
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setSavedMenu({
                        x: event.clientX,
                        y: event.clientY,
                        id: item.id,
                      });
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {sidebarSections.tools && (
          <>
            {collapsed ? (
              sectionSeparator
            ) : (
              <div className="flex items-center px-2.5 pb-1 pt-4">
                <button
                  type="button"
                  onClick={() => toggleSection("tools")}
                  aria-expanded={!foldedSections.tools}
                  title={foldedSections.tools ? "展开工具" : "收起工具"}
                  className="flex min-w-0 items-center gap-1 rounded-[3px] text-left text-[10.5px] font-semibold text-mac-muted/85 outline-none transition-colors hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60"
                >
                  <ChevronDown
                    className={clsx(
                      "size-3 shrink-0 transition-transform",
                      foldedSections.tools && "-rotate-90",
                    )}
                  />
                  工具
                </button>
              </div>
            )}
            {(!foldedSections.tools || collapsed) && (
            <div className="flex flex-col gap-0.5">
              <SidebarItem
                active={route === "processes"}
                label="进程管理器"
                title="查看全部进程、内存、CPU，结束进程树"
                onSelect={openProcesses}
                compact={collapsed}
                icon={<SFCpu size={16} className="shrink-0 text-[#5e5ce6]" />}
              />
              <SidebarItem
                active={route === "ports"}
                label="端口进程"
                title="查看并结束占用端口的进程"
                onSelect={openPorts}
                compact={collapsed}
                icon={<SFBoltHorizontalFill size={16} className="shrink-0 text-[#ff9f0a]" />}
              />
              <SidebarItem
                active={route === "cleanup"}
                label="磁盘清理"
                title="分析 C 盘占用并清理临时文件、缓存与回收站"
                onSelect={openCleanup}
                compact={collapsed}
                icon={<SFSparkles size={16} className="shrink-0 text-[#30d158]" />}
              />
              <SidebarItem
                active={route === "uninstaller"}
                label="卸载工具"
                title="运行卸载程序，并清理注册表与文件残留"
                onSelect={openUninstaller}
                compact={collapsed}
                icon={<SFXmarkBinFill size={16} className="shrink-0 text-[#ff453a]" />}
              />
              <SidebarItem
                active={route === "imagebed"}
                label="图床"
                title="整理图片上传队列，集中管理链接"
                onSelect={openImageBed}
                compact={collapsed}
                icon={<SFPhotoOnRectangle size={16} className="shrink-0 text-[#bf5af2]" />}
              />
            </div>
            )}
          </>
        )}
      </div>

      <div
        className={clsx(
          "flex flex-col gap-2 border-t border-mac-line",
          collapsed ? "items-center p-2" : "p-2.5 pt-2",
        )}
      >
        {!collapsed && currentDrive && currentDrive.total > 0 && (
          <div
            role="button"
            tabIndex={0}
            title={`${currentDrive.name} · 已用 ${formatBytes(currentDrive.used)} / 共 ${formatBytes(currentDrive.total)}`}
            onClick={() => go(currentDrive.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                go(currentDrive.path);
              }
            }}
            className="cursor-default rounded-[8px] border border-mac-line bg-mac-surface/70 p-2.5 outline-none transition-colors hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]"
          >
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-mac-text">
                {currentDrive.label || currentDrive.name}
              </span>
              <span
                className={clsx(
                  "shrink-0 text-[10.5px] tabular-nums text-mac-muted",
                  usage >= 90 && "text-[#ff9f0a]",
                )}
              >
                {Math.round(usage)}%
              </span>
            </div>
            <Meter
              aria-label="磁盘使用情况"
              value={usage}
              size="sm"
              color={meterColor}
              className="mt-1.5 w-full gap-1"
            >
              <Meter.Track className="h-[4px] rounded-full bg-black/[0.09] dark:bg-white/12">
                <Meter.Fill className="rounded-full" />
              </Meter.Track>
            </Meter>
            <div className="mt-1 flex items-center justify-between text-[10px] tabular-nums text-mac-muted">
              <span>已用 {formatBytes(currentDrive.used)}</span>
              <span>可用 {formatBytes(currentDrive.free)}</span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={openSettings}
          aria-current={route === "settings" ? "page" : undefined}
          title="设置"
          aria-label="设置"
          className={clsx(
            "flex items-center rounded-[6px] text-[13px] transition-colors duration-100",
            collapsed ? "mx-auto size-8 justify-center" : "h-7 w-full gap-2.5 px-2",
            "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/60",
            route === "settings"
              ? "bg-mac-blue/[0.14] text-mac-text dark:bg-mac-blue/[0.22]"
              : "text-mac-text hover:bg-black/[0.05] dark:hover:bg-white/[0.06]",
          )}
        >
          <span className="grid size-[22px] shrink-0 place-items-center rounded-[6px] bg-black/[0.05] dark:bg-white/[0.08]">
            <SFGearshapeFill size={16} className="shrink-0 text-[#98989f]" />
          </span>
          {!collapsed && <span>设置</span>}
        </button>
      </div>

      {favoriteMenu && (
        <PopupMenu
          x={favoriteMenu.x}
          y={favoriteMenu.y}
          items={favoriteMenuItems}
          onClose={() => setFavoriteMenu(null)}
          minWidth={192}
        />
      )}

      {driveMenu && (
        <DriveContextMenu
          drive={driveMenu.drive}
          x={driveMenu.x}
          y={driveMenu.y}
          onClose={() => setDriveMenu(null)}
          onDetails={(drive) => setDriveDetails(drive)}
          onRename={(drive) => setDriveRename(drive)}
        />
      )}

      <DriveDetailsDialog
        drive={driveDetails}
        onClose={() => setDriveDetails(null)}
        onRename={(drive) => setDriveRename(drive)}
      />
      <DriveRenameDialog
        drive={driveRename}
        onClose={() => setDriveRename(null)}
        onRenamed={(label) => {
          void loadDrives(true);
          notify(label ? `磁盘卷标已改为「${label}」` : "已清除磁盘卷标");
        }}
      />

      {savedMenu && (
        <PopupMenu
          x={savedMenu.x}
          y={savedMenu.y}
          items={[
            {
              id: "saved-open",
              label: "打开",
              icon: <FolderOpen className="size-3.5" />,
              onSelect: () => runSavedSearch(savedMenu.id),
            },
            {
              id: "saved-rename",
              label: "重命名…",
              onSelect: () => {
                const item = savedSearches.find(
                  (entry) => entry.id === savedMenu.id,
                );
                if (item) {
                  openDialog({
                    kind: "save-search",
                    id: item.id,
                    suggested: item.name,
                  });
                }
              },
            },
            { id: "saved-sep", separator: true },
            {
              id: "saved-remove",
              label: "删除",
              icon: <Trash2 className="size-3.5" />,
              danger: true,
              onSelect: () => removeSavedSearch(savedMenu.id),
            },
          ]}
          onClose={() => setSavedMenu(null)}
          minWidth={176}
        />
      )}

      <ConnectServerDialog
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
      />

      {/* Drag handle: resize the sidebar like the preview panel. */}
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整侧边栏宽度"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => {
            setWidth(DEFAULT_WIDTH);
            try {
              localStorage.setItem(WIDTH_KEY, String(DEFAULT_WIDTH));
            } catch {
              // Ignore.
            }
          }}
          className="group absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize"
        >
          <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-mac-blue/50 group-active:bg-mac-blue" />
        </div>
      )}
    </aside>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Layers, X, XCircle } from "lucide-react";
import { SFFolderFill, SFPlus, SFXmark } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import { basename } from "../../lib/format";
import { shortcutLabel } from "../../lib/shortcuts";
import { PopupMenu, type MenuItem } from "../shared/PopupMenu";

interface DragState {
  id: string;
  startX: number;
  startY: number;
  moved: boolean;
}

interface TabMenuState {
  x: number;
  y: number;
  tabId: string;
}

/** `\\wsl.localhost\<distro>` / `\\wsl$\<distro>`, with or without the slash. */
const WSL_ROOT = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+\\?$/i;

function pathSegments(path: string): string[] {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
}

/** A tab's own name plus the parent segments used to tell duplicates apart. */
function tabTitleParts(path: string): { base: string; parents: string[] } {
  const segments = pathSegments(path);
  if (WSL_ROOT.test(path)) {
    // The distro name is the useful parent when several WSL tabs are open.
    return { base: "WSL", parents: segments };
  }
  return { base: basename(path) || path, parents: segments.slice(0, -1) };
}

/**
 * Titles for the strip. A name shared by several tabs gets the shortest parent
 * suffix that tells them apart: `edge` becomes `edge — Data`, then
 * `edge — D:\project` when the parents collide too.
 */
function tabTitles(tabs: { id: string; path: string }[]): Map<string, string> {
  const items = tabs.map((tab) => ({ id: tab.id, ...tabTitleParts(tab.path) }));
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const key = item.base.toLowerCase();
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const titles = new Map<string, string>();
  for (const list of groups.values()) {
    if (list.length === 1) {
      titles.set(list[0].id, list[0].base);
      continue;
    }
    for (const item of list) {
      let depth = 1;
      let suffix = item.parents.slice(-depth).join("\\");
      const shared = () =>
        list.some(
          (other) =>
            other !== item &&
            other.parents.slice(-depth).join("\\").toLowerCase() ===
              suffix.toLowerCase(),
        );
      while (depth < item.parents.length && shared()) {
        depth += 1;
        suffix = item.parents.slice(-depth).join("\\");
      }
      titles.set(item.id, suffix ? `${item.base} — ${suffix}` : item.base);
    }
  }
  return titles;
}

/** Finder-style tab strip; hidden while the window is on any non-file route. */
export function TabBar({ inline = false }: { inline?: boolean }) {
  const tabs = useExplorer((state) => state.tabs);
  const activeTabId = useExplorer((state) => state.activeTabId);
  const switchTab = useExplorer((state) => state.switchTab);
  const closeTab = useExplorer((state) => state.closeTab);
  const closeTabs = useExplorer((state) => state.closeTabs);
  const openTab = useExplorer((state) => state.openTab);
  const moveTab = useExplorer((state) => state.moveTab);
  const shortcutOverrides = useExplorer((state) => state.shortcutOverrides);

  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<TabMenuState | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const titles = useMemo(() => tabTitles(tabs), [tabs]);

  const updateEdges = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const left = strip.scrollLeft > 1;
    const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    setEdges((previous) =>
      previous.left === left && previous.right === right
        ? previous
        : { left, right },
    );
  }, []);

  useEffect(() => {
    updateEdges();
    const strip = stripRef.current;
    if (!strip) return;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [updateEdges, tabs.length]);

  // Keep the active tab in view when the strip scrolls horizontally.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activeTabId) return;
    const node = strip.querySelector<HTMLElement>(
      `[data-tab-id="${activeTabId}"]`,
    );
    if (!node) return;
    const padding = 8;
    const stripRect = strip.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    if (nodeRect.left < stripRect.left + padding) {
      strip.scrollLeft = Math.max(
        0,
        strip.scrollLeft - (stripRect.left + padding - nodeRect.left),
      );
    } else if (nodeRect.right > stripRect.right - padding) {
      strip.scrollLeft +=
        nodeRect.right - stripRect.right + padding;
    }
    updateEdges();
  }, [activeTabId, tabs, updateEdges]);

  // The context menu is local state rather than the explorer's menu, so Escape
  // must be consumed here before the global shortcut closes a panel behind it.
  useEffect(() => {
    if (!menu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [menu]);

  if (tabs.length === 0) return null;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0) return;
    // Never start a reorder from the close button.
    if ((event.target as HTMLElement).closest("[data-tab-close]")) return;
    drag.current = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    // Pointer capture is deferred until the pointer actually moves: capturing
    // here retargets the click to the strip, so plain clicks never reached the
    // tab button and switching tabs did nothing.
  };

  const onDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved) {
      if (
        Math.abs(event.clientX - state.startX) < 4 &&
        Math.abs(event.clientY - state.startY) < 4
      ) {
        return;
      }
      state.moved = true;
      setDraggingId(state.id);
      // Capture on the strip, not the tab: reordering moves the tab node in the
      // DOM and would drop its pointer capture after the first swap.
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer was already released; the drag simply ends next move.
      }
    }

    const strip = event.currentTarget;
    const others = Array.from(
      strip.querySelectorAll<HTMLElement>("[data-tab]"),
    ).filter((node) => node.dataset.tabId !== state.id);

    // Insert before the first tab whose midpoint is to the right of the pointer.
    let target = others.length;
    for (let index = 0; index < others.length; index += 1) {
      const rect = others[index].getBoundingClientRect();
      if (event.clientX < rect.left + rect.width / 2) {
        target = index;
        break;
      }
    }
    moveTab(state.id, target);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    drag.current = null;
    setDraggingId(null);
    if (!state) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    // The click that follows a real drag must not also switch tabs.
    suppressClick.current = state.moved;
  };

  const openMenu = (event: React.MouseEvent, tabId: string) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, tabId });
  };

  const menuItems: MenuItem[] = (() => {
    if (!menu) return [];
    const index = tabs.findIndex((tab) => tab.id === menu.tabId);
    if (index < 0) return [];
    const close = (ids: string[]) => {
      setMenu(null);
      if (ids.length > 0) closeTabs(ids);
    };
    return [
      {
        id: "close",
        label: "关闭标签页",
        icon: <X className="size-3.5" />,
        shortcut: shortcutLabel("close-tab", shortcutOverrides),
        onSelect: () => close([menu.tabId]),
      },
      { id: "close-sep-1", separator: true },
      {
        id: "close-others",
        label: "关闭其他标签页",
        icon: <Layers className="size-3.5" />,
        disabled: tabs.length <= 1,
        onSelect: () =>
          close(tabs.filter((tab) => tab.id !== menu.tabId).map((tab) => tab.id)),
      },
      {
        id: "close-left",
        label: "关闭左侧标签页",
        icon: <ChevronLeft className="size-3.5" />,
        disabled: index === 0,
        onSelect: () => close(tabs.slice(0, index).map((tab) => tab.id)),
      },
      {
        id: "close-right",
        label: "关闭右侧标签页",
        icon: <ChevronRight className="size-3.5" />,
        disabled: index === tabs.length - 1,
        onSelect: () => close(tabs.slice(index + 1).map((tab) => tab.id)),
      },
      { id: "close-sep-2", separator: true },
      {
        id: "close-all",
        label: "全部关闭",
        icon: <XCircle className="size-3.5" />,
        onSelect: () => close(tabs.map((tab) => tab.id)),
      },
    ];
  })();

  return (
    <div
      className={clsx(
        "flex min-w-0 items-center gap-1",
        inline
          ? "h-full max-w-full"
          : "h-9 shrink-0 border-b border-mac-line bg-black/[0.035] px-2 pt-1.5 dark:bg-white/[0.04]",
      )}
    >
      <div className="relative min-w-0 flex-1">
        <div
          ref={stripRef}
          role="tablist"
          aria-label="标签页"
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onScroll={updateEdges}
          onWheel={(event) => {
            const strip = event.currentTarget;
            if (strip.scrollWidth <= strip.clientWidth) return;
            const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
            if (delta === 0) return;
            strip.scrollLeft += delta;
            event.preventDefault();
          }}
          onContextMenu={(event) => {
            // Right-clicking the empty part of the strip acts on the active tab.
            if ((event.target as HTMLElement).closest("[data-tab]")) return;
            const active = tabs.find((tab) => tab.id === activeTabId);
            if (active) openMenu(event, active.id);
          }}
          className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            const title = titles.get(tab.id) ?? (basename(tab.path) || tab.path);
            const dragging = draggingId === tab.id;
            return (
              <div
                key={tab.id}
                data-tab
                data-tab-id={tab.id}
                onPointerDown={(event) => startDrag(event, tab.id)}
                onContextMenu={(event) => openMenu(event, tab.id)}
                className={clsx(
                  "group relative flex h-7 min-w-[104px] max-w-[240px] shrink touch-none items-center gap-1.5 rounded-[7px] pl-2 pr-1 text-[12px] transition-colors",
                  active
                    ? "bg-mac-surface font-medium text-mac-text shadow-[0_1px_2px_rgba(0,0,0,0.10)] ring-1 ring-black/[0.05] dark:bg-white/[0.14] dark:text-white dark:ring-white/[0.08]"
                    : "text-mac-muted hover:bg-black/[0.045] hover:text-mac-text dark:hover:bg-white/[0.07]",
                  dragging && "opacity-60",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={tab.path}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    switchTab(tab.id);
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      closeTab(tab.id);
                    }
                  }}
                  className="flex h-full min-w-0 flex-1 cursor-default items-center gap-1.5 text-left outline-none"
                >
                  <SFFolderFill
                    size={12}
                    className="shrink-0 text-[var(--folder-tint)]"
                  />
                  <span className="truncate">{title}</span>
                </button>
                <button
                  type="button"
                  data-tab-close
                  aria-label={`关闭 ${title}`}
                  title={`关闭标签页 (${shortcutLabel("close-tab", shortcutOverrides)})`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => closeTab(tab.id)}
                  className={clsx(
                    "grid size-4 shrink-0 place-items-center rounded-[3px] text-mac-muted transition-opacity hover:bg-black/[0.08] hover:text-mac-text dark:hover:bg-white/[0.12]",
                    active ? "opacity-60 hover:opacity-100" : "opacity-0 group-hover:opacity-100",
                  )}
                >
                  <SFXmark size={8} />
                </button>
              </div>
            );
          })}
        </div>

        {edges.left && (
          <button
            type="button"
            aria-label="向左滚动标签页"
            title="向左滚动"
            onClick={() =>
              stripRef.current?.scrollBy({ left: -180, behavior: "smooth" })
            }
            className="absolute left-0 top-1/2 z-10 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-mac-surface/95 text-mac-muted shadow-[0_0_0_1px_var(--color-mac-line)] backdrop-blur-sm transition-colors hover:text-mac-text"
          >
            <ChevronLeft className="size-3" />
          </button>
        )}
        {edges.right && (
          <button
            type="button"
            aria-label="向右滚动标签页"
            title="向右滚动"
            onClick={() =>
              stripRef.current?.scrollBy({ left: 180, behavior: "smooth" })
            }
            className="absolute right-0 top-1/2 z-10 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-mac-surface/95 text-mac-muted shadow-[0_0_0_1px_var(--color-mac-line)] backdrop-blur-sm transition-colors hover:text-mac-text"
          >
            <ChevronRight className="size-3" />
          </button>
        )}
      </div>

      <button
        type="button"
        aria-label="新建标签页"
        title={`新建标签页 (${shortcutLabel("new-tab", shortcutOverrides)})`}
        onClick={() => void openTab()}
        className="grid size-6 shrink-0 self-center place-items-center rounded-[6px] text-mac-muted outline-none transition-colors hover:bg-black/[0.06] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.09]"
      >
        <SFPlus size={11} />
      </button>

      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
          minWidth={216}
        />
      )}
    </div>
  );
}

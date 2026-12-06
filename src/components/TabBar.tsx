import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Layers, X, XCircle } from "lucide-react";
import { SFFolderFill, SFPlus, SFXmark } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../store/explorer";
import { basename } from "../lib/format";
import { PopupMenu, type MenuItem } from "./PopupMenu";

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

/** Finder-style tab strip; hidden while the window is on any non-file route. */
export function TabBar({ inline = false }: { inline?: boolean }) {
  const tabs = useExplorer((state) => state.tabs);
  const activeTabId = useExplorer((state) => state.activeTabId);
  const switchTab = useExplorer((state) => state.switchTab);
  const closeTab = useExplorer((state) => state.closeTab);
  const closeTabs = useExplorer((state) => state.closeTabs);
  const openTab = useExplorer((state) => state.openTab);
  const moveTab = useExplorer((state) => state.moveTab);

  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<TabMenuState | null>(null);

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
        shortcut: "Ctrl+W",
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
      role="tablist"
      aria-label="标签页"
      onPointerMove={onDragMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onContextMenu={(event) => {
        // Right-clicking the empty part of the strip acts on the active tab.
        if ((event.target as HTMLElement).closest("[data-tab]")) return;
        const active = tabs.find((tab) => tab.id === activeTabId);
        if (active) openMenu(event, active.id);
      }}
      className={clsx(
        "flex items-center gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        inline
          ? "h-full min-w-0 max-w-full overflow-x-auto"
          : "h-9 shrink-0 items-stretch border-b border-mac-line bg-mac-chrome/40 px-2 pt-1.5",
      )}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        const title = basename(tab.path) || tab.path;
        const dragging = draggingId === tab.id;
        return (
          <div
            key={tab.id}
            data-tab
            data-tab-id={tab.id}
            onPointerDown={(event) => startDrag(event, tab.id)}
            onContextMenu={(event) => openMenu(event, tab.id)}
            className={clsx(
              "group flex h-7 max-w-[220px] min-w-[112px] shrink-0 touch-none items-center gap-1 pl-2 pr-1 text-[12px] transition-colors",
              inline ? "rounded-[6px]" : "rounded-t-[7px]",
              active
                ? inline
                  ? "bg-mac-surface text-mac-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "bg-mac-surface text-mac-text shadow-[0_-1px_2px_rgba(0,0,0,0.06)]"
                : "text-mac-muted hover:bg-black/[0.045] hover:text-mac-text dark:hover:bg-white/[0.06]",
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
              title="关闭标签页 (Ctrl+W)"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => closeTab(tab.id)}
              className={clsx(
                "grid size-4 shrink-0 place-items-center rounded-[3px] text-mac-muted transition-opacity hover:bg-black/[0.08] hover:text-mac-text dark:hover:bg-white/[0.12]",
                active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <SFXmark size={8} />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        aria-label="新建标签页"
        title="新建标签页 (Ctrl+T)"
        onClick={() => void openTab()}
        className={clsx(
          "grid size-6 shrink-0 place-items-center rounded-[6px] text-mac-muted outline-none transition-colors hover:bg-black/[0.06] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.09]",
          inline ? "my-1" : "mb-1 self-center",
        )}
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

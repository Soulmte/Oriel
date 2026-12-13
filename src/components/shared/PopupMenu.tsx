import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { Check, ChevronRight } from "lucide-react";

export interface MenuItem {
  id: string;
  label?: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  /** Native tooltip, e.g. why a shell verb cannot be expanded inline. */
  title?: string;
  separator?: boolean;
  /** Nested entries (shell submenus such as 7-Zip or 发送到). */
  children?: MenuItem[];
  /** Toggle rows (tags) keep the menu open and reflect their new state. */
  keepOpen?: boolean;
  onSelect?: () => void;
}

/** The icon row at the top of a context menu (Edit / Copy / Cut / Delete). */
export interface QuickAction {
  id: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** Shared shell of the menu box, also used by the settings preview. */
export const MENU_SURFACE_CLASS =
  "rounded-[10px] border border-black/10 bg-[#fbfbfd] p-1 shadow-[0_18px_50px_rgba(0,0,0,0.28)] dark:border-white/10 dark:bg-[#2c2c2e]";

const SUBMENU_WIDTH = 220;
const VIEWPORT_PADDING = 8;
/** Grace period so a diagonal mouse path does not close the flyout. */
const CLOSE_DELAY = 140;

/**
 * One menu row (`preview` renders the same look without hover feedback).
 * Rows with `children` own a nested `MenuSurface`, so hovering a *child* row
 * cannot clear the parent's open state (that was closing the flyout on hover).
 */
export function MenuItemRow({
  item,
  index,
  preview = false,
  onSelect,
  onOpenSubmenu,
  onCancelClose,
  onScheduleClose,
  open = false,
  depth = 0,
  container,
}: {
  item: MenuItem;
  index: number;
  preview?: boolean;
  onSelect?: () => void;
  onOpenSubmenu?: (id: string | null) => void;
  onCancelClose?: () => void;
  onScheduleClose?: () => void;
  open?: boolean;
  depth?: number;
  /** Where to portal submenus; a modal's subtree, not <body>, when inside one. */
  container?: HTMLElement;
}) {
  const wrapper = useRef<HTMLDivElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; maxHeight: number } | null>(
    null,
  );
  const submenu = item.children && item.children.length > 0;

  /**
   * The flyout is portalled to <body> so a scrolling parent menu cannot clip it.
   * Position comes from the row's rect, clamped to the viewport on every edge.
   */
  useLayoutEffect(() => {
    if (!open || !submenu) {
      setBox(null);
      return;
    }
    const row = wrapper.current;
    const panel = flyout.current;
    if (!row) return;

    const rect = row.getBoundingClientRect();
    const width = panel?.offsetWidth || SUBMENU_WIDTH;
    const maxHeight = window.innerHeight - VIEWPORT_PADDING * 2;
    const height = Math.min(panel?.scrollHeight ?? 0, maxHeight);

    const flip = rect.right + width > window.innerWidth - VIEWPORT_PADDING;
    const left = flip
      ? Math.max(VIEWPORT_PADDING, rect.left - width + 8)
      : Math.min(rect.right - 8, window.innerWidth - width - VIEWPORT_PADDING);

    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(rect.top - 5, window.innerHeight - VIEWPORT_PADDING - height),
    );

    setBox({ left, top, maxHeight });
  }, [open, submenu, item.children]);

  if (item.separator) {
    return (
      <div
        className="mx-1 my-1 h-px bg-black/[0.08] dark:bg-white/10"
        aria-hidden="true"
        data-index={index}
      />
    );
  }

  const row = (
    <button
      type="button"
      role="menuitem"
      aria-haspopup={submenu ? "menu" : undefined}
      aria-expanded={submenu ? open : undefined}
      tabIndex={preview ? -1 : undefined}
      title={item.title}
      disabled={item.disabled}
      onMouseEnter={() => {
        onCancelClose?.();
        onOpenSubmenu?.(submenu ? item.id : null);
      }}
      onClick={
        preview
          ? submenu
            ? () => onOpenSubmenu?.(open ? null : item.id)
            : undefined
          : () => {
              if (item.disabled) return;
              if (submenu) {
                onOpenSubmenu?.(open ? null : item.id);
                return;
              }
              item.onSelect?.();
              if (!item.keepOpen) onSelect?.();
            }
      }
      className={clsx(
        "flex w-full items-center gap-2 rounded-[5px] px-2 py-[5px] text-left text-[13px] leading-4 outline-none",
        preview && "cursor-default",
        item.disabled
          ? "opacity-40"
          : preview
            ? item.danger
              ? "text-[#ff453a]"
              : ""
            : item.danger
              ? "menu-item-danger text-[#ff453a]"
              : "menu-item-accent text-mac-text",
        open && !preview && !item.danger && "is-open",
      )}
    >
      <span className="grid size-4 shrink-0 place-items-center">{item.icon}</span>
      <span className="flex-1 truncate">{item.label}</span>
      {item.checked && <Check className="size-3.5" strokeWidth={2.6} />}
      {item.shortcut && (
        <span className="ml-4 text-[11px] opacity-50">{item.shortcut}</span>
      )}
      {submenu && (
        <ChevronRight
          className={clsx("size-3.5 shrink-0 opacity-60", item.shortcut && "ml-1")}
          strokeWidth={2.2}
        />
      )}
    </button>
  );

  if (!submenu) return row;

  return (
    <div
      ref={wrapper}
      className="relative"
      onMouseEnter={onCancelClose}
      onMouseLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        onScheduleClose?.();
      }}
    >
      {row}
      {open &&
        createPortal(
          <div
            ref={flyout}
            role="menu"
            aria-label={item.label}
            data-menu-surface
            onMouseEnter={onCancelClose}
            onMouseLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
                return;
              }
              onScheduleClose?.();
            }}
            style={{
              left: box?.left ?? -9999,
              top: box?.top ?? -9999,
              width: SUBMENU_WIDTH,
              maxHeight: box?.maxHeight,
            }}
            className={clsx(
              MENU_SURFACE_CLASS,
              "fixed z-[110] min-w-[200px] overflow-y-auto",
            )}
          >
            <MenuSurface
              items={item.children!}
              preview={preview}
              onSelect={onSelect}
              depth={depth + 1}
              container={container}
            />
          </div>,
          container ?? document.body,
        )}
    </div>
  );
}

/** A menu list; each surface tracks its own open flyout. */
export function MenuSurface({
  items,
  preview,
  onSelect,
  depth = 0,
  container,
}: {
  items: MenuItem[];
  preview: boolean;
  onSelect?: () => void;
  depth?: number;
  container?: HTMLElement;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  /**
   * One close timer per menu level. Each row used to own its own timer, so a
   * row you had just left could fire while the next row was opening and close
   * that flyout — submenus then failed to appear most of the time.
   */
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setOpenId(null);
    }, CLOSE_DELAY);
  };

  const openSubmenu = (id: string | null) => {
    cancelClose();
    setOpenId(id);
  };

  useEffect(() => () => cancelClose(), []);

  return (
    <>
      {items.map((item, index) => (
        <MenuItemRow
          key={item.id ?? `item-${index}`}
          item={item}
          index={index}
          preview={preview}
          onSelect={onSelect}
          onOpenSubmenu={openSubmenu}
          onCancelClose={cancelClose}
          onScheduleClose={scheduleClose}
          open={openId === item.id}
          depth={depth}
          container={container}
        />
      ))}
    </>
  );
}

export function PopupMenu({
  x,
  y,
  items,
  quickActions,
  onClose,
  minWidth = 208,
  zIndex = 100,
  above = false,
  container,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  quickActions?: QuickAction[];
  onClose: () => void;
  minWidth?: number;
  /** Anchor the menu's bottom edge at `y` so it opens upwards. */
  above?: boolean;
  /** Raise it above a modal: HeroUI's backdrop sits at 100000. */
  zIndex?: number;
  /**
   * Portal target. A modal marks everything outside its subtree `inert`, so a
   * menu opened from inside a dialog must mount inside that dialog instead of
   * on <body> or it would be unclickable.
   */
  container?: HTMLElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x, y });
  /**
   * Shell verbs arrive a moment after the menu opens. Replacing the list while
   * the pointer is inside would move the hovered row (and close its submenu),
   * so the update waits until the pointer leaves the menu.
   */
  const [hovered, setHovered] = useState(false);
  const [shownItems, setShownItems] = useState(items);
  const [shownQuick, setShownQuick] = useState(quickActions);

  useEffect(() => {
    if (!hovered) {
      setShownItems(items);
      setShownQuick(quickActions);
      return;
    }
    // Shell verbs arrive late and change the row list; replacing it while the
    // pointer is inside would move the hovered row. Tag toggles only change
    // `checked`, so a same-shape update is safe and keeps the submenu open.
    setShownItems((previous) => {
      const sameShape =
        previous.length === items.length &&
        previous.every((item, index) => item.id === items[index]?.id);
      if (!sameShape) return previous;
      // Same rows: only replace the array when a visible field really changed
      // (tag toggles update `checked`). A new array identity otherwise made the
      // menu re-render on every store event while the pointer was inside.
      const changed = previous.some((item, index) => {
        const next = items[index];
        return (
          !next ||
          item.checked !== next.checked ||
          item.label !== next.label ||
          item.disabled !== next.disabled
        );
      });
      return changed ? items : previous;
    });
  }, [items, quickActions, hovered]);

  // A menu at a new click point always starts from the freshest content.
  useEffect(() => {
    setShownItems(items);
    setShownQuick(quickActions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const nextX = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const anchorY = above ? y - rect.height : y;
    const nextY = Math.max(8, Math.min(anchorY, window.innerHeight - rect.height - 8));
    setPosition((prev) =>
      prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY },
    );
  }, [x, y, above, shownItems]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (ref.current?.contains(target as Node)) return;
      // Flyouts are portalled to <body>; a click inside one is still "inside".
      if (target?.closest("[data-menu-surface]")) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onScroll = (event: Event) => {
      // Scrolling inside the menu (a long submenu) must not dismiss it.
      if (ref.current?.contains(event.target as Node)) return;
      if ((event.target as HTMLElement | null)?.closest?.("[data-menu-surface]")) return;
      onClose();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onScroll, true);

    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-menu-surface
      style={{
        left: position.x,
        top: position.y,
        minWidth,
        maxHeight: `calc(100vh - ${VIEWPORT_PADDING * 2}px)`,
        zIndex,
      }}
      className={clsx(
        "animate-fade-in fixed overflow-y-auto",
        MENU_SURFACE_CLASS,
      )}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={(event) => {
        // Moving into a portalled submenu is still "inside" the menu.
        const next = event.relatedTarget as Element | null;
        if (next?.closest?.("[data-menu-surface]")) return;
        setHovered(false);
      }}
    >
      {shownQuick && shownQuick.length > 0 && (
        <div className="mb-1 grid grid-cols-4 gap-0.5 border-b border-black/[0.07] px-1 pb-1.5 dark:border-white/10">
          {shownQuick.slice(0, 4).map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={action.disabled}
              onClick={() => {
                if (action.disabled) return;
                action.onSelect();
                onClose();
              }}
              className={clsx(
                "flex flex-col items-center gap-1 rounded-[6px] px-1 py-1.5 text-[10.5px] leading-none transition-colors",
                action.disabled && "opacity-35",
                action.danger
                  ? "text-[#ff453a] hover:bg-[#ff453a]/10"
                  : "text-mac-text hover:bg-black/[0.06] dark:hover:bg-white/10",
              )}
            >
              <span className="grid size-4 place-items-center">{action.icon}</span>
              <span className="whitespace-nowrap">{action.label}</span>
            </button>
          ))}
        </div>
      )}
      <MenuSurface
        items={shownItems}
        preview={false}
        onSelect={onClose}
        container={container}
      />
    </div>,
    container ?? document.body,
  );
}

/** Static menu used by the settings preview (same rows, no actions). */
export function MenuPreview({
  items,
  quickActions,
  label,
}: {
  items: MenuItem[];
  quickActions?: QuickAction[];
  label?: string;
}) {
  return (
    <div
      role="menu"
      aria-label={label}
      data-menu-surface
      className={clsx(MENU_SURFACE_CLASS, "max-h-[70vh] overflow-y-auto")}
    >
      {quickActions && quickActions.length > 0 && (
        <div className="mb-1 grid grid-cols-4 gap-0.5 border-b border-black/[0.07] px-1 pb-1.5 dark:border-white/10">
          {quickActions.slice(0, 4).map((action) => (
            <div
              key={action.id}
              aria-hidden="true"
              className={clsx(
                "flex flex-col items-center gap-1 rounded-[6px] px-1 py-1.5 text-[10.5px] leading-none",
                action.disabled && "opacity-35",
                action.danger ? "text-[#ff453a]" : "text-mac-text",
              )}
            >
              <span className="grid size-4 place-items-center">{action.icon}</span>
              <span className="whitespace-nowrap">{action.label}</span>
            </div>
          ))}
        </div>
      )}
      <MenuSurface items={items} preview />
    </div>
  );
}

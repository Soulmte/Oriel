import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import { Archive, ChevronDown, ChevronLeft, ChevronRight, Copy, HardDrive, Layers, Plus, X, XCircle } from "lucide-react";
import type { DriveDto } from "@oriel/shared";
import { useExplorer } from "../../store/explorer";
import { basename } from "../../lib/format";
import { isArchivePath, parseArchivePath } from "../../lib/archivePath";
import { shortcutLabel } from "../../lib/shortcuts";
import { FolderIcon } from "../files/FolderIcon";
import { PopupMenu, type MenuItem } from "../shared/PopupMenu";
import "./tabs.css";

interface TabMenu {
  x: number;
  y: number;
  tabId?: string;
}

function describe(path: string, drives: DriveDto[]) {
  const drive = drives.find(d => d.path.toLowerCase() === path.toLowerCase());
  if (drive) {
    const letter = drive.name.replace(/[\\/]+$/, "");
    const name = drive.label && drive.label !== letter ? `${drive.label} (${letter})` : letter;
    return { name, parents: [], icon: <HardDrive size={15} aria-hidden /> };
  }
  if (isArchivePath(path)) {
    const { archive, inner } = parseArchivePath(path);
    const name = inner ? `${basename(archive)} › ${basename(inner)}` : basename(archive);
    return { name, parents: archive.split(/[\\/]/).slice(0, -1), icon: <Archive size={15} aria-hidden /> };
  }
  const parts = path.split(/[\\/]/).filter(Boolean);
  const wsl = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+\\?$/i.test(path);
  return {
    name: wsl ? `WSL · ${parts.at(-1)}` : basename(path) || path,
    parents: parts.slice(0, -1),
    icon: <FolderIcon size={16} />,
  };
}

/** Disambiguate equal names with the shortest unique parent, then number exact copies. */
function describeTabs(tabs: { id: string; path: string }[], drives: DriveDto[]) {
  const items = tabs.map(tab => ({ ...tab, ...describe(tab.path, drives) }));
  const counts = new Map<string, number>();
  return items.map(item => {
    const peers = items.filter(other => other.name.toLowerCase() === item.name.toLowerCase() && other.path !== item.path);
    let label = item.name;
    for (let depth = 1; peers.length && depth <= item.parents.length; depth++) {
      const suffix = item.parents.slice(-depth).join("\\");
      label = `${item.name} — ${suffix}`;
      if (!peers.some(peer => peer.parents.slice(-depth).join("\\").toLowerCase() === suffix.toLowerCase())) break;
    }
    const count = (counts.get(label) ?? 0) + 1;
    counts.set(label, count);
    return { ...item, label: count > 1 ? `${label} (${count})` : label };
  });
}

export function TabBar({ inline = false }: { inline?: boolean }) {
  const tabs = useExplorer(state => state.tabs);
  const drives = useExplorer(state => state.drives);
  const activeId = useExplorer(state => state.activeTabId);
  const loading = useExplorer(state => state.loading);
  const switchTab = useExplorer(state => state.switchTab);
  const closeTab = useExplorer(state => state.closeTab);
  const closeTabs = useExplorer(state => state.closeTabs);
  const openTab = useExplorer(state => state.openTab);
  const moveTab = useExplorer(state => state.moveTab);
  const shortcuts = useExplorer(state => state.shortcutOverrides);
  const items = useMemo(() => describeTabs(tabs, drives), [tabs, drives]);
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; pointer: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState("");
  const [menu, setMenu] = useState<TabMenu | null>(null);
  const [overflow, setOverflow] = useState(false);

  useLayoutEffect(() => {
    const node = strip.current;
    if (!node) return;
    const measure = () => {
      // Account for the overview button itself, so it disappears once all tabs fit.
      const available = node.clientWidth + (overflow ? 32 : 0);
      setOverflow(node.scrollWidth > available + 1);
      if (!dragging) node.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY || event.deltaX || node.scrollWidth <= node.clientWidth) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 24 : 1);
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      node.removeEventListener("wheel", wheel);
    };
  }, [items, activeId, dragging, overflow]);

  useEffect(() => {
    if (!menu) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setMenu(null);
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [menu]);

  function endDrag() {
    drag.current = null;
    setDragging("");
  }

  function onDragMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    if (!(event.buttons & 1)) return endDrag();
    const node = event.currentTarget;
    if (!state.moved) {
      if (Math.abs(event.clientX - state.x) < 5) return;
      state.moved = true;
      setDragging(state.id);
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        endDrag();
        return;
      }
    }
    const rect = node.getBoundingClientRect();
    if (event.clientX < rect.left + 24) node.scrollLeft -= 16;
    else if (event.clientX > rect.right - 24) node.scrollLeft += 16;
    const others = Array.from(node.querySelectorAll<HTMLElement>("[data-tab]")).filter(el => el.dataset.tabId !== state.id);
    const index = others.findIndex(el => {
      const box = el.getBoundingClientRect();
      return event.clientX < box.left + box.width / 2;
    });
    moveTab(state.id, index < 0 ? others.length : index);
  }

  function onTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const next = { ArrowLeft: (index + items.length - 1) % items.length,
      ArrowRight: (index + 1) % items.length, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    void switchTab(items[next].id);
    strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  function menuItems(): MenuItem[] {
    if (!menu) return [];
    if (!menu.tabId) return items.map(item => ({
      id: item.id, label: item.label, title: item.path, checked: item.id === activeId,
      icon: item.icon, onSelect: () => void switchTab(item.id),
    }));
    const index = items.findIndex(tab => tab.id === menu.tabId);
    const tab = items[index];
    if (!tab) return [];
    const close = (list: typeof items) => closeTabs(list.map(item => item.id));
    return [
      { id: "duplicate", label: "复制标签页", icon: <Copy size={14} />, onSelect: () => void openTab(tab.path) },
      { id: "sep", separator: true },
      { id: "close", label: "关闭标签页", icon: <X size={14} />, shortcut: shortcutLabel("close-tab", shortcuts), onSelect: () => closeTab(tab.id) },
      { id: "others", label: "关闭其他标签页", icon: <Layers size={14} />, disabled: items.length < 2, onSelect: () => close(items.filter(item => item.id !== tab.id)) },
      { id: "left", label: "关闭左侧标签页", icon: <ChevronLeft size={14} />, disabled: !index, onSelect: () => close(items.slice(0, index)) },
      { id: "right", label: "关闭右侧标签页", icon: <ChevronRight size={14} />, disabled: index === items.length - 1, onSelect: () => close(items.slice(index + 1)) },
      { id: "all", label: "全部关闭", icon: <XCircle size={14} />, onSelect: () => close(items) },
    ];
  }

  if (!items.length) return null;
  return (
    <div data-no-drag className={clsx("tab-bar", !inline && "h-9 border-b border-mac-line px-2")}
      style={{ width: inline ? items.length * 171 + 31 : undefined }}>
      <div ref={strip} className="tab-strip" role="tablist" aria-label="标签页"
        onPointerMove={onDragMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        onLostPointerCapture={endDrag} onPointerLeave={() => { if (!drag.current?.moved) endDrag(); }}
        onContextMenu={event => {
          event.preventDefault();
          const tab = (event.target as Element).closest<HTMLElement>("[data-tab]");
          setMenu({ x: event.clientX, y: event.clientY, tabId: tab?.dataset.tabId ?? activeId });
        }}>
        {items.map((tab, index) => {
          const active = tab.id === activeId;
          return (
            <div key={tab.id} data-tab data-tab-id={tab.id} data-active={active} data-dragging={dragging === tab.id}
              className="browser-tab"
              onPointerDown={event => {
                if (event.button !== 0 || (event.target as Element).closest("[data-tab-close]")) return;
                drag.current = { id: tab.id, x: event.clientX, pointer: event.pointerId, moved: false };
              }}
              onAuxClick={event => { if (event.button === 1) { event.preventDefault(); closeTab(tab.id); } }}>
              <button type="button" role="tab" tabIndex={active ? 0 : -1} aria-selected={active}
                aria-busy={active && loading} title={tab.path} onKeyDown={event => onTabKey(event, index)}
                onClick={() => void switchTab(tab.id)}>
                <span className="tab-symbol">{tab.icon}</span>
                <span className="min-w-0 truncate">{tab.label}</span>
              </button>
              <button type="button" data-tab-close tabIndex={active ? 0 : -1} aria-label={`关闭 ${tab.label}`}
                title={`关闭标签页 (${shortcutLabel("close-tab", shortcuts)})`} onClick={() => closeTab(tab.id)}>
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" className="tab-action" aria-label="新建标签页"
        title={`新建标签页 (${shortcutLabel("new-tab", shortcuts)})`} onClick={() => void openTab()}><Plus size={16} /></button>
      {overflow && <button type="button" className="tab-action" aria-label="所有标签页" aria-haspopup="menu"
        aria-expanded={!!menu && !menu.tabId} title={`所有标签页 (${tabs.length})`}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({ x: Math.max(8, rect.right - 230), y: rect.bottom + 5 });
        }}><ChevronDown size={15} /></button>}
      {menu && <PopupMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} minWidth={220} />}
    </div>
  );
}

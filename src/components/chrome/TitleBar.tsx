import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { basename } from "../../lib/format";
import { isArchivePath, parseArchivePath } from "../../lib/archivePath";
import { TabBar } from "./TabBar";
import {
  closeWindow,
  minimizeWindow,
  onMaximizedChange,
  startWindowDrag,
  toggleMaximizeWindow,
} from "../../lib/window";

/** Crisp caption glyphs; restore is two overlapping squares so it reads as "not maximized". */
function WindowGlyph({
  kind,
}: {
  kind: "minimize" | "maximize" | "restore" | "close";
}) {
  const common = {
    width: 11,
    height: 11,
    viewBox: "0 0 12 12",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.15,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind === "minimize") {
    return (
      <svg {...common}>
        <path d="M2.6 6h6.8" />
      </svg>
    );
  }
  if (kind === "maximize") {
    return (
      <svg {...common}>
        <rect x="2.4" y="2.4" width="7.2" height="7.2" rx="1.5" />
      </svg>
    );
  }
  if (kind === "restore") {
    return (
      <svg {...common}>
        <rect x="4.1" y="1.8" width="6.1" height="6.1" rx="1.3" />
        <rect x="1.8" y="4.1" width="6.1" height="6.1" rx="1.3" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3.1 3.1l5.8 5.8M8.9 3.1l-5.8 5.8" />
    </svg>
  );
}

/**
 * Window controls kept on the right, but drawn like macOS ones: a small,
 * borderless glyph in a 26px pill that only shows a surface on hover. No
 * traffic-light colours — the close button just warms up slightly.
 */
function CaptionButton({
  label,
  onPress,
  danger,
  children,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onPress}
      className={clsx(
        "grid size-[26px] place-items-center rounded-[6px] text-mac-text/65",
        "transition-colors duration-100 outline-none",
        "focus-visible:ring-2 focus-visible:ring-mac-blue/50",
        danger
          ? "hover:bg-[#ff3b30]/12 hover:text-[#ff3b30] active:bg-[#ff3b30]/18 dark:hover:bg-[#ff3b30]/20"
          : "hover:bg-black/[0.07] hover:text-mac-text active:bg-black/[0.11] dark:hover:bg-white/[0.1] dark:active:bg-white/[0.16]",
      )}
    >
      {children}
    </button>
  );
}

export function TitleBar() {
  const route = useExplorer((state) => state.route);
  const path = useExplorer((state) => state.path);
  const layout = useExplorer((state) => state.layout);
  const paneActivePath = useExplorer((state) => state.paneActivePath);
  const drives = useExplorer((state) => state.drives);
  const tabs = useExplorer((state) => state.tabs);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const tagDefinitions = useExplorer((state) => state.tagDefinitions);
  const displayPath = layout === "1" ? path : paneActivePath || path;
  const [maximized, setMaximized] = useState(false);
  /**
   * Dragging starts only after the pointer moves: a plain mousedown must stay
   * a click so double-click-to-maximize keeps working.
   */
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const onDragMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, input, [data-no-drag]")) return;
    dragStart.current = { x: event.clientX, y: event.clientY };
  };

  const onDragMouseMove = (event: React.MouseEvent) => {
    const start = dragStart.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) < 4 &&
      Math.abs(event.clientY - start.y) < 4
    ) {
      return;
    }
    dragStart.current = null;
    void startWindowDrag();
  };

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void onMaximizedChange((value) => {
      if (!cancelled) setMaximized(value);
    }).then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const title = useMemo(() => {
    if (route === "settings") return "设置";
    if (route === "recycle") return "废纸篓";
    if (route === "home") return "首页";
    if (route === "processes") return "进程管理器";
    if (route === "ports") return "端口进程";
    if (route === "cleanup") return "磁盘清理";
    if (route === "uninstaller") return "卸载工具";
    if (route === "duplicates") return "重复文件";
    if (route === "imagebed") return "图床";
    if (route === "files" && tagFilter.length > 0) {
      const names = tagDefinitions
        .filter((tag) => tagFilter.includes(tag.id))
        .map((tag) => tag.name);
      if (names.length > 0) return `标签：${names.join("、")}`;
    }
    if (!displayPath) return "Oriel";
    if (isArchivePath(displayPath)) {
      const { archive, inner } = parseArchivePath(displayPath);
      const archiveName = basename(archive);
      const leaf = inner.split("\\").filter(Boolean).pop();
      return leaf ? `${archiveName} › ${leaf}` : archiveName;
    }
    const drive = drives.find(
      (item) => item.path.toLowerCase() === displayPath.toLowerCase(),
    );
    if (drive) return drive.label || drive.name;
    return basename(displayPath);
  }, [route, displayPath, drives, tagFilter, tagDefinitions]);

  return (
    <header
      data-titlebar
      onMouseDown={onDragMouseDown}
      onMouseMove={onDragMouseMove}
      onMouseUp={() => {
        dragStart.current = null;
      }}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        void toggleMaximizeWindow();
      }}
      className="relative flex h-[40px] shrink-0 items-center border-b border-mac-line bg-mac-chrome/85 pl-2 backdrop-blur-2xl"
    >
      {route === "files" && layout === "1" && tabs.length > 0 ? (
        <div className="flex h-full min-w-0 flex-1 items-center">
          <div data-no-drag className="flex h-full min-w-0 items-center">
            <TabBar inline />
          </div>
          {/* Everything right of the tabs drags the window; 24 px stay free
              even when the strip is full, so the bar never becomes stuck. */}
          <div className="h-full min-w-6 flex-1 shrink-0" />
        </div>
      ) : (
        <>
          <div className="h-full min-w-4 flex-1" />
          <div className="pointer-events-none absolute inset-x-0 text-center">
            <div className="mx-auto max-w-[52%] truncate text-[12.5px] font-medium text-mac-text/85">
              {title}
            </div>
          </div>
        </>
      )}

      <div className="flex h-full items-center gap-0.5 pr-2">
        <CaptionButton label="最小化" onPress={() => void minimizeWindow()}>
          <WindowGlyph kind="minimize" />
        </CaptionButton>
        <CaptionButton
          label={maximized ? "还原" : "最大化"}
          onPress={() => void toggleMaximizeWindow()}
        >
          <WindowGlyph kind={maximized ? "restore" : "maximize"} />
        </CaptionButton>
        <CaptionButton
          label="关闭"
          danger
          onPress={() => void closeWindow()}
        >
          <WindowGlyph kind="close" />
        </CaptionButton>
      </div>
    </header>
  );
}

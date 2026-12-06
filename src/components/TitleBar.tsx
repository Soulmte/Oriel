import { useMemo } from "react";
import type { ReactNode } from "react";
import { SFMinus, SFSquare, SFXmark } from "sf-symbols-lib/dualtone";
import { clsx } from "clsx";
import { useExplorer } from "../store/explorer";
import { basename } from "../lib/format";
import { isArchivePath, parseArchivePath } from "../lib/archivePath";
import { TabBar } from "./TabBar";
import {
  closeWindow,
  minimizeWindow,
  toggleMaximizeWindow,
} from "../lib/window";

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
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        void toggleMaximizeWindow();
      }}
      className="relative flex h-[40px] shrink-0 items-center border-b border-mac-line bg-mac-chrome/85 pl-2 backdrop-blur-2xl"
    >
      {route === "files" && layout === "1" && tabs.length > 0 && (
        <div className="flex h-full min-w-0 max-w-[62%] items-center">
          <TabBar inline />
        </div>
      )}

      {/* The empty middle stays draggable; tabs and caption buttons sit on top. */}
      <div data-tauri-drag-region className="h-full min-w-4 flex-1" />
      <div
        data-tauri-drag-region
        className="pointer-events-none absolute inset-x-0 text-center"
      >
        {!(route === "files" && layout === "1" && tabs.length > 0) && (
          <div className="mx-auto max-w-[52%] truncate text-[12.5px] font-medium text-mac-text/85">
            {title}
          </div>
        )}
      </div>

      <div className="flex h-full items-center gap-0.5 pr-2">
        <CaptionButton label="最小化" onPress={() => void minimizeWindow()}>
          <SFMinus size={13} />
        </CaptionButton>
        <CaptionButton
          label="最大化"
          onPress={() => void toggleMaximizeWindow()}
        >
          <SFSquare size={10} />
        </CaptionButton>
        <CaptionButton
          label="关闭"
          danger
          onPress={() => void closeWindow()}
        >
          <SFXmark size={12} />
        </CaptionButton>
      </div>
    </header>
  );
}

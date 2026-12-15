import { useEffect, useMemo, useState } from "react";
import { clsx } from "clsx";
import {
  SFCommand,
  SFDesktopcomputer,
  SFFolder,
  SFInfoCircle,
  SFGearshapeFill,
  SFLine3Horizontal,
  SFListBullet,
  SFMagnifyingglass,
  SFPhotoOnRectangle,
  SFSidebarRight,
  SFSliderHorizontal3,
  SFTag,
  SFXmark,
} from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import "./appearance.css";
import { SettingsAppearance } from "./SettingsAppearance";
import { SettingsBrowsing } from "./SettingsBrowsing";
import { SettingsSidebar } from "./SettingsSidebar";
import { SettingsOperations } from "./SettingsOperations";
import { SettingsSearch } from "./SettingsSearch";
import { SettingsImageBed } from "./SettingsImageBed";
import { SettingsContextMenu } from "./SettingsContextMenu";
import { SettingsAbout } from "./SettingsAbout";
import { SettingsSystem } from "./SettingsSystem";
import { SettingsTags } from "./SettingsTags";
import { SettingsShortcuts } from "./SettingsShortcuts";

type SectionId =
  | "appearance"
  | "browsing"
  | "sidebar"
  | "operations"
  | "search"
  | "tags"
  | "shortcuts"
  | "menu"
  | "imagebed"
  | "system"
  | "about";

const SECTIONS: Array<{
  id: SectionId;
  label: string;
  Icon: typeof SFListBullet;
}> = [
  { id: "appearance", label: "外观", Icon: SFDesktopcomputer },
  { id: "browsing", label: "浏览", Icon: SFListBullet },
  { id: "sidebar", label: "侧边栏", Icon: SFSidebarRight },
  { id: "operations", label: "操作", Icon: SFSliderHorizontal3 },
  { id: "search", label: "搜索", Icon: SFMagnifyingglass },
  { id: "tags", label: "标签", Icon: SFTag },
  { id: "shortcuts", label: "快捷键", Icon: SFCommand },
  { id: "menu", label: "右键菜单", Icon: SFLine3Horizontal },
  { id: "imagebed", label: "图床", Icon: SFPhotoOnRectangle },
  { id: "system", label: "系统", Icon: SFGearshapeFill },
  { id: "about", label: "关于", Icon: SFInfoCircle },
];

const SECTION_KEYWORDS: Record<SectionId, string> = {
  appearance: "主题 深色 浅色 强调色 渐变 颜色 纯色 字体 字号 系统默认 衬线 等宽 本机字体 缩放 毛玻璃 动效 外观 视图大小 网格图标大小 列表大小 列表密度 行高 画廊卡片大小 分栏宽度",
  browsing: "隐藏文件 扩展名 缩略图 文本 Word 文档 默认图标 默认视图 图标 列表 分栏 画廊 文件夹置顶 列表列",
  sidebar: "常用位置 我的收藏 收藏 分区 显示 隐藏 侧边栏 磁盘 工具 标签",
  operations: "单击打开 选择 复选框 多选 状态栏 启动位置 恢复标签页 外部打开 新窗口 操作",
  search: "搜索 索引 磁盘 建立 重建 名称 索引范围",
  tags: "标签 颜色 名称 导入 导出 清除",
  shortcuts: "快捷键 键盘 按键 组合键 冲突 恢复默认 Ctrl",
  menu: "右键菜单 快捷方式 共享 发送到 打开方式 菜单项",
  imagebed: "图床 GitHub Gitee 仓库 token 上传 链接 图片",
  system: "系统 托盘 开机自启 默认打开方式 终端 管理员 更新 日志",
  about: "关于 版本 更新 开源 许可证 反馈",
};

export const SETTINGS_SECTION_KEY = "oriel:pref-settings-section";

function readSection(): SectionId {
  try {
    const raw = localStorage.getItem(SETTINGS_SECTION_KEY);
    if (raw && SECTIONS.some((section) => section.id === raw)) {
      return raw as SectionId;
    }
  } catch {
    // Ignore: fall back to the first page.
  }
  return "appearance";
}

export function SettingsPage() {
  const closeSettings = useExplorer((state) => state.closeSettings);
  const [section, setSection] = useState<SectionId>(readSection);
  const [query, setQuery] = useState("");

  const filteredSections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return SECTIONS;
    return SECTIONS.filter((item) =>
      `${item.label} ${SECTION_KEYWORDS[item.id]}`
        .toLowerCase()
        .includes(needle),
    );
  }, [query]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_SECTION_KEY, section);
    } catch {
      // Persisting the page choice is best effort.
    }
  }, [section]);

  return (
    <div className="flex min-h-0 flex-1 bg-mac-canvas">
      <nav
        aria-label="设置分类"
        className="settings-nav flex w-[200px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-mac-line bg-mac-chrome/40 px-2.5 py-3"
      >
        <button
          type="button"
          onClick={closeSettings}
          className="mb-2 flex items-center gap-1.5 rounded-[6px] px-2 py-1.5 text-[12px] text-mac-muted transition-colors hover:bg-black/[0.045] hover:text-mac-text dark:hover:bg-white/[0.06]"
        >
          <SFFolder size={13} className="shrink-0 text-mac-muted" />
          返回文件
        </button>

        <div className="relative mb-2">
          <SFMagnifyingglass
            size={12}
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-mac-muted"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && filteredSections[0]) {
                setSection(filteredSections[0].id);
                setQuery("");
              }
              if (event.key === "Escape" && query) {
                event.stopPropagation();
                setQuery("");
              }
            }}
            aria-label="搜索设置"
            placeholder="搜索设置"
            spellCheck={false}
            className="h-7 w-full rounded-[6px] border border-mac-line bg-mac-surface pl-7 pr-7 text-[12px] text-mac-text outline-none placeholder:text-mac-muted/70 focus:border-mac-blue"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清除搜索"
              className="absolute right-1 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[4px] text-mac-muted hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              <SFXmark size={8} />
            </button>
          )}
        </div>

        {filteredSections.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            onClick={() => {
              setSection(id);
              setQuery("");
            }}
            className={clsx(
              "flex h-[32px] items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] transition-colors",
              "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/60",
              section === id
                ? "accent-wash font-medium text-mac-text"
                : "text-mac-text hover:bg-black/[0.045] dark:hover:bg-white/[0.06]",
            )}
          >
            <Icon size={15} className="shrink-0 text-mac-muted" />
            {label}
          </button>
        ))}
        {filteredSections.length === 0 && (
          <p className="px-2 py-2 text-[11.5px] leading-4 text-mac-muted">
            没有匹配的设置
          </p>
        )}
      </nav>

      <div key={section} className="settings-content min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[780px] px-8 pb-16 pt-6">
          {section === "appearance" && <SettingsAppearance />}
          {section === "browsing" && <SettingsBrowsing />}
          {section === "sidebar" && <SettingsSidebar />}
          {section === "operations" && <SettingsOperations />}
          {section === "search" && <SettingsSearch />}
          {section === "tags" && <SettingsTags />}
          {section === "shortcuts" && <SettingsShortcuts />}
          {section === "menu" && <SettingsContextMenu />}
          {section === "imagebed" && <SettingsImageBed />}
          {section === "system" && <SettingsSystem />}
          {section === "about" && <SettingsAbout />}
        </div>
      </div>
    </div>
  );
}

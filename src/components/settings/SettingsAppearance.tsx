import { ToggleButton, ToggleButtonGroup } from "@heroui/react";
import {
  SFDesktopcomputer,
  SFMoonFill,
  SFSunMax,
} from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import { useAppTheme } from "../app/ThemeProvider";
import {
  ACCENTS,
  COLUMN_WIDTH_RANGE,
  DENSITY_LABELS,
  FONT_LABELS,
  fontStackFor,
  GALLERY_ITEM_RANGE,
  GLASS_LABELS,
  GRID_ICON_RANGE,
  GRID_SIZE_LABELS,
  gridMetricsFor,
  LIST_ROW_RANGE,
  SCALES,
} from "../../lib/appearance";
import { AccentPicker } from "./AccentPicker";
import type {
  AccentKey,
  GlassLevel,
  GridSize,
  ListDensity,
  UiScale,
} from "../../lib/appearance";
import { SFArrowCounterclockwise } from "sf-symbols-lib/dualtone";
import { FontPicker } from "./FontPicker";
import {
  SETTINGS_BUTTON,
  SEGMENT_CLASS,
  SEGMENT_TRACK,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "./shared";

const SCALE_KEYS = SCALES.map((item) => item.value);
const GRID_KEYS: GridSize[] = ["sm", "md", "lg"];
const DENSITY_KEYS: ListDensity[] = ["compact", "comfortable", "spacious"];
const GLASS_KEYS: GlassLevel[] = ["off", "normal", "strong"];
const RANGE_CLASS =
  "h-2 w-44 cursor-pointer appearance-none rounded-full bg-black/[0.09] dark:bg-white/[0.14] " +
  "[&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full " +
  "[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-mac-blue " +
  "[&::-webkit-slider-thumb]:shadow-[0_1px_2px_rgba(0,0,0,0.25)]";

export function SettingsAppearance() {
  const { theme, setTheme } = useAppTheme();
  const appearance = useExplorer((state) => state.appearance);
  const setAppearance = useExplorer((state) => state.setAppearance);
  const resetLayout = useExplorer((state) => state.resetLayout);
  const forgetFolderViews = useExplorer((state) => state.forgetFolderViews);

  return (
    <>
      <SettingsPageHeader
        title="外观"
        detail="主题、强调色、显示缩放与网格密度，改动立即生效并记住"
      />

      <SettingsSection title="主题">
        <SettingsRow
          title="外观模式"
          detail="跟随系统会随 Windows 的浅色或深色外观切换"
        >
          <ToggleButtonGroup
            aria-label="主题"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[theme]}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (typeof next === "string") setTheme(next);
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            <ToggleButton id="light" className={SEGMENT_CLASS}>
              <SFSunMax size={14} />
              浅色
            </ToggleButton>
            <ToggleButton id="dark" className={SEGMENT_CLASS}>
              <SFMoonFill size={14} />
              深色
            </ToggleButton>
            <ToggleButton id="system" className={SEGMENT_CLASS}>
              <SFDesktopcomputer size={14} />
              跟随系统
            </ToggleButton>
          </ToggleButtonGroup>
        </SettingsRow>

        <SettingsRow
          title="强调色"
          detail="选中项、按钮、进度条与文件夹图标都跟着它走，也可以选渐变"
        >
          <AccentPicker />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="显示">
        <SettingsRow
          title="界面缩放"
          detail="整体放大或缩小以便在小屏或高分屏上阅读，100% 为默认"
        >
          <ToggleButtonGroup
            aria-label="界面缩放"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[appearance.scale]}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (typeof next === "string" && SCALE_KEYS.includes(next as UiScale)) {
                setAppearance("scale", next as UiScale);
              }
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            {SCALES.map((scale) => (
              <ToggleButton key={scale.value} id={scale.value} className={SEGMENT_CLASS}>
                {scale.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </SettingsRow>

        <SettingsRow
          title="网格图标大小"
          detail={`图标 ${appearance.gridIconSize}px · 格子 ${gridMetricsFor(appearance.gridIconSize).itemWidth}×${gridMetricsFor(appearance.gridIconSize).itemHeight}（Ctrl + 滚轮可微调）`}
        >
          <div className="flex flex-col items-end gap-2">
            <ToggleButtonGroup
              aria-label="网格图标大小"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[appearance.gridSize]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0];
                if (next === "sm" || next === "md" || next === "lg") {
                  setAppearance("gridSize", next);
                }
              }}
              size="sm"
              className={SEGMENT_TRACK}
            >
              {GRID_KEYS.map((key) => (
                <ToggleButton key={key} id={key} className={SEGMENT_CLASS}>
                  {GRID_SIZE_LABELS[key]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <input
              type="range"
              aria-label="网格图标尺寸"
              min={GRID_ICON_RANGE.min}
              max={GRID_ICON_RANGE.max}
              step={GRID_ICON_RANGE.step}
              value={appearance.gridIconSize}
              onChange={(event) =>
                setAppearance("gridIconSize", Number(event.target.value))
              }
              className={RANGE_CLASS}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title="列表密度"
          detail={`列表视图的行高，当前 ${appearance.listRowHeight}px（Ctrl + 滚轮可微调）`}
        >
          <div className="flex flex-col items-end gap-2">
            <ToggleButtonGroup
              aria-label="列表密度"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[appearance.density]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0];
                if (next === "compact" || next === "comfortable" || next === "spacious") {
                  setAppearance("density", next);
                }
              }}
              size="sm"
              className={SEGMENT_TRACK}
            >
              {DENSITY_KEYS.map((key) => (
                <ToggleButton key={key} id={key} className={SEGMENT_CLASS}>
                  {DENSITY_LABELS[key]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <input
              type="range"
              aria-label="列表行高"
              min={LIST_ROW_RANGE.min}
              max={LIST_ROW_RANGE.max}
              step={LIST_ROW_RANGE.step}
              value={appearance.listRowHeight}
              onChange={(event) =>
                setAppearance("listRowHeight", Number(event.target.value))
              }
              className={RANGE_CLASS}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          title="画廊卡片大小"
          detail={`底部胶片条的卡片宽度，当前 ${appearance.galleryItemWidth}px（Ctrl + 滚轮可微调）`}
        >
          <input
            type="range"
            aria-label="画廊卡片宽度"
            min={GALLERY_ITEM_RANGE.min}
            max={GALLERY_ITEM_RANGE.max}
            step={GALLERY_ITEM_RANGE.step}
            value={appearance.galleryItemWidth}
            onChange={(event) =>
              setAppearance("galleryItemWidth", Number(event.target.value))
            }
            className={RANGE_CLASS}
          />
        </SettingsRow>
        <SettingsRow
          title="分栏宽度"
          detail={`分栏视图的单列宽度，当前 ${appearance.columnWidth}px（Ctrl + 滚轮可微调）`}
        >
          <input
            type="range"
            aria-label="分栏宽度"
            min={COLUMN_WIDTH_RANGE.min}
            max={COLUMN_WIDTH_RANGE.max}
            step={COLUMN_WIDTH_RANGE.step}
            value={appearance.columnWidth}
            onChange={(event) =>
              setAppearance("columnWidth", Number(event.target.value))
            }
            className={RANGE_CLASS}
          />
        </SettingsRow>

        <SettingsRow
          title="字体"
          detail="从本机已安装的字体中选择；预设项之外的名字会带上中文回退字体"
        >
          <div className="flex items-center gap-2">
            <span
              className="hidden text-[13px] text-mac-muted sm:inline"
              style={{
                fontFamily:
                  fontStackFor(appearance.fontFamily, appearance.customFont) ||
                  undefined,
              }}
            >
              中文示例 Aa 123
            </span>
            <FontPicker
              family={
                appearance.fontFamily === "custom" ? appearance.customFont : ""
              }
              label={
                appearance.fontFamily === "custom" && appearance.customFont
                  ? appearance.customFont
                  : FONT_LABELS[appearance.fontFamily]
              }
              onChange={(family) => {
                setAppearance("customFont", family);
                setAppearance("fontFamily", "custom");
              }}
            />
            {appearance.fontFamily !== "system" && (
              <button
                type="button"
                className={SETTINGS_BUTTON}
                onClick={() => setAppearance("fontFamily", "system")}
              >
                默认
              </button>
            )}
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="字体预设">
        <SettingsRow
          title="预设字体栈"
          detail="系统默认使用 SF Pro / Segoe UI / 苹方 的优先栈"
        >
          <ToggleButtonGroup
            aria-label="字体预设"
            selectionMode="single"
            selectedKeys={
              appearance.fontFamily === "custom" ? [] : [appearance.fontFamily]
            }
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === "system" || next === "serif" || next === "mono") {
                setAppearance("fontFamily", next);
              }
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            <ToggleButton id="system" className={SEGMENT_CLASS}>
              系统默认
            </ToggleButton>
            <ToggleButton id="serif" className={SEGMENT_CLASS}>
              衬线
            </ToggleButton>
            <ToggleButton id="mono" className={SEGMENT_CLASS}>
              等宽
            </ToggleButton>
          </ToggleButtonGroup>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="细节">
        <SettingsRow
          title="动态效果"
          detail="关闭所有过渡与淡入动画，可减少视觉干扰与低配机器上的合成开销"
        >
          <SettingsSwitch
            label="动态效果"
            selected={!appearance.reduceMotion}
            onChange={(value) => setAppearance("reduceMotion", !value)}
          />
        </SettingsRow>

        <SettingsRow
          title="毛玻璃"
          detail="标题栏、侧栏与弹出菜单的背景模糊；关闭后改为实色，低端 GPU 更顺"
        >
          <ToggleButtonGroup
            aria-label="毛玻璃"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[appearance.glass]}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === "off" || next === "normal" || next === "strong") {
                setAppearance("glass", next);
              }
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            {GLASS_KEYS.map((key) => (
              <ToggleButton key={key} id={key} className={SEGMENT_CLASS}>
                {GLASS_LABELS[key]}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="布局">
        <SettingsRow
          title="重置布局"
          detail="侧栏与预览面板恢复默认宽度，预览面板重新打开"
        >
          <button type="button" className={SETTINGS_BUTTON} onClick={resetLayout}>
            <SFArrowCounterclockwise size={13} />
            重置
          </button>
        </SettingsRow>
        <SettingsRow
          title="视图记忆"
          detail="每个文件夹记住自己的视图、排序、分组与滚动位置，可一键清除"
        >
          <button type="button" className={SETTINGS_BUTTON} onClick={forgetFolderViews}>
            清除记忆
          </button>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

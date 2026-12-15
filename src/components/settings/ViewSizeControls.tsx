import { ChevronRight, Minus, Plus } from "lucide-react";
import {
  COLUMN_WIDTH_RANGE, DEFAULT_APPEARANCE, DENSITY_LABELS, DENSITY_ROW_HEIGHT,
  GALLERY_ITEM_RANGE, GRID_ICON_RANGE, GRID_METRICS, LIST_ROW_RANGE,
  clampMetric, gridMetricsFor, listMetrics,
} from "../../lib/appearance";
import { useExplorer } from "../../store/explorer";
import { FolderIcon } from "../files/FolderIcon";
import { SettingsSection } from "./shared";

const views = [
  { key: "gridIconSize", title: "网格图标大小", range: GRID_ICON_RANGE,
    small: GRID_METRICS.sm.iconSize, large: GRID_METRICS.lg.iconSize },
  { key: "listRowHeight", title: "列表大小", range: LIST_ROW_RANGE,
    small: DENSITY_ROW_HEIGHT.compact, large: DENSITY_ROW_HEIGHT.spacious },
  { key: "galleryItemWidth", title: "画廊卡片大小", range: GALLERY_ITEM_RANGE,
    small: 88, large: 144 },
  { key: "columnWidth", title: "分栏宽度", range: COLUMN_WIDTH_RANGE,
    small: 188, large: 304 },
] as const;

type View = (typeof views)[number];
const folders = ["文稿", "下载", "图片"];

function Preview({ metric, value }: { metric: View["key"]; value: number }) {
  if (metric === "listRowHeight") {
    const { height, fontSize, iconSize } = listMetrics(value);
    return (
      <div className="view-sample-list">
        {folders.slice(0, 2).map((name, i) => (
          <div key={name} style={{ height, fontSize }}>
            <FolderIcon size={iconSize} hasContent={!i} />{name}
            <span className="ml-auto text-mac-muted">{i ? "昨天" : "今天"}</span>
          </div>
        ))}
      </div>
    );
  }
  if (metric === "columnWidth") {
    return (
      <div className="view-sample-columns">
        {[folders, ["项目", "归档"]].map(column => (
          <div key={column[0]} style={{ width: value * 0.6 }}>
            {column.map(name => (
              <div key={name}><FolderIcon size={16} />{name}<ChevronRight size={12} className="ml-auto" /></div>
            ))}
          </div>
        ))}
      </div>
    );
  }
  if (metric === "galleryItemWidth") {
    return (
      <div className="view-sample-strip">
        {["湖泊", "山谷", "海岸"].map(name => (
          <div key={name} style={{ width: value * 0.75 }}><span />{name}</div>
        ))}
      </div>
    );
  }
  const grid = gridMetricsFor(value);
  return (
    <div className="view-sample-grid">
      {folders.map(name => (
        <div key={name} style={{ width: grid.itemWidth * 0.75 }}>
          <FolderIcon size={grid.iconSize * 0.85} hasContent={name === "文稿"} />{name}
        </div>
      ))}
    </div>
  );
}

function ViewSizeControl({ view }: { view: View }) {
  const { key, title, range, small, large } = view;
  const value = useExplorer(state => state.appearance[key]);
  const setAppearance = useExplorer(state => state.setAppearance);
  const resize = (next: number) => setAppearance(key, clampMetric(next, range));
  const { min, max, step } = range;
  const progress = ((value - min) / (max - min)) * 100;
  const sizes = [small, DEFAULT_APPEARANCE[key], large];
  const labels = [DENSITY_LABELS.compact, DENSITY_LABELS.comfortable, DENSITY_LABELS.spacious];
  // Gallery and column defaults sit halfway between two wheel increments.
  const sliderStep = sizes.every(size => (size - min) % step === 0) && (max - min) % step === 0
    ? step : step / 2;
  const description = key === "listRowHeight" ? `行高 ${value}` : `${value}`;
  return (
    <div className="view-size" role="group" aria-label={title}>
      <div className="view-size__sample">
        <div className="flex items-baseline justify-between gap-2 text-[13px]">
          {title}<span className="text-[11px] tabular-nums text-mac-muted">{description} px</span>
        </div>
        <div className="view-size__preview" aria-hidden="true"><Preview metric={key} value={value} /></div>
      </div>
      <div className="view-size__controls">
        <div className="view-size__presets" role="group" aria-label={`${title}预设`}>
          {sizes.map((size, index) => (
            <button type="button" key={size} aria-pressed={value === size}
              title={index === 1 ? `恢复默认${title}` : `${labels[index]} · ${size} px`}
              onClick={() => resize(size)}>{labels[index]}</button>
          ))}
        </div>
        <div className="view-size__slider">
          <button type="button" aria-label={`缩小${title}`} disabled={value <= min} onClick={() => resize(value - sliderStep)}>
            <Minus size={14} />
          </button>
          <input type="range" aria-label={title} aria-valuetext={`${description} 像素`}
            min={min} max={max} step={sliderStep} value={value}
            style={{ backgroundSize: `${progress}% 4px, 100% 4px` }}
            onChange={event => resize(event.currentTarget.valueAsNumber)} />
          <button type="button" aria-label={`放大${title}`} disabled={value >= max} onClick={() => resize(value + sliderStep)}>
            <Plus size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ViewSizeControls() {
  return (
    <SettingsSection title="视图大小">
      {views.map(view => <ViewSizeControl key={view.key} view={view} />)}
      <p className="px-3.5 py-2 text-[11.5px] text-mac-muted">在文件区按住 Ctrl 滚动可调节当前视图。点按「标准」恢复默认大小。</p>
    </SettingsSection>
  );
}

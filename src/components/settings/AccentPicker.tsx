import { useState } from "react";
import { ArrowLeftRight, Check, ChevronDown } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { ACCENTS, ACCENT_GRADIENTS, ACCENT_SWATCHES, hexToHsl, hslToHex } from "../../lib/appearance";
import { FolderIcon } from "../files/FolderIcon";

function ColorEditor({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { hue, lightness } = hexToHsl(value);
  return (
    <div className="accent-editor">
      <label className="flex items-center gap-2 text-[12px]">
        <span className="size-4 rounded-full" style={{ background: value }} />{label}
        <input aria-label={`${label}色值`} spellCheck={false} maxLength={7}
          className="ml-auto h-7 w-[82px] rounded-md border border-mac-line bg-mac-surface px-2 font-mono text-[12px]"
          value={draft ?? value}
          onChange={event => {
            const text = event.target.value;
            setDraft(text);
            if (/^#?[\da-f]{6}$/i.test(text)) onChange(`#${text.replace("#", "").toLowerCase()}`);
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      </label>
      <input type="range" aria-label={`${label}色相`} min={0} max={359} value={hue}
        onChange={event => onChange(hslToHex(event.target.valueAsNumber, 78, lightness))}
        style={{ backgroundImage: "linear-gradient(90deg,#ff4545,#ffc745,#46d876,#3cd9ff,#546aff,#cc45ff,#ff4545)" }} />
      <input type="range" aria-label={`${label}明度`} min={0} max={100} value={lightness}
        onChange={event => onChange(hslToHex(hue, 78, event.target.valueAsNumber))}
        style={{ backgroundImage: `linear-gradient(90deg,#111,${hslToHex(hue, 78, 50)},white)` }} />
    </div>
  );
}

export function AccentPicker() {
  const appearance = useExplorer(state => state.appearance);
  const set = useExplorer(state => state.setAppearance);
  const from = appearance.customAccent || ACCENTS[appearance.accent].color;
  const to = appearance.accentTo;
  const current = ACCENT_GRADIENTS.find(item => item.from === from && item.to === to);
  const [expanded, setExpanded] = useState(false);
  const choose = (start: string, end = "") => {
    set("customAccent", start);
    set("accentTo", end);
  };
  return (
    <div className="accent-picker px-3.5 py-3 text-mac-text">
      <div className="mb-3 flex items-center gap-2">
        <FolderIcon size={28} hasContent />
        <span className="text-[13px]">强调色</span>
        <span className="truncate text-[11px] text-mac-muted">{to ? current?.label ?? "自定义渐变" : from.toUpperCase()}</span>
        <button type="button" className="ml-auto shrink-0 text-[11.5px] text-mac-muted hover:text-mac-text" onClick={() => choose(ACCENTS.blue.color)}>恢复默认</button>
      </div>
      <div className="accent-palette" role="group" aria-label="纯色">
        {ACCENT_SWATCHES.map(hex => (
          <button key={hex} type="button" aria-label={`纯色 ${hex}`} title={hex} aria-pressed={!to && from === hex}
            onClick={() => choose(hex)} style={{ background: hex }}>
            {!to && from === hex && <Check size={14} strokeWidth={3} />}
          </button>
        ))}
      </div>
      <div className="mb-2 mt-4 text-[11.5px] text-mac-muted">渐变</div>
      <div className="accent-blends" role="group" aria-label="渐变">
        {ACCENT_GRADIENTS.map(item => (
          <button key={item.label} type="button" aria-label={item.label} aria-pressed={current === item}
            onClick={() => choose(item.from, item.to)}>
            <span style={{ background: `linear-gradient(135deg, ${item.from}, ${item.to})` }}>
              {current === item && <Check size={16} strokeWidth={3} />}
            </span>
            {item.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-mac-line pt-2 text-[12px]">
        <button type="button" aria-expanded={expanded} className="flex items-center gap-1 py-1" onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={13} className={expanded ? "" : "-rotate-90"} />自定义颜色
        </button>
        {to && <button type="button" className="ml-auto flex items-center gap-1" onClick={() => choose(to, from)}><ArrowLeftRight size={13} />交换两端</button>}
        <button type="button" className={`${to ? "" : "ml-auto"} rounded-md border border-mac-line bg-mac-surface px-2 py-1`}
          onClick={() => { set("accentTo", to ? "" : hslToHex((hexToHsl(from).hue + 55) % 360, 78, 59)); if (!to) setExpanded(true); }}>
          {to ? "转为纯色" : "添加渐变"}
        </button>
      </div>
      {expanded && <div className="mt-2 flex flex-wrap gap-4">
        <ColorEditor label={to ? "起点" : "颜色"} value={from} onChange={hex => set("customAccent", hex)} />
        {to && <ColorEditor label="终点" value={to} onChange={hex => set("accentTo", hex)} />}
      </div>}
    </div>
  );
}

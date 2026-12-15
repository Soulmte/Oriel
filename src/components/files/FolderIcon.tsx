import { useId } from "react";
import { clsx } from "clsx";

const marks = {
  denied: { label: "禁止访问", path: "M50 34a18 18 0 1 0 0 36a18 18 0 1 0 0-36M37 39l26 26" },
  custom: { label: "单独设置的权限", path: "M50 33Q58 38 66 39V50Q66 63 50 72Q34 63 34 50V39Q42 38 50 33ZM50 43V59" },
  readonly: { label: "只读", path: "M40 48V43a10 10 0 0 1 20 0V48M37 48H63Q66 48 66 51V66Q66 69 63 69H37Q34 69 34 66V51Q34 48 37 48Z" },
  link: { label: "链接", path: "M36 66L64 38M38 38H64V64" },
  cloud: { label: "云端文件夹", path: "M37 65a10 10 0 0 1-1-20a15 15 0 0 1 29 2a9 9 0 0 1-1 18Z" },
  offline: { label: "离线文件夹", path: "M33 36L67 69M39 65a10 10 0 0 1-4-20M43 38a15 15 0 0 1 22 9a9 9 0 0 1 5 15M38 65H56" },
};

/** Keep the tab silhouette unchanged when the folder content probe completes. */
export function FolderIcon({
  size = 16,
  selected = false,
  hasContent = false,
  mark,
  hidden = false,
  className,
}: {
  size?: number;
  selected?: boolean;
  hasContent?: boolean;
  mark?: keyof typeof marks;
  hidden?: boolean;
  className?: string;
}) {
  const id = useId();
  const small = size < 24;
  const tint = "var(--folder-tint, var(--color-mac-blue, #0a84ff))";
  const back = selected ? "#a2bbd8" : `color-mix(in srgb, ${tint} 78%, #102638)`;
  const light = selected ? "#fff" : `color-mix(in srgb, ${tint} 48%, white)`;
  const base = selected ? "#daeaff" : `color-mix(in srgb, var(--accent-to, ${tint}) 90%, white)`;

  return (
    <svg
      aria-hidden={!mark && !hidden}
      role={mark || hidden ? "img" : undefined}
      aria-label={[hidden && "隐藏", mark && marks[mark].label, "文件夹"].filter(Boolean).join(" ")}
      focusable="false"
      className={clsx("block shrink-0 select-none", className)}
      width={size}
      height={size * 0.82}
      viewBox="0 0 100 82"
    >
      {mark && <title>{marks[mark].label}</title>}
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.65" y2="1">
          <stop stopColor={light} />
          <stop offset="1" stopColor={base} />
        </linearGradient>
      </defs>
      <g className={hidden ? "hidden-entry-art" : undefined}
        style={hidden ? { filter: `saturate(0.55) blur(${small ? 1.5 : 1}px)` } : undefined}>
      <path
        fill={back}
        d="M2 14Q2 3 13 3H34C42 3 43 12 51 12H87Q98 12 98 23V65H2Z"
      />
      {hasContent && (
        <>
          {!small && <rect x="11" y="15" width="78" height="26" rx="4" fill="#dceaf5" />}
          <rect x="7" y={small ? 16 : 19} width="86" height="27" rx="4" fill="white" />
        </>
      )}
      <rect
        x="1" y="25" width="98" height="55" rx="9"
        fill={`url(#${id})`} stroke="#132e4a" strokeOpacity=".16" strokeWidth="1"
      />
      {!small && (
        <path d="M2 34Q2 26 10 26H90Q98 26 98 34" fill="none" stroke="white" strokeOpacity=".55" strokeWidth="1.5" />
      )}
      </g>
      {mark && (
        <path
          d={marks[mark].path}
          transform={small ? "translate(50 52) scale(1.12) translate(-50 -52)" : undefined}
          fill="none"
          stroke={hidden ? "var(--color-mac-text)" : selected ? "#415a79" : "#10253e"}
          strokeOpacity={small ? 0.95 : 0.78}
          strokeWidth={small ? 7 : 5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

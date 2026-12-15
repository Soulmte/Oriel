import { useId, type ReactNode } from "react";
import { clsx } from "clsx";

/** A common paper silhouette for all generated document types. */
export function DocumentArt({ size, className, children }: {
  size: number;
  className?: string;
  children: ReactNode;
}) {
  const paper = useId();
  return (
    <span aria-hidden="true" className={clsx("relative inline-block shrink-0 align-middle", className)}
      style={{ width: size, height: size, filter: size < 24 ? undefined : "drop-shadow(0 1px 1.2px #121e3426)" }}>
      <svg className="absolute inset-0" width="100%" height="100%" viewBox="0 0 100 100">
        <defs>
          <linearGradient id={paper} x2="0" y2="1">
            <stop stopColor="#fff" />
            <stop offset="1" stopColor="#edf1f7" />
          </linearGradient>
        </defs>
        <path d="M22 7H61L85 31V85Q85 93 77 93H22Q14 93 14 85V15Q14 7 22 7Z"
          fill={`url(#${paper})`} stroke="#475569" strokeOpacity=".38" strokeWidth={size < 24 ? 3 : 1.3} />
        <path d="M60 7V25Q60 33 68 33H85L61 7Z" fill="#8191aa" opacity=".24" />
        <path d="M61 7V24Q61 31 68 31H85Z" fill="#c7d1df" />
      </svg>
      {children}
    </span>
  );
}

export function Zipper({ size, label }: { size: number; label: string }) {
  const compact = size < 26;
  const x = compact ? 46 : 56;
  return (
    <svg className="absolute inset-0" width="100%" height="100%" viewBox="0 0 100 100">
      <g transform={`translate(${x} 0)`}>
        <rect x="-9" y="8" width="18" height="84" fill="#c5ccd8" opacity=".5" />
        <path d="M0 9V92" stroke="#8895a9" strokeWidth="2" />
        {Array.from({ length: compact ? 7 : 12 }, (_, i) => (
          <rect key={i} x={i % 2 ? -1 : -8} y={10 + i * (compact ? 12 : 7)}
            width="9" height={compact ? 8 : 4.5} rx="1" fill="#56647b" />
        ))}
        <path d="M-9 30H9L7 41H-7Z" fill="#3e4c61" />
        <rect x="-7" y="32" width="14" height="21" rx="4" stroke="#526078" strokeWidth="2" fill="#bac6d6" />
        <rect x="-3.5" y="41" width="7" height="8" rx="2" fill="#455267" />
      </g>
      {!compact && <text x="32" y="83" textAnchor="middle" fill="#475874" fontSize="12.5" fontWeight="700" fontFamily="Segoe UI, sans-serif">{label}</text>}
    </svg>
  );
}

export function DatabaseArt({ size, color }: { size: number; color: string }) {
  const drum = useId();
  return (
    <svg className="absolute inset-0" width="100%" height="100%" viewBox="0 0 100 100">
      <defs>
        <linearGradient id={drum}>
          <stop stopColor={`color-mix(in srgb, ${color} 68%, #122847)`} />
          <stop offset=".38" stopColor={color} />
          <stop offset="1" stopColor={`color-mix(in srgb, ${color} 55%, #10283e)`} />
        </linearGradient>
      </defs>
      <g transform={size < 24 ? "translate(-5 -6) scale(1.1)" : undefined}>
        <path d="M26 39V71A24 9 0 0 0 74 71V39Z" fill={`url(#${drum})`} />
        <path d="M26 49a24 9 0 0 0 48 0M26 60a24 9 0 0 0 48 0" fill="none" stroke="#fff" strokeWidth={size < 24 ? 5 : 2.5} />
        <ellipse cx="50" cy="39" rx="24" ry="9" fill={`color-mix(in srgb, ${color} 65%, white)`} stroke="white" strokeWidth="2" />
      </g>
    </svg>
  );
}

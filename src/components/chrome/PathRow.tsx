import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { SFCheckmark, SFSquareOnSquare } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";

/**
 * A path value drawn as a compact inset field: the label stays on the left,
 * the path is truncated with an ellipsis (full path in the tooltip) and one
 * click copies it.
 */
export function PathRow({
  value,
  copyText,
  copiedHint,
  label = "位置",
}: {
  value: string;
  copyText: string;
  copiedHint: string;
  label?: string;
}) {
  const notify = useExplorer((state) => state.notify);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const copy = () => {
    void navigator.clipboard
      .writeText(copyText)
      .then(() => {
        notify(copiedHint);
        setCopied(true);
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => notify("复制失败"));
  };

  return (
    <div className="flex items-center gap-2 py-1">
      <span className="shrink-0 text-[11px] text-mac-muted">{label}</span>
      <button
        type="button"
        onClick={copy}
        title={`${copyText}\n点击复制路径`}
        aria-label="复制路径"
        className={clsx(
          "group ml-auto flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] border py-1 pl-2 pr-1.5",
          "outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-mac-blue/50",
          "border-black/[0.06] bg-black/[0.04] hover:border-black/[0.12] hover:bg-black/[0.07]",
          "dark:border-white/[0.08] dark:bg-white/[0.06] dark:hover:border-white/[0.14] dark:hover:bg-white/[0.11]",
        )}
      >
        <span className="min-w-0 truncate text-left font-mono text-[11px] leading-[1.65] text-mac-text">
          {value}
        </span>
        {copied ? (
          <SFCheckmark size={10} className="shrink-0 text-mac-blue" />
        ) : (
          <SFSquareOnSquare
            size={10}
            className="shrink-0 text-mac-muted/70 transition-colors group-hover:text-mac-text"
          />
        )}
      </button>
    </div>
  );
}

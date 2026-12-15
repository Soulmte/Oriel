import type { ReactNode } from "react";
import { clsx } from "clsx";

/** Shared building blocks for the settings pages (macOS grouped-form shape). */

/** One segmented track: grey rail, raised pill for the selected item. */
export const SEGMENT_TRACK =
  "settings-segments inline-flex max-w-full rounded-[7px] bg-black/[0.085] p-[2px] dark:bg-white/[0.13]";

/**
 * macOS push button for settings actions: 28 px tall, hairline border, a barely
 * raised surface. Every settings row uses this so primary/secondary actions do
 * not mix pill buttons, ghost text and tinted fills.
 */
const SETTINGS_BUTTON_BASE =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[6px] px-3 text-[12.5px] font-medium outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-mac-blue/60 disabled:pointer-events-none disabled:opacity-45";

export const SETTINGS_BUTTON = `${SETTINGS_BUTTON_BASE} border border-black/[0.12] bg-[#f7f7f9] text-mac-text/90 shadow-[0_0.5px_1.5px_rgba(0,0,0,0.06)] hover:bg-[#f0f0f3] active:bg-[#e6e6ea] dark:border-white/[0.12] dark:bg-white/[0.09] dark:hover:bg-white/[0.15] dark:active:bg-white/[0.06]`;

export const SETTINGS_BUTTON_PRIMARY = `${SETTINGS_BUTTON_BASE} border border-transparent bg-mac-blue text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] hover:bg-mac-blue/90 active:bg-mac-blue/80`;

export const SEGMENT_CLASS =
  "h-[22px] rounded-[5px] border-0 bg-transparent px-2.5 text-[11.5px] text-mac-muted " +
  "data-[hovered=true]:text-mac-text " +
  "data-[selected=true]:bg-mac-surface data-[selected=true]:font-medium data-[selected=true]:text-mac-text " +
  "data-[selected=true]:shadow-[0_1px_2px_rgba(0,0,0,0.14)] " +
  "dark:data-[selected=true]:bg-white/[0.18] dark:data-[selected=true]:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

export function SettingsSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className="mb-2 pl-1 text-[12px] font-medium leading-[18px] text-mac-text/75">{title}</h2>
      <div className="settings-card flex flex-col divide-y divide-mac-line overflow-hidden rounded-[10px] bg-mac-chrome">
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-row flex min-h-[48px] items-center gap-6 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] leading-5 text-mac-text">{title}</div>
        {detail && (
          <p className="text-[11.5px] leading-4 text-mac-muted">{detail}</p>
        )}
      </div>
      <div className="min-w-0 max-w-full shrink-0">{children}</div>
    </div>
  );
}

/**
 * macOS switch: 38×22 track that turns the accent colour when on, with a white
 * thumb. Hand drawn because the library's slot classes do not receive the
 * selected state, which left the "on" track grey.
 */
export function SettingsSwitch({
  label,
  selected,
  onChange,
  disabled,
  animate = true,
}: {
  label: string;
  selected: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  /** Turn off while the real value is still loading, so it never slides in. */
  animate?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={selected}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!selected)}
      className={clsx(
        "relative h-[22px] w-[38px] shrink-0 rounded-full outline-none transition-colors duration-150",
        "focus-visible:ring-2 focus-visible:ring-mac-blue/50",
        selected
          ? "bg-mac-blue"
          : "bg-black/[0.16] data-[hovered=true]:bg-black/[0.22] dark:bg-white/[0.24]",
        disabled && "cursor-default opacity-45",
        !animate && "[&_*]:duration-0",
        !animate && "duration-0",
      )}
    >
      <span
        className={clsx(
          "pointer-events-none absolute left-[2px] top-[2px] size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] transition-transform duration-150",
          selected ? "translate-x-[16px]" : "translate-x-0",
        )}
      />
    </button>
  );
}

export function SettingsPageHeader({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) {
  return (
    <header className="mb-5">
      <h1 className="text-[19px] font-medium tracking-[-0.01em] text-mac-text">
        {title}
      </h1>
      {detail && <p className="mt-1 text-[12px] text-mac-muted">{detail}</p>}
    </header>
  );
}

import type { ComponentType } from "react";
import type { SFIconProps } from "sf-symbols-lib/dualtone";
import {
  SFAppGrid,
  SFArrowClockwise,
  SFChevronRight,
  SFDesktopcomputer,
  SFExternaldriveFill,
  SFFilmFill,
  SFFolderFill,
  SFGearshapeFill,
  SFHouseFill,
  SFInternaldriveFill,
  SFMusicNote,
  SFNetwork,
  SFPhotoFill,
  SFTrashFill,
} from "sf-symbols-lib/dualtone";
import { clsx } from "clsx";
import type { DriveKind } from "@oriel/shared";
import { useExplorer } from "../store/explorer";
import { formatBytes } from "../lib/format";

const SPECIAL_ICONS: Record<
  string,
  { Icon: ComponentType<SFIconProps>; tint: string }
> = {
  home: { Icon: SFHouseFill, tint: "text-[var(--folder-tint)]" },
  desktop: { Icon: SFDesktopcomputer, tint: "text-[#8e8e93]" },
  documents: { Icon: SFFolderFill, tint: "text-[var(--folder-tint)]" },
  downloads: { Icon: SFFolderFill, tint: "text-[var(--folder-tint)]" },
  pictures: { Icon: SFPhotoFill, tint: "text-[#ff7a8a]" },
  music: { Icon: SFMusicNote, tint: "text-[#ff5f8f]" },
  videos: { Icon: SFFilmFill, tint: "text-[#b48bff]" },
  applications: { Icon: SFAppGrid, tint: "text-[#0a84ff]" },
  tmp: { Icon: SFFolderFill, tint: "text-[#98989f]" },
};

const DRIVE_ICONS: Record<DriveKind, { Icon: ComponentType<SFIconProps>; tint: string }> = {
  fixed: { Icon: SFInternaldriveFill, tint: "text-[#98989f]" },
  removable: { Icon: SFExternaldriveFill, tint: "text-[var(--folder-tint)]" },
  network: { Icon: SFNetwork, tint: "text-[#5e5ce6]" },
  wsl: { Icon: SFInternaldriveFill, tint: "text-[#98989f]" },
  unknown: { Icon: SFExternaldriveFill, tint: "text-[#98989f]" },
};

const CARD =
  "rounded-[10px] border border-mac-line bg-black/[0.015] text-left " +
  "transition-colors duration-100 dark:bg-white/[0.025]";
const CARD_HOVER =
  "hover:bg-black/[0.04] dark:hover:bg-white/[0.06] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50";
/** Icon tile inside cards: white chip on the tinted card, ring instead of shadow. */
const ICON_TILE =
  "grid size-8 shrink-0 place-items-center rounded-[8px] bg-mac-surface " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] dark:bg-white/[0.07]";
const TOOL_BUTTON =
  "inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-mac-surface px-2.5 text-[12px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] transition-colors duration-100 " +
  "hover:bg-black/[0.04] dark:hover:bg-white/[0.08] " +
  "outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50";

function SectionHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center gap-2 px-0.5">
      <h2 className="text-[12px] font-semibold text-mac-text/85">{title}</h2>
      {hint && <span className="text-[10.5px] text-mac-muted">{hint}</span>}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

/**
 * Finder-like start page: the places people actually open every day, the
 * volumes with their real capacity, and the folders opened most recently.
 */
export function HomePage() {
  const specials = useExplorer((state) => state.specials);
  const drives = useExplorer((state) => state.drives);
  const recentFolders = useExplorer((state) => state.recentFolders);
  const system = useExplorer((state) => state.system);
  const navigate = useExplorer((state) => state.navigate);
  const openRecycle = useExplorer((state) => state.openRecycle);
  const openSettings = useExplorer((state) => state.openSettings);
  const reloadDrives = useExplorer((state) => state.loadDrives);

  const go = (path: string) => void navigate(path);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-mac-surface">
      <div className="mx-auto w-full max-w-[1040px] px-8 pb-14 pt-7">
        <header className="mb-7 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-mac-text">
              首页
            </h1>
            <p className="mt-1 truncate text-[11.5px] text-mac-muted">
              {system?.hostname ? `${system.hostname} · ` : ""}
              常用位置、磁盘与最近打开
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={TOOL_BUTTON}
              onClick={() => void openRecycle()}
            >
              <SFTrashFill size={13} className="text-mac-muted" />
              废纸篓
            </button>
            <button type="button" className={TOOL_BUTTON} onClick={openSettings}>
              <SFGearshapeFill size={13} className="text-mac-muted" />
              设置
            </button>
          </div>
        </header>

        <section className="mb-8">
          <SectionHeading title="常用位置" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {specials.map((folder) => {
              const spec = SPECIAL_ICONS[folder.icon] ?? {
                Icon: SFFolderFill,
                tint: "text-[var(--folder-tint)]",
              };
              return (
                <button
                  key={folder.id}
                  type="button"
                  title={folder.path}
                  onClick={() => go(folder.path)}
                  className={clsx(CARD, CARD_HOVER, "flex items-center gap-3 px-3 py-2.5")}
                >
                  <span className={ICON_TILE}>
                    <spec.Icon size={16} className={spec.tint} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-mac-text">
                      {folder.name}
                    </span>
                    <span className="mt-px block truncate text-[10.5px] text-mac-muted">
                      {folder.path}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="mb-8">
          <SectionHeading
            title="磁盘"
            action={
              <button
                type="button"
                title="重新读取磁盘容量"
                onClick={() => void reloadDrives()}
                className="flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                <SFArrowClockwise size={10} />
                刷新
              </button>
            }
          />
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {drives.map((drive) => {
              const icon = DRIVE_ICONS[drive.kind] ?? DRIVE_ICONS.unknown;
              const percent =
                drive.total > 0 ? Math.round((drive.used / drive.total) * 100) : 0;
              const tight = percent >= 90;
              return (
                <button
                  key={drive.path}
                  type="button"
                  title={drive.path}
                  onClick={() => go(drive.path)}
                  className={clsx(CARD, CARD_HOVER, "flex flex-col gap-2.5 px-3.5 py-3")}
                >
                  <span className="flex items-start gap-3">
                    <span className={ICON_TILE}>
                      <icon.Icon size={16} className={icon.tint} />
                    </span>
                    <span className="min-w-0 flex-1 pt-px">
                      <span className="block truncate text-[12.5px] font-medium text-mac-text">
                        {drive.label || drive.name}
                      </span>
                      <span className="mt-px block truncate text-[10.5px] text-mac-muted">
                        {drive.name} · 共 {formatBytes(drive.total)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        className={clsx(
                          "block text-[12px] font-semibold tabular-nums",
                          tight ? "text-[#ff9f0a]" : "text-mac-text",
                        )}
                      >
                        {percent}%
                      </span>
                      <span className="block text-[10px] tabular-nums text-mac-muted">
                        {formatBytes(drive.free)} 可用
                      </span>
                    </span>
                  </span>
                  <span className="h-[6px] overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
                    <span
                      className={clsx(
                        "block h-full rounded-full transition-[width] duration-300",
                        tight ? "bg-[#ff9f0a]" : "bg-mac-blue",
                      )}
                      style={{ width: `${Math.min(100, percent)}%` }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <SectionHeading
            title="最近打开"
            hint={recentFolders.length > 0 ? `${recentFolders.length} 个位置` : undefined}
          />
          {recentFolders.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 rounded-[10px] border border-dashed border-mac-line px-4 py-8 text-center">
              <SFFolderFill size={22} className="text-mac-muted/60" />
              <p className="text-[11.5px] text-mac-muted">打开过的文件夹会出现在这里</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-mac-line bg-black/[0.015] dark:bg-white/[0.025]">
              {recentFolders.map((path, index) => {
                const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
                return (
                  <button
                    key={path}
                    type="button"
                    title={path}
                    onClick={() => go(path)}
                    className={clsx(
                      "group grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_10px] items-center gap-3 px-3.5 py-2 text-left",
                      "transition-colors duration-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]",
                      "outline-none focus-visible:bg-black/[0.04] dark:focus-visible:bg-white/[0.06]",
                      index > 0 && "border-t border-mac-line/70",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <SFFolderFill
                        size={14}
                        className="shrink-0 text-[var(--folder-tint)]"
                      />
                      <span className="truncate text-[12.5px] text-mac-text">
                        {name}
                      </span>
                    </span>
                    <span className="truncate text-right font-mono text-[10.5px] text-mac-muted">
                      {path}
                    </span>
                    <SFChevronRight
                      size={8}
                      className="text-mac-muted opacity-0 transition-opacity group-hover:opacity-70"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

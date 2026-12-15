import { clsx } from "clsx";
import type { EntryDto } from "@oriel/shared";
import { ArrowUpRight, Cloud, CloudOff, Lock } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { FileIcon } from "../../lib/fileIcons";
import { thumbnailFor, thumbnailPreference } from "../../lib/thumbnails";
import { isArchivePath } from "../../lib/archivePath";

function StatusBadge({
  icon: Icon,
  label,
  size,
  glyph,
  className,
}: {
  icon: LucideIcon;
  label: string;
  size: number;
  glyph: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      title={label}
      className={clsx(
        "pointer-events-none absolute z-[1] grid place-items-center rounded-full",
        "border border-black/[0.1] bg-mac-surface shadow-sm dark:border-white/[0.22]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <Icon size={glyph} strokeWidth={2.4} />
    </span>
  );
}

/**
 * The one picture every view draws for a file.
 *
 * Thumbnails (images, PDF, Office, video, audio, SVG) win; a shell icon is the
 * next best answer for shortcuts and executables; otherwise `FileIcon` draws
 * the generated document icon. Keeping the resolution here is what makes the
 * grid, list, columns, gallery and split panes agree.
 *
 * The status layer is what Finder puts on top of the artwork: an alias arrow
 * for links, a lock for read-only files and a cloud glyph for provider
 * placeholders. Hidden files are dimmed instead of badged, like macOS.
 */
export function EntryIcon({
  entry,
  size,
  className,
}: {
  entry: EntryDto;
  size: number;
  className?: string;
}) {
  const shellIcon = useExplorer((state) =>
    entry.kind === "file" ? state.shellIcons[entry.path] : undefined,
  );
  const preference = thumbnailPreference(entry.ext);
  const showThumbnails = useExplorer(state => state.showThumbnails && state[preference]);
  const scale = useExplorer(state => state.appearance.scale);
  const density = (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) * Number(scale) / 100;
  // Match the service's cache buckets; leave headroom for high-DPI displays.
  const pixels = size * Math.max(2, density * 1.5);
  const resolution = pixels <= 64 ? 64 : pixels <= 128 ? 128 : pixels <= 256 ? 256 : 512;
  const thumbnailUrl = showThumbnails ? thumbnailFor(entry, resolution) : undefined;

  // Archive contents are reported read-only for write protection; that is an
  // implementation detail, not a lock the user should see on every file.
  const archive = isArchivePath(entry.path);
  const badge = Math.max(9, Math.min(18, Math.round(size * 0.3)));
  const glyph = Math.max(6, Math.round(badge * 0.62));

  return (
    <span
      className={clsx("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <span className="grid place-items-center">
        <FileIcon
          entry={entry}
          size={size}
          shellIcon={shellIcon}
          thumbnailUrl={thumbnailUrl}
        />
      </span>

      {entry.kind === "file" && entry.isLink && (
        <StatusBadge
          icon={ArrowUpRight}
          label="链接"
          size={badge}
          glyph={glyph}
          className="-bottom-0.5 -left-0.5 text-mac-blue"
        />
      )}
      {entry.kind === "file" && entry.readonly && !archive && (
        <StatusBadge
          icon={Lock}
          label="只读"
          size={badge}
          glyph={glyph}
          className="-bottom-0.5 -right-0.5 text-mac-muted"
        />
      )}
      {entry.kind === "file" && entry.cloud && (
        <StatusBadge
          icon={entry.cloud === "offline" ? CloudOff : Cloud}
          label={entry.cloud === "offline" ? "离线文件" : "云端文件（按需下载）"}
          size={badge}
          glyph={glyph}
          className="-top-0.5 -right-0.5 text-mac-blue"
        />
      )}
    </span>
  );
}

import { clsx } from "clsx";
import type { EntryDto } from "@oriel/shared";
import { ArrowUpRight, Cloud, CloudOff, Lock } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { FileIcon } from "../../lib/fileIcons";
import { thumbnailFor } from "../../lib/thumbnails";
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
  const showThumbnails = useExplorer((state) => state.showThumbnails);
  const thumbnailUrl = showThumbnails
    ? thumbnailFor(entry, size * 2)
    : undefined;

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
      <span
        className={clsx(
          "grid place-items-center",
          entry.hidden && "opacity-[0.55]",
        )}
      >
        <FileIcon
          entry={entry}
          size={size}
          shellIcon={shellIcon}
          thumbnailUrl={thumbnailUrl}
        />
      </span>

      {entry.isLink && (
        <StatusBadge
          icon={ArrowUpRight}
          label="链接"
          size={badge}
          glyph={glyph}
          className="-bottom-0.5 -left-0.5 text-mac-blue"
        />
      )}
      {entry.readonly && !archive && (
        <StatusBadge
          icon={Lock}
          label="只读"
          size={badge}
          glyph={glyph}
          className="-bottom-0.5 -right-0.5 text-mac-muted"
        />
      )}
      {entry.cloud && (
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

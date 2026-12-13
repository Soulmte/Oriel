import type { ComponentType } from "react";
import {
  SFAppGrid,
  SFArrowDownCircleFill,
  SFClockFill,
  SFDesktopcomputer,
  SFDocumentFill,
  SFExternaldriveFill,
  SFFilmFill,
  SFInternaldriveFill,
  SFMusicNote,
  SFNetwork,
  SFPersonCropCircleFill,
  SFPhotoFill,
} from "sf-symbols-lib/dualtone";
import type { DriveKind } from "@oriel/shared";
import { FolderIcon } from "../components/files/FolderIcon";

/**
 * One icon language for every place a folder or volume is listed: the
 * sidebar, the home page and the favourites all read from here, so the same
 * location never looks like two different things.
 */
export type LocationIconComponent = ComponentType<{
  size?: number;
  className?: string;
  selected?: boolean;
}>;

export interface LocationIcon {
  Icon: LocationIconComponent;
  tint: string;
}

/** Keyed by the `icon` field the service reports for a special folder. */
export const SPECIAL_ICONS: Record<string, LocationIcon> = {
  home: { Icon: SFPersonCropCircleFill, tint: "text-mac-blue" },
  desktop: { Icon: SFDesktopcomputer, tint: "text-[#8e8e93]" },
  documents: { Icon: SFDocumentFill, tint: "text-[#0a84ff]" },
  downloads: { Icon: SFArrowDownCircleFill, tint: "text-[#30d158]" },
  pictures: { Icon: SFPhotoFill, tint: "text-[#ff7a8a]" },
  music: { Icon: SFMusicNote, tint: "text-[#ff5f8f]" },
  videos: { Icon: SFFilmFill, tint: "text-[#b48bff]" },
  applications: { Icon: SFAppGrid, tint: "text-[#0a84ff]" },
  tmp: { Icon: SFClockFill, tint: "text-[#98989f]" },
};

export const FALLBACK_SPECIAL_ICON: LocationIcon = {
  Icon: FolderIcon,
  tint: "",
};

/** Fixed, removable and network volumes read as different things at a glance. */
export const DRIVE_ICONS: Record<DriveKind, LocationIcon> = {
  fixed: { Icon: SFInternaldriveFill, tint: "text-[#98989f]" },
  removable: { Icon: SFExternaldriveFill, tint: "text-[var(--folder-tint)]" },
  network: { Icon: SFNetwork, tint: "text-[#5e5ce6]" },
  wsl: { Icon: SFInternaldriveFill, tint: "text-[#98989f]" },
  unknown: { Icon: SFExternaldriveFill, tint: "text-[#98989f]" },
};

export const FALLBACK_DRIVE_ICON: LocationIcon = DRIVE_ICONS.unknown;

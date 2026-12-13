import { useMemo } from "react";
import { useExplorer } from "../store/explorer";
import { samePath } from "../lib/format";
import {
  DRIVE_ICONS,
  FALLBACK_DRIVE_ICON,
  FALLBACK_SPECIAL_ICON,
  SPECIAL_ICONS,
} from "../lib/locationIcons";
import type { LocationIcon } from "../lib/locationIcons";

/**
 * The sidebar icon for a folder that is a drive root or a known special
 * folder; null for an ordinary directory. Keeps the listing and the sidebar
 * speaking the same icon language.
 */
export function useLocationIcon(
  path: string,
  isDirectory: boolean,
): LocationIcon | null {
  const drives = useExplorer((state) => state.drives);
  const specials = useExplorer((state) => state.specials);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");

  return useMemo(() => {
    if (!isDirectory || !path) return null;
    const drive = drives.find((item) => samePath(item.path, path, platform));
    if (drive) return DRIVE_ICONS[drive.kind] ?? FALLBACK_DRIVE_ICON;
    const special = specials.find((item) =>
      samePath(item.path, path, platform),
    );
    if (special) return SPECIAL_ICONS[special.icon] ?? FALLBACK_SPECIAL_ICON;
    return null;
  }, [path, isDirectory, drives, specials, platform]);
}

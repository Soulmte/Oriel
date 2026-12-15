import { useEffect } from "react";
import { useExplorer } from "../store/explorer";
import {
  COLUMN_WIDTH_RANGE,
  GALLERY_ITEM_RANGE,
  GRID_ICON_RANGE,
  LIST_ROW_RANGE,
  clampMetric,
} from "../lib/appearance";

/**
 * Ctrl + wheel is the file-manager standard for "make these bigger": icon
 * tiles, list rows, gallery cards and column widths. The listener is
 * non-passive so WebView2 does not also zoom the whole UI, and it only reacts
 * over the file canvas (not the sidebar, inspector or dialogs).
 */
export function useViewResize() {
  useEffect(() => {
    // Trackpads can emit dozens of wheel events per second; 30 fps is enough
    // for a size preview and keeps the virtualizers from re-laying out constantly.
    let lastUpdate = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.deltaY === 0) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-file-canvas]")) return;
      if (target.closest('aside[aria-label="信息"]')) return;

      const store = useExplorer.getState();
      if (store.route !== "files") return;
      event.preventDefault();

      const now = performance.now();
      if (now - lastUpdate < 32) return;
      lastUpdate = now;

      const direction = event.deltaY < 0 ? 1 : -1;
      const appearance = store.appearance;
      const view = target.closest<HTMLElement>("[data-resize-view]")?.dataset.resizeView ?? store.view;
      if (view === "grid") {
        store.setAppearance(
          "gridIconSize",
          clampMetric(
            appearance.gridIconSize + direction * GRID_ICON_RANGE.step,
            GRID_ICON_RANGE,
          ),
        );
      } else if (view === "list") {
        store.setAppearance(
          "listRowHeight",
          clampMetric(
            appearance.listRowHeight + direction * LIST_ROW_RANGE.step,
            LIST_ROW_RANGE,
          ),
        );
      } else if (view === "gallery") {
        store.setAppearance(
          "galleryItemWidth",
          clampMetric(
            appearance.galleryItemWidth + direction * GALLERY_ITEM_RANGE.step,
            GALLERY_ITEM_RANGE,
          ),
        );
      } else if (view === "column") {
        store.setAppearance(
          "columnWidth",
          clampMetric(
            appearance.columnWidth + direction * COLUMN_WIDTH_RANGE.step,
            COLUMN_WIDTH_RANGE,
          ),
        );
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
}

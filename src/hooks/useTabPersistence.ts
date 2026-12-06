import { useEffect } from "react";
import { TABS_KEY, useExplorer } from "../store/explorer";
import { isSecondaryWindow } from "../lib/window";

/**
 * Remembers the open tab paths so the next launch can restore them. History,
 * selection and scroll are intentionally not persisted: they are cheap to
 * rebuild and stale entries would be confusing.
 */
export function useTabPersistence(): void {
  const tabs = useExplorer((state) => state.tabs);
  const activeTabId = useExplorer((state) => state.activeTabId);
  const restoreTabs = useExplorer((state) => state.restoreTabs);
  const tabsReady = useExplorer((state) => state.tabsReady);

  useEffect(() => {
    // Do not touch storage before init has read the previous session.
    if (!tabsReady) return;
    // Secondary windows are independent scratch views; never let them replace
    // the tab strip the main window will restore next launch.
    if (isSecondaryWindow()) return;
    try {
      if (!restoreTabs || tabs.length === 0) {
        localStorage.removeItem(TABS_KEY);
        return;
      }
      const active = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
      localStorage.setItem(
        TABS_KEY,
        JSON.stringify({
          version: 1,
          activePath: active?.path ?? "",
          paths: tabs.slice(0, 12).map((tab) => tab.path),
        }),
      );
    } catch {
      // Storage is best effort.
    }
  }, [tabs, activeTabId, restoreTabs, tabsReady]);
}

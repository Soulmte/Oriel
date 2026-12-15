import type { TabState } from "../types";

export const TABS_KEY = "oriel:tabs";
const LAST_PATH_KEY = "oriel:last-path";
export const RECENT_KEY = "oriel:recent-folders";
export const RECENT_FILES_KEY = "oriel:recent-files";

export function readLastPath() {
  try { return localStorage.getItem(LAST_PATH_KEY); } catch { return null; }
}

export function saveLocation(path: string, recent: string[]) {
  try { localStorage.setItem(LAST_PATH_KEY, path); } catch { /* optional */ }
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* optional */ }
}

export function readTabSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null");
    if (!Array.isArray(saved?.paths) || (saved.version != null && saved.version !== 1)) return null;
    const paths: string[] = saved.paths.filter((p: unknown) => typeof p === "string" && p.trim()).slice(0, 12);
    return { paths, activePath: typeof saved.activePath === "string" ? saved.activePath : "",
      activeIndex: Number.isInteger(saved.activeIndex) ? Number(saved.activeIndex) : -1 };
  } catch { return null; }
}

export function saveTabSession(tabs: TabState[], activeId: string) {
  try {
    if (!tabs.length) return localStorage.removeItem(TABS_KEY);
    const active = tabs.find(tab => tab.id === activeId) ?? tabs[0];
    const paths = tabs.slice(0, 12).map(tab => tab.path);
    const activeIndex = Math.min(tabs.indexOf(active), paths.length - 1);
    paths[activeIndex] = active.path;
    localStorage.setItem(TABS_KEY, JSON.stringify({ version: 1, activePath: active.path, activeIndex, paths }));
  } catch { /* The current session remains usable without storage. */ }
}

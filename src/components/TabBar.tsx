import { clsx } from "clsx";
import { SFFolderFill, SFPlus, SFXmark } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../store/explorer";
import { basename } from "../lib/format";

/** Finder-style tab strip; hidden while the window is on any non-file route. */
export function TabBar() {
  const tabs = useExplorer((state) => state.tabs);
  const activeTabId = useExplorer((state) => state.activeTabId);
  const switchTab = useExplorer((state) => state.switchTab);
  const closeTab = useExplorer((state) => state.closeTab);
  const openTab = useExplorer((state) => state.openTab);

  if (tabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="标签页"
      className="flex h-9 shrink-0 items-stretch gap-1 border-b border-mac-line bg-mac-chrome/40 px-2 pt-1.5 [scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        const title = basename(tab.path) || tab.path;
        return (
          <div
            key={tab.id}
            data-tab
            className={clsx(
              "group flex h-7 max-w-[220px] min-w-[112px] shrink-0 items-center gap-1 rounded-t-[7px] pl-2 pr-1 text-[12px] transition-colors",
              active
                ? "bg-mac-surface text-mac-text shadow-[0_-1px_2px_rgba(0,0,0,0.06)]"
                : "text-mac-muted hover:bg-black/[0.045] hover:text-mac-text dark:hover:bg-white/[0.06]",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              title={tab.path}
              onClick={() => switchTab(tab.id)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  closeTab(tab.id);
                }
              }}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
            >
              <SFFolderFill
                size={12}
                className="shrink-0 text-[var(--folder-tint)]"
              />
              <span className="truncate">{title}</span>
            </button>
            <button
              type="button"
              aria-label={`关闭 ${title}`}
              title="关闭标签页 (Ctrl+W)"
              onClick={() => closeTab(tab.id)}
              className={clsx(
                "grid size-4 shrink-0 place-items-center rounded-[3px] text-mac-muted transition-opacity hover:bg-black/[0.08] hover:text-mac-text dark:hover:bg-white/[0.12]",
                active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <SFXmark size={8} />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        aria-label="新建标签页"
        title="新建标签页 (Ctrl+T)"
        onClick={() => openTab()}
        className="mb-1 grid size-6 shrink-0 place-items-center self-center rounded-[6px] text-mac-muted outline-none transition-colors hover:bg-black/[0.06] hover:text-mac-text focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.09]"
      >
        <SFPlus size={11} />
      </button>
    </div>
  );
}

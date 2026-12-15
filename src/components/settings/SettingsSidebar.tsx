import { SidebarSample } from "./SettingsSamples";
import { useExplorer } from "../../store/explorer";
import {
  SETTINGS_BUTTON,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "./shared";

export function SettingsSidebar() {
  const sidebarFavorites = useExplorer((state) => state.sidebarFavorites);
  const setSidebarFavorites = useExplorer((state) => state.setSidebarFavorites);
  const sidebarSections = useExplorer((state) => state.sidebarSections);
  const setSidebarSection = useExplorer((state) => state.setSidebarSection);
  const specials = useExplorer((state) => state.specials);
  const hiddenSpecialFolders = useExplorer(
    (state) => state.hiddenSpecialFolders,
  );
  const setSpecialFolderVisible = useExplorer(
    (state) => state.setSpecialFolderVisible,
  );
  const resetSpecialFolders = useExplorer(
    (state) => state.resetSpecialFolders,
  );

  return (
    <>
      <SettingsPageHeader
        title="侧边栏"
        detail="常用位置、收藏与各分区的显示方式"
      />

      <SettingsSection title="侧边栏预览">
        <SidebarSample />
      </SettingsSection>

      <SettingsSection title="常用位置">
        <SettingsRow title="显示「常用位置」" detail="个人、桌面、下载等系统目录">
          <SettingsSwitch
            label="侧边栏常用位置"
            selected={sidebarFavorites}
            onChange={setSidebarFavorites}
          />
        </SettingsRow>

        <SettingsRow
          title="显示哪些位置"
          detail="取消勾选只会从侧边栏隐藏，仍可通过地址栏进入"
        >
          <div className="flex flex-col items-end gap-2">
            <div className="grid w-[320px] max-w-full grid-cols-[repeat(auto-fit,minmax(86px,1fr))] gap-x-3 gap-y-2">
              {specials.length === 0 && (
                <span className="col-span-3 text-[12px] text-mac-muted">
                  正在加载…
                </span>
              )}
              {specials.map((folder) => {
                const visible = !hiddenSpecialFolders.includes(folder.id);
                return (
                  <label
                    key={folder.id}
                    className="flex cursor-default items-center gap-1.5 text-[12px] text-mac-text"
                  >
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={() =>
                        setSpecialFolderVisible(folder.id, !visible)
                      }
                      className="size-3.5 shrink-0 accent-mac-blue"
                    />
                    <span className="truncate">{folder.name}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              className={SETTINGS_BUTTON}
              onClick={resetSpecialFolders}
            >
              恢复推荐
            </button>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="分区">
        <SettingsRow
          title="「我的收藏」"
          detail="右键文件夹或点侧边栏的 + 添加；可在侧边栏拖动排序"
        >
          <SettingsSwitch
            label="侧边栏我的收藏"
            selected={sidebarSections.pinned}
            onChange={(value) => setSidebarSection("pinned", value)}
          />
        </SettingsRow>

        <SettingsRow title="「位置」" detail="磁盘列表与废纸篓">
          <SettingsSwitch
            label="侧边栏位置"
            selected={sidebarSections.locations}
            onChange={(value) => setSidebarSection("locations", value)}
          />
        </SettingsRow>

        <SettingsRow title="「标签」" detail="颜色标签与按标签筛选">
          <SettingsSwitch
            label="侧边栏标签"
            selected={sidebarSections.tags}
            onChange={(value) => setSidebarSection("tags", value)}
          />
        </SettingsRow>

        <SettingsRow title="「工具」" detail="进程、端口、磁盘清理、卸载与图床">
          <SettingsSwitch
            label="侧边栏工具"
            selected={sidebarSections.tools}
            onChange={(value) => setSidebarSection("tools", value)}
          />
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

import { ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { SelectionSample } from "./SettingsSamples";
import { useExplorer } from "../../store/explorer";
import {
  SEGMENT_CLASS,
  SEGMENT_TRACK,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "./shared";

export function SettingsOperations() {
  const singleClickOpen = useExplorer((state) => state.singleClickOpen);
  const setSingleClickOpen = useExplorer((state) => state.setSingleClickOpen);
  const itemCheckboxes = useExplorer(state => state.itemCheckboxes);
  const setItemCheckboxes = useExplorer(state => state.setItemCheckboxes);
  const selectionBar = useExplorer((state) => state.selectionBar);
  const setSelectionBar = useExplorer((state) => state.setSelectionBar);
  const startLocation = useExplorer((state) => state.startLocation);
  const setStartLocation = useExplorer((state) => state.setStartLocation);
  const restoreTabs = useExplorer((state) => state.restoreTabs);
  const setRestoreTabs = useExplorer((state) => state.setRestoreTabs);
  const externalOpenMode = useExplorer((state) => state.externalOpenMode);
  const setExternalOpenMode = useExplorer(
    (state) => state.setExternalOpenMode,
  );

  return (
    <>
      <SettingsPageHeader
        title="操作"
        detail="打开方式、选择行为与启动时的窗口状态"
      />

      <SettingsSection title="鼠标与选择">
        <SelectionSample />
        <SettingsRow
          title="单击打开"
          detail="点一下就直接打开项目，按住 Ctrl / Shift 仍可多选"
        >
          <SettingsSwitch
            label="单击打开"
            selected={singleClickOpen}
            onChange={setSingleClickOpen}
          />
        </SettingsRow>

        <SettingsRow title="显示项目复选框" detail="在列表和网格中直接勾选多个项目">
          <SettingsSwitch label="显示项目复选框" selected={itemCheckboxes} onChange={setItemCheckboxes} />
        </SettingsRow>
        <SettingsRow
          title="选中时在状态栏显示操作"
          detail="选中项目时在窗口底部状态栏内显示常用操作，不必每次都右键"
        >
          <SettingsSwitch
            label="选中时在状态栏显示操作"
            selected={selectionBar}
            onChange={setSelectionBar}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="启动与打开">
        <SettingsRow title="启动位置" detail="下次打开窗口时先显示哪个位置">
          <ToggleButtonGroup
            aria-label="启动位置"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[startLocation]}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === "last" || next === "home" || next === "start") {
                setStartLocation(next);
              }
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            <ToggleButton id="last" className={SEGMENT_CLASS}>
              上次位置
            </ToggleButton>
            <ToggleButton id="start" className={SEGMENT_CLASS}>
              首页
            </ToggleButton>
            <ToggleButton id="home" className={SEGMENT_CLASS}>
              个人文件夹
            </ToggleButton>
          </ToggleButtonGroup>
        </SettingsRow>

        <SettingsRow
          title="恢复上次的标签页"
          detail="启动位置为「上次位置」时，重新打开上次所有的标签页"
        >
          <SettingsSwitch
            label="恢复上次的标签页"
            disabled={startLocation !== "last"}
            selected={restoreTabs}
            onChange={setRestoreTabs}
          />
        </SettingsRow>

        <SettingsRow
          title="从其他应用打开"
          detail="在资源管理器或其他应用中用 Oriel 打开文件夹时，如何呈现这个位置"
        >
          <ToggleButtonGroup
            aria-label="从其他应用打开"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[externalOpenMode]}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === "tab" || next === "window") {
                setExternalOpenMode(next);
              }
            }}
            size="sm"
            className={SEGMENT_TRACK}
          >
            <ToggleButton id="tab" className={SEGMENT_CLASS}>
              新建标签页
            </ToggleButton>
            <ToggleButton id="window" className={SEGMENT_CLASS}>
              新窗口
            </ToggleButton>
          </ToggleButtonGroup>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

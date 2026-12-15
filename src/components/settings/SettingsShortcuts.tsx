import { useEffect, useState } from "react";
import { SFArrowCounterclockwise } from "sf-symbols-lib/dualtone";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import {
  SHORTCUTS,
  SHORTCUT_GROUPS,
  comboFromEvent,
  effectiveCombo,
  findConflict,
  formatCombo,
} from "../../lib/shortcuts";
import {
  SETTINGS_BUTTON,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
} from "./shared";

/** Keycap-like trigger: reads like a keyboard key, turns blue while recording. */
const KEY_BUTTON =
  "inline-flex h-7 min-w-[72px] items-center justify-center rounded-[6px] border px-2 text-[12px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-mac-blue/60";
const KEY_IDLE =
  "border-black/[0.12] bg-[#f7f7f9] text-mac-text shadow-[0_0.5px_1.5px_rgba(0,0,0,0.06)] hover:bg-[#f0f0f3] dark:border-white/[0.12] dark:bg-white/[0.09] dark:hover:bg-white/[0.15]";
const KEY_RECORDING =
  "border-mac-blue bg-mac-blue/10 text-mac-blue";

export function SettingsShortcuts() {
  const overrides = useExplorer((state) => state.shortcutOverrides);
  const setShortcut = useExplorer((state) => state.setShortcut);
  const resetShortcut = useExplorer((state) => state.resetShortcut);
  const resetAllShortcuts = useExplorer((state) => state.resetAllShortcuts);

  const [recording, setRecording] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) return;
    /**
     * Capture phase so the key never reaches the explorer handler (which would
     * e.g. close a tab while the user is trying to bind Ctrl+W).
     */
    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(null);
        setError(null);
        return;
      }
      const combo = comboFromEvent(event);
      if (!combo) return; // A bare modifier is not a binding yet.
      const conflict = findConflict(recording, combo, overrides);
      if (conflict) {
        setError(`「${formatCombo(combo)}」已被「${conflict.label}」使用`);
        return;
      }
      setShortcut(recording, combo);
      setRecording(null);
      setError(null);
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [recording, overrides, setShortcut]);

  return (
    <>
      <SettingsPageHeader
        title="快捷键"
        detail="点击按键后按下新的组合键；Esc 取消，冲突的组合不会被保存"
      />

      <div className="settings-card flex items-center justify-between gap-4 rounded-[10px] bg-mac-chrome px-3.5 py-2.5">
        <p className="text-[11.5px] leading-4 text-mac-muted">
          Esc、方向键、输入即选等固定按键不可修改；分区视图内的快捷键保持不变。
          纯字母组合会被「输入即选」占用，建议搭配 Ctrl 或 Alt。
        </p>
        <button
          type="button"
          className={SETTINGS_BUTTON}
          onClick={() => {
            resetAllShortcuts();
            setRecording(null);
            setError(null);
          }}
        >
          恢复全部默认
        </button>
      </div>

      {error && (
        <p className="mt-2 px-1 text-[11.5px] text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {SHORTCUT_GROUPS.map((group) => {
        const items = SHORTCUTS.filter((def) => def.group === group);
        if (items.length === 0) return null;
        return (
          <SettingsSection key={group} title={group}>
            {items.map((def) => {
              const combo = effectiveCombo(def.id, overrides);
              const customized = Boolean(overrides[def.id]);
              const isRecording = recording === def.id;
              return (
                <SettingsRow
                  key={def.id}
                  title={def.label}
                  detail={def.detail}
                >
                  <div className="flex items-center gap-1.5">
                    {def.aliases && def.aliases.length > 0 && (
                      <span className="text-[10.5px] text-mac-muted">
                        或 {def.aliases.map(formatCombo).join(" / ")}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`修改${def.label}快捷键`}
                      onClick={() => {
                        setRecording(isRecording ? null : def.id);
                        setError(null);
                      }}
                      className={clsx(
                        KEY_BUTTON,
                        isRecording ? KEY_RECORDING : KEY_IDLE,
                      )}
                    >
                      {isRecording ? "请按键…" : formatCombo(combo)}
                    </button>
                    <button
                      type="button"
                      title="恢复默认"
                      aria-label={`恢复${def.label}默认快捷键`}
                      disabled={!customized}
                      onClick={() => {
                        resetShortcut(def.id);
                        setRecording(null);
                        setError(null);
                      }}
                      className={clsx(
                        "grid size-6 place-items-center rounded-[5px] text-mac-muted transition-colors",
                        customized
                          ? "hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                          : "opacity-0 pointer-events-none",
                      )}
                    >
                      <SFArrowCounterclockwise size={12} />
                    </button>
                  </div>
                </SettingsRow>
              );
            })}
          </SettingsSection>
        );
      })}
    </>
  );
}

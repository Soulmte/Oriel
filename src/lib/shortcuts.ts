/**
 * Keyboard shortcut registry.
 *
 * Every customizable binding lives here once: the key handler, the settings
 * page and the menus that show a hint all read the same table, so rebinding an
 * action updates every place it is advertised.
 */

export type ShortcutGroup = "通用" | "标签页" | "导航" | "查看" | "文件操作";

export interface ShortcutDef {
  id: string;
  label: string;
  group: ShortcutGroup;
  /** Default binding, canonical form: modifiers in ctrl, alt, shift order. */
  combo: string;
  /** Extra fixed bindings that are not offered for editing. */
  aliases?: string[];
  /** What the action does, shown under the label in settings. */
  detail?: string;
}

export const SHORTCUTS: ShortcutDef[] = [
  // 通用
  { id: "settings", label: "打开设置", group: "通用", combo: "ctrl+," },
  { id: "search", label: "搜索", group: "通用", combo: "ctrl+f" },
  { id: "info", label: "显示简介", group: "通用", combo: "ctrl+i" },
  { id: "hidden", label: "显示隐藏文件", group: "通用", combo: "ctrl+h" },
  {
    id: "reload",
    label: "刷新",
    group: "通用",
    combo: "f5",
    aliases: ["ctrl+r"],
  },

  // 标签页
  { id: "new-window", label: "新窗口", group: "标签页", combo: "ctrl+n" },
  { id: "new-tab", label: "新建标签页", group: "标签页", combo: "ctrl+t" },
  { id: "close-tab", label: "关闭标签页", group: "标签页", combo: "ctrl+w" },
  {
    id: "switch-tab",
    label: "切换标签页",
    group: "标签页",
    combo: "ctrl+tab",
    detail: "按住 Shift 反向切换",
  },

  // 导航
  { id: "back", label: "后退", group: "导航", combo: "ctrl+[" },
  { id: "forward", label: "前进", group: "导航", combo: "ctrl+]" },
  { id: "up", label: "上一级", group: "导航", combo: "backspace" },
  { id: "edit-path", label: "编辑地址栏", group: "导航", combo: "ctrl+l" },
  {
    id: "go-to-folder",
    label: "前往文件夹",
    group: "导航",
    combo: "ctrl+shift+g",
    detail: "与编辑地址栏相同，打开路径输入框",
  },

  // 查看
  { id: "grid-view", label: "图标视图", group: "查看", combo: "ctrl+1" },
  { id: "list-view", label: "列表视图", group: "查看", combo: "ctrl+2" },
  {
    id: "quick-look",
    label: "快速预览",
    group: "查看",
    combo: "space",
    aliases: ["ctrl+y"],
  },

  // 文件操作
  { id: "select-all", label: "全选", group: "文件操作", combo: "ctrl+a" },
  { id: "copy", label: "复制", group: "文件操作", combo: "ctrl+c" },
  { id: "cut", label: "剪切", group: "文件操作", combo: "ctrl+x" },
  { id: "paste", label: "粘贴", group: "文件操作", combo: "ctrl+v" },
  { id: "duplicate", label: "复制副本", group: "文件操作", combo: "ctrl+d" },
  {
    id: "new-folder",
    label: "新建文件夹",
    group: "文件操作",
    combo: "ctrl+shift+n",
  },
  { id: "rename", label: "重命名", group: "文件操作", combo: "f2" },
  {
    id: "delete",
    label: "移到废纸篓",
    group: "文件操作",
    combo: "delete",
    detail: "按住 Shift 永久删除",
  },
  {
    id: "open",
    label: "打开",
    group: "文件操作",
    combo: "enter",
    aliases: ["ctrl+o"],
  },
  { id: "undo", label: "撤销", group: "文件操作", combo: "ctrl+z" },
];

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  "通用",
  "标签页",
  "导航",
  "查看",
  "文件操作",
];

export const SHORTCUT_STORAGE_KEY = "oriel:pref-shortcuts";

const SHORTCUT_BY_ID = new Map(SHORTCUTS.map((def) => [def.id, def]));

export function shortcutDef(id: string): ShortcutDef | undefined {
  return SHORTCUT_BY_ID.get(id);
}

/** User overrides, id -> combo. Only changed bindings are stored. */
export type ShortcutOverrides = Record<string, string>;

export function readShortcutOverrides(): ShortcutOverrides {
  try {
    const raw = localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: ShortcutOverrides = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      // Drop entries for actions that no longer exist and junk values.
      if (SHORTCUT_BY_ID.has(id) && typeof value === "string" && value) {
        out[id] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeShortcutOverrides(overrides: ShortcutOverrides): void {
  try {
    localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Preferences are best effort; the session keeps its in-memory values.
  }
}

export function effectiveCombo(id: string, overrides: ShortcutOverrides): string {
  return overrides[id] ?? SHORTCUT_BY_ID.get(id)?.combo ?? "";
}

/** Every binding, defaults merged with overrides. */
export function effectiveShortcuts(
  overrides: ShortcutOverrides,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of SHORTCUTS) out[def.id] = overrides[def.id] ?? def.combo;
  return out;
}

/** The other action already using `combo`, if any. */
export function findConflict(
  id: string,
  combo: string,
  overrides: ShortcutOverrides,
): ShortcutDef | undefined {
  return SHORTCUTS.find(
    (def) => def.id !== id && effectiveCombo(def.id, overrides) === combo,
  );
}

const MODIFIER_KEYS = new Set(["control", "shift", "alt", "meta", "os"]);

/**
 * Canonical combo for an event, or null for a bare modifier press.
 * `Ctrl` and `Cmd` are treated as the same modifier, like the key handler.
 */
export function comboFromEvent(event: KeyboardEvent): string | null {
  if (event.code === "Space" || event.key === " ") return withModifiers(event, "space");
  const key = event.key.toLowerCase();
  if (!key || MODIFIER_KEYS.has(key)) return null;
  return withModifiers(event, key);
}

function withModifiers(event: KeyboardEvent, key: string): string {
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("ctrl");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

/** Drops Shift so Shift+Delete still reaches the Delete action. */
export function comboWithoutShift(combo: string): string {
  return combo
    .split("+")
    .filter((part) => part !== "shift")
    .join("+");
}

const KEY_LABELS: Record<string, string> = {
  space: "空格",
  enter: "Enter",
  escape: "Esc",
  backspace: "Backspace",
  delete: "Delete",
  tab: "Tab",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

export function formatCombo(combo: string): string {
  if (!combo) return "未设置";
  return combo
    .split("+")
    .map((part) => {
      if (part === "ctrl") return "Ctrl";
      if (part === "alt") return "Alt";
      if (part === "shift") return "Shift";
      return KEY_LABELS[part] ?? part.toUpperCase();
    })
    .join("+");
}

/** Formatted binding for menus and tooltips. */
export function shortcutLabel(id: string, overrides: ShortcutOverrides): string {
  return formatCombo(effectiveCombo(id, overrides));
}

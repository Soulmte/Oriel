import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import type { TagAssignments, TagDefinition } from "../../lib/tags";
import {
  SETTINGS_BUTTON,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
} from "./shared";

interface ExportFile {
  version: number;
  exportedAt: string;
  definitions: TagDefinition[];
  assignments: TagAssignments;
}

function TagDefinitionRow({
  tag,
  count,
  onUpdate,
  onDelete,
}: {
  tag: TagDefinition;
  count: number;
  onUpdate: (patch: Partial<Pick<TagDefinition, "name" | "color">>) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(tag.name);

  useEffect(() => {
    setName(tag.name);
  }, [tag.name]);

  const commit = () => {
    const clean = name.trim();
    if (!clean) {
      setName(tag.name);
      return;
    }
    if (clean !== tag.name) onUpdate({ name: clean });
  };

  return (
    <div className="group flex h-10 items-center gap-2.5 px-3">
      <input
        type="color"
        aria-label={`${tag.name}的颜色`}
        value={tag.color}
        onChange={(event) => onUpdate({ color: event.target.value })}
        className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
      />
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setName(tag.name);
            event.currentTarget.blur();
          }
        }}
        aria-label="标签名称"
        className="h-7 min-w-0 flex-1 rounded-[5px] border border-transparent bg-transparent px-1.5 text-[12.5px] text-mac-text outline-none transition-colors hover:border-mac-line focus:border-mac-blue focus:bg-mac-surface"
      />
      <span className="w-10 shrink-0 text-right text-[10.5px] tabular-nums text-mac-muted">
        {count} 项
      </span>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`删除标签 ${tag.name}`}
        title="删除标签"
        className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted/60 opacity-0 outline-none transition-colors hover:bg-[#ff3b30]/10 hover:text-[#ff3b30] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-mac-blue/60 group-hover:opacity-100"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );
}

export function SettingsTags() {
  const definitions = useExplorer((state) => state.tagDefinitions);
  const assignments = useExplorer((state) => state.tagAssignments);
  const addTagDefinition = useExplorer((state) => state.addTagDefinition);
  const updateTagDefinition = useExplorer((state) => state.updateTagDefinition);
  const deleteTagDefinition = useExplorer((state) => state.deleteTagDefinition);
  const replaceTagData = useExplorer((state) => state.replaceTagData);
  const clearAllTags = useExplorer((state) => state.clearAllTags);
  const notify = useExplorer((state) => state.notify);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#0a84ff");

  const counts = useMemo(() => {
    const next = Object.fromEntries(
      definitions.map((tag) => [tag.id, 0]),
    ) as Record<string, number>;
    for (const tags of Object.values(assignments)) {
      for (const tag of tags) {
        if (tag in next) next[tag] += 1;
      }
    }
    return next;
  }, [definitions, assignments]);

  const taggedCount = Object.keys(assignments).length;

  const add = () => {
    const clean = newName.trim();
    if (!clean) {
      notify("请输入标签名称");
      return;
    }
    addTagDefinition(clean, newColor);
    setNewName("");
    notify(`已添加标签：${clean}`);
  };

  const exportTags = () => {
    const payload: ExportFile = {
      version: 2,
      exportedAt: new Date().toISOString(),
      definitions,
      assignments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `oriel-tags-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    notify("已导出标签");
  };

  const importTags = async (file: File) => {
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") {
        throw new Error("文件里没有标签数据");
      }
      const value = parsed as {
        definitions?: unknown;
        assignments?: unknown;
      };
      const definitions = Array.isArray(value.definitions)
        ? (value.definitions as TagDefinition[])
        : undefined;
      const assignments =
        value.assignments && typeof value.assignments === "object"
          ? (value.assignments as TagAssignments)
          : (parsed as TagAssignments);
      replaceTagData(definitions, assignments);
      notify("已导入标签");
    } catch (error) {
      notify(
        `导入失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  return (
    <>
      <SettingsPageHeader
        title="标签"
        detail="命名标签保存在本机；在 Oriel 内重命名和移动时会跟随项目"
      />

      <SettingsSection title="标签库">
        <div className="divide-y divide-mac-line/70">
          {definitions.map((tag) => (
            <TagDefinitionRow
              key={tag.id}
              tag={tag}
              count={counts[tag.id] ?? 0}
              onUpdate={(patch) => updateTagDefinition(tag.id, patch)}
              onDelete={() => {
                if (
                  (counts[tag.id] ?? 0) > 0 &&
                  !window.confirm(
                    `「${tag.name}」正在被 ${counts[tag.id]} 个项目使用，删除后这些项目上的标签也会移除。继续吗？`,
                  )
                ) {
                  return;
                }
                deleteTagDefinition(tag.id);
                notify(`已删除标签：${tag.name}`);
              }}
            />
          ))}
          {definitions.length === 0 && (
            <p className="py-5 text-center text-[11.5px] text-mac-muted">
              还没有标签，在下面添加第一个。
            </p>
          )}
        </div>

        <div className="flex h-11 items-center gap-2.5 px-3">
          <input
            type="color"
            aria-label="新标签颜色"
            value={newColor}
            onChange={(event) => setNewColor(event.target.value)}
            className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
          />
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            placeholder="新标签名称，例如：客户资料"
            aria-label="新标签名称"
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-mac-line bg-mac-surface px-2 text-[12px] text-mac-text outline-none placeholder:text-mac-muted/65 focus:border-mac-blue"
          />
          <button
            type="button"
            className={SETTINGS_BUTTON}
            disabled={!newName.trim()}
            onClick={add}
          >
            <Plus className="size-3.5" />
            添加标签
          </button>
        </div>
      </SettingsSection>

      <SettingsSection title="使用情况">
        <SettingsRow
          title="已标记的项目"
          detail={`${taggedCount} 个项目使用了标签`}
        >
          <div className="grid max-w-[380px] grid-cols-2 gap-x-5 gap-y-1 text-[11.5px] text-mac-muted">
            {definitions.length === 0 ? (
              <span className="col-span-2">无</span>
            ) : (
              definitions.map((tag) => (
                <span key={tag.id} className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                  <span className="shrink-0 tabular-nums">
                    {counts[tag.id] ?? 0}
                  </span>
                </span>
              ))
            )}
          </div>
        </SettingsRow>

        <SettingsRow
          title="导出 / 导入"
          detail="导出为 JSON（包含标签定义和项目路径），换电脑时可以再导入"
        >
          <div className="flex items-center gap-2">
            <button type="button" className={SETTINGS_BUTTON} onClick={exportTags}>
              <Download className="size-3.5" />
              导出
            </button>
            <button
              type="button"
              className={SETTINGS_BUTTON}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="size-3.5" />
              导入
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void importTags(file);
              }}
            />
          </div>
        </SettingsRow>

        <SettingsRow
          title="清除全部标记"
          detail="只移除文件上的标签，不删除上面定义的标签"
        >
          <button
            type="button"
            className={SETTINGS_BUTTON}
            onClick={() => {
              if (
                window.confirm(
                  `确定清除 ${taggedCount} 个项目上的全部标签吗？这个操作不能撤销。`,
                )
              ) {
                clearAllTags();
                notify("已清除全部标记");
              }
            }}
          >
            <Trash2 className="size-3.5" />
            清除标记
          </button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="说明">
        <p className="px-1 text-[11.5px] leading-5 text-mac-muted">
          标签是 Oriel 自己的本地数据，资源管理器和其他应用看不到。导出的 JSON
          包含标签定义、绝对路径和颜色；换电脑或移动文件夹后重新导入时，只有路径仍然对应的项目会恢复标签。
        </p>
      </SettingsSection>
    </>
  );
}

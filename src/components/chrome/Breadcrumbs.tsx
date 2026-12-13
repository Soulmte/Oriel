import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SFChevronRight, SFFolderFill, SFMagnifyingglass } from "sf-symbols-lib/dualtone";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";
import { api, errorMessage } from "../../lib/api";
import { samePath, splitPath } from "../../lib/format";
import {
  buildArchivePath,
  isArchivePath,
  parseArchivePath,
} from "../../lib/archivePath";
import { SFArchiveboxFill } from "sf-symbols-lib/dualtone";
import { SFXmark } from "sf-symbols-lib/dualtone";
import { EDIT_PATH_EVENT } from "../../lib/pathEvents";
import { dateLabel, kindLabel, sizeLabel } from "../../lib/searchFilters";
import { shortcutLabel } from "../../lib/shortcuts";

export function Breadcrumbs({ inline = false }: { inline?: boolean }) {
  const path = useExplorer((state) => state.path);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const drives = useExplorer((state) => state.drives);
  const query = useExplorer((state) => state.query);
  const searchText = useExplorer((state) => state.searchText);
  const searchFilters = useExplorer((state) => state.searchFilters);
  const setSearchFilters = useExplorer((state) => state.setSearchFilters);
  const navigate = useExplorer((state) => state.navigate);
  const notify = useExplorer((state) => state.notify);
  const clearSearch = useExplorer((state) => state.clearSearch);
  const shortcutOverrides = useExplorer((state) => state.shortcutOverrides);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const segments = useMemo(
    () => splitPath(path, platform),
    [path, platform],
  );

  // Inside an archive the breadcrumbs chain the real path to the archive, then
  // the entries inside it — clicking the archive chip stays at its root.
  const archive = useMemo(() => {
    if (!isArchivePath(path)) return null;
    const location = parseArchivePath(path);
    return {
      ...location,
      trail: splitPath(location.archive, platform),
      innerParts: location.inner.split("\\").filter(Boolean),
    };
  }, [path, platform]);

  const beginEdit = useCallback(() => {
    // Going to a folder is a navigation intent; drop the search so the path
    // editor is actually visible instead of the search summary bar.
    clearSearch();
    setDraft(path);
    setInvalid(false);
    setEditing(true);
  }, [path, clearSearch]);

  useEffect(() => {
    const handler = () => beginEdit();
    window.addEventListener(EDIT_PATH_EVENT, handler);
    return () => window.removeEventListener(EDIT_PATH_EVENT, handler);
  }, [beginEdit]);

  useEffect(() => {
    if (!editing) return;
    const node = inputRef.current;
    if (!node) return;
    node.focus();
    node.select();
  }, [editing]);

  const commit = useCallback(async () => {
    const value = draft.trim();
    if (!value) {
      setEditing(false);
      return;
    }
    try {
      const resolved = await api.resolvePath(value);
      if (!resolved.exists) {
        setInvalid(true);
        notify("找不到该路径");
        return;
      }
      setEditing(false);
      if (!samePath(resolved.path, path, platform)) void navigate(resolved.path);
    } catch (error) {
      setInvalid(true);
      notify(errorMessage(error));
    }
  }, [draft, navigate, notify, path, platform]);

  if (editing) {
    return (
      <div
        className={clsx(
          "flex items-center gap-1.5",
          inline
            ? "h-7 min-w-0 flex-1 rounded-[7px] border border-black/[0.04] bg-black/[0.035] px-2 dark:border-white/[0.06] dark:bg-white/[0.05]"
            : "h-8 shrink-0 border-b border-mac-line bg-mac-surface px-3.5",
        )}
      >
        <SFFolderFill className="shrink-0 text-mac-blue" size={14} />
        <input
          ref={inputRef}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              void commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setEditing(false);
            }
          }}
          onBlur={() => setEditing(false)}
          className={clsx(
            "h-6 min-w-0 flex-1 rounded-[4px] bg-black/[0.05] px-2 text-[12px] text-mac-text outline-none dark:bg-white/[0.08]",
            invalid ? "ring-1 ring-[#ff453a]" : "ring-1 ring-mac-blue/70",
          )}
        />
        <span className={clsx("shrink-0 text-[11px] text-mac-muted", inline && "hidden")}>
          Enter 前往 · Esc 取消
        </span>
      </div>
    );
  }

  if (query.trim()) {
    const chips = [
      ...searchFilters.kinds.map((value) => ({
        key: `kind:${value}`,
        label: kindLabel(value) ?? value,
        remove: () =>
          setSearchFilters({
            ...searchFilters,
            kinds: searchFilters.kinds.filter((item) => item !== value),
          }),
      })),
      ...(searchFilters.date
        ? [
            {
              key: "date",
              label: dateLabel(searchFilters.date) ?? "修改时间",
              remove: () => setSearchFilters({ ...searchFilters, date: null }),
            },
          ]
        : []),
      ...(searchFilters.size
        ? [
            {
              key: "size",
              label: sizeLabel(searchFilters.size) ?? "大小",
              remove: () => setSearchFilters({ ...searchFilters, size: null }),
            },
          ]
        : []),
    ];

    return (
      <div
        className={clsx(
          "flex items-center gap-1.5 overflow-hidden text-[12px] text-mac-muted",
          inline
            ? "h-7 min-w-0 flex-1 rounded-[7px] border border-black/[0.04] bg-black/[0.035] px-2 dark:border-white/[0.06] dark:bg-white/[0.05]"
            : "h-8 shrink-0 border-b border-mac-line bg-mac-surface px-3",
        )}
      >
        <SFMagnifyingglass size={14} className="shrink-0" />
        <span className="min-w-0 truncate">正在 “{path}” 中搜索</span>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={chip.remove}
            title={`移除筛选：${chip.label}`}
            className="flex shrink-0 items-center gap-1 rounded-full bg-mac-blue/15 px-2 py-0.5 text-[11px] text-mac-blue transition-colors hover:bg-mac-blue/25"
          >
            {chip.label}
            <SFXmark size={7} />
          </button>
        ))}
        {searchText.trim() && (
          <span className="min-w-0 truncate font-medium text-mac-text">
            “{searchText.trim()}”
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={clsx(
        "group flex min-w-0 items-center gap-0.5 overflow-hidden text-[12px]",
        inline
          ? "h-7 flex-1 rounded-[7px] border border-black/[0.04] bg-black/[0.035] px-2 dark:border-white/[0.06] dark:bg-white/[0.05]"
          : "h-8 shrink-0 border-b border-mac-line bg-mac-surface px-3.5",
      )}
      onDoubleClick={(event) => {
        // Double-clicking the empty part of the bar opens the path editor, the
        // same way Finder does.
        if ((event.target as HTMLElement).closest("button")) return;
        beginEdit();
      }}
    >
      {archive ? (
        <SFArchiveboxFill className="mr-0.5 shrink-0 text-[#c99a3f]" size={14} />
      ) : (
        <SFFolderFill className="mr-0.5 shrink-0 text-mac-blue" size={14} />
      )}

      {archive
        ? archive.trail.map((segment, index) => {
            const isArchiveChip = index === archive.trail.length - 1;
            return (
              <div key={`a-${segment.path}`} className="flex min-w-0 items-center gap-0.5">
                {index > 0 && (
                  <SFChevronRight className="shrink-0 text-mac-muted/60" size={11} />
                )}
                <button
                  type="button"
                  onClick={() =>
                    void navigate(
                      isArchiveChip
                        ? buildArchivePath(archive.archive, "")
                        : segment.path,
                    )
                  }
                  className={
                    isArchiveChip
                      ? "max-w-[200px] truncate rounded px-1 py-0.5 text-[12px] font-medium text-mac-text"
                      : "max-w-[140px] truncate rounded px-1 py-0.5 text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/10"
                  }
                >
                  {segment.label}
                </button>
              </div>
            );
          })
        : null}

      {archive && (
        <div className="mx-0.5 h-3.5 w-px shrink-0 bg-mac-line" aria-hidden="true" />
      )}

      {archive && archive.innerParts.length === 0 && (
        <span className="truncate px-1 py-0.5 text-[11px] text-mac-muted">归档根目录</span>
      )}

      {archive &&
        archive.innerParts.map((part, index) => {
          const innerPath = archive.innerParts.slice(0, index + 1).join("\\");
          const isLast = index === archive.innerParts.length - 1;
          return (
            <div key={`i-${innerPath}`} className="flex min-w-0 items-center gap-0.5">
              <SFChevronRight className="shrink-0 text-mac-muted/60" size={11} />
              <button
                type="button"
                onClick={() => void navigate(buildArchivePath(archive.archive, innerPath))}
                className={
                  isLast
                    ? "max-w-[220px] truncate rounded px-1 py-0.5 font-medium text-mac-text"
                    : "max-w-[160px] truncate rounded px-1 py-0.5 text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/10"
                }
              >
                {part}
              </button>
            </div>
          );
        })}

      {!archive && segments.map((segment, index) => {
        const isLast = index === segments.length - 1;
        const drive = index === 0
          ? drives.find(
              (item) =>
                item.path.replace(/[\\/]+$/, "").toLowerCase() ===
                segment.path.replace(/[\\/]+$/, "").toLowerCase(),
            )
          : undefined;
        const label = drive?.label || segment.label;

        return (
          <div key={segment.path} className="flex min-w-0 items-center gap-0.5">
            {index > 0 && (
              <SFChevronRight className="shrink-0 text-mac-muted/60" size={11} />
            )}
            <button
              type="button"
              onClick={() => void navigate(segment.path)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                beginEdit();
              }}
              className={
                isLast
                  ? "max-w-[220px] truncate rounded px-1 py-0.5 font-medium text-mac-text"
                  : "max-w-[160px] truncate rounded px-1 py-0.5 text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/10"
              }
            >
              {label}
            </button>
          </div>
        );
      })}

      <button
        type="button"
        title={`编辑路径（${shortcutLabel("edit-path", shortcutOverrides)}）`}
        onClick={beginEdit}
        className={clsx(
          "ml-1 shrink-0 rounded px-1.5 py-0.5 text-[11px] text-mac-muted opacity-0 transition-opacity hover:bg-black/[0.05] hover:text-mac-text group-hover:opacity-100 dark:hover:bg-white/10",
          inline && "hidden",
        )}
      >
        {shortcutLabel("edit-path", shortcutOverrides)}
      </button>
    </div>
  );
}

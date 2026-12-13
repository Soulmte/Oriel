import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Dropdown,
  Label,
  SearchField,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
} from "@heroui/react";
import type { Key } from "@heroui/react";
import type { ReactNode } from "react";
import {
  SFArrowClockwise,
  SFArrowUpArrowDown,
  SFArrowUpRightSquare,
  SFCheckmarkSquare,
  SFCheckmarkSquareFill,
  SFChevronLeft,
  SFChevronRight,
  SFChevronUp,
  SFExternaldriveFill,
  SFEllipsis,
  SFEye,
  SFDocumentOnDocument,
  SFFolderBadgePlus,
  SFFolderFill,
  SFFolderFillBadgePlus,
  SFGearshapeFill,
  SFLink,
  SFLine3Horizontal,
  SFLine3HorizontalDecrease,
  SFListBullet,
  SFPhotoOnRectangle,
  SFPlusSquare,
  SFRectangleStack,
  SFRectangleStackFill,
  SFScissors,
  SFSliderHorizontal3,
  SFPencil,
  SFSidebarRight,
  SFSquareGrid2x2,
  SFTrash,
  SFAppleTerminal,
  SFXmark,
} from "sf-symbols-lib/dualtone";
import { Loader2, ShieldCheck, SquareTerminal, Bookmark } from "lucide-react";
import { FormatIcon } from "../../lib/fileIcons";
import { NEW_FILE_TYPES } from "../../lib/newFileTypes";
import { isArchivePath } from "../../lib/archivePath";
import { openWindowAt } from "../../lib/window";
import { shortcutLabel } from "../../lib/shortcuts";
import { suggestedSearchName } from "../../lib/savedSearches";
import type { SortKey, ViewMode } from "@oriel/shared";
import type { SearchScope, PaneLayout } from "../../store/explorer";
import { useExplorer } from "../../store/explorer";
import { LayoutSwitcher } from "./LayoutSwitcher";
import { MenuCheck } from "../shared/MenuCheck";
import { Breadcrumbs } from "./Breadcrumbs";
import { GROUP_LABELS } from "../../lib/grouping";
import type { GroupKey } from "../../lib/grouping";
import { DENSITY_LABELS, GRID_SIZE_LABELS } from "../../lib/appearance";
import { hasFilters } from "../../lib/searchQuery";
import { powershellShell, readPowershellVersion } from "../../lib/terminal";
import {
  dateFilters,
  dateLabel,
  KIND_FILTERS,
  SIZE_FILTERS,
  sizeLabel,
} from "../../lib/searchFilters";

const SORT_LABELS: Record<SortKey, string> = {
  name: "名称",
  date: "修改日期",
  size: "大小",
  kind: "种类",
};

const SORT_KEYS = Object.keys(SORT_LABELS) as SortKey[];

const SEARCH_SCOPE_LABELS: Record<SearchScope, string> = {
  folder: "当前文件夹",
  disk: "此磁盘",
  all: "所有磁盘",
};
const GROUP_KEYS = Object.keys(GROUP_LABELS) as GroupKey[];

/** Each search scope gets its own macOS-style glyph. */
function ScopeIcon({ scope, size = 14 }: { scope: SearchScope; size?: number }) {
  if (scope === "folder") return <SFFolderFill size={size} />;
  if (scope === "disk") return <SFExternaldriveFill size={size} />;
  return <SFRectangleStackFill size={size} />;
}

function IconButton({
  label,
  hint,
  disabled,
  active,
  onPress,
  children,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  /** Keeps the button lit while the option it toggles is on. */
  active?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip delay={500}>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={label}
        isDisabled={disabled}
        onPress={onPress}
        className={`${TOOL_ICON_CLASS} ${
          active ? "bg-black/[0.07] text-mac-text dark:bg-white/[0.12]" : ""
        }`}
      >
        {children}
      </Button>
      <Tooltip.Content>
        {label}
        {hint ? ` · ${hint}` : ""}
      </Tooltip.Content>
    </Tooltip>
  );
}

/** Short vertical rule that groups related toolbar controls. */
function ToolbarDivider() {
  return (
    <span
      aria-hidden="true"
      className="mx-1.5 h-[18px] w-px shrink-0 bg-black/[0.08] dark:bg-white/[0.12]"
    />
  );
}

/** macOS toolbar button: 28px hit area, 6px radius, quiet hover. */
const TOOL_ICON_CLASS =
  "size-7 min-w-7 shrink-0 rounded-[6px] border-0 bg-transparent p-0 text-mac-text/75 " +
  "data-[hovered=true]:bg-black/[0.06] data-[hovered=true]:text-mac-text " +
  "data-[pressed=true]:bg-black/[0.1] " +
  "data-[disabled=true]:opacity-35 dark:data-[hovered=true]:bg-white/10 dark:data-[pressed=true]:bg-white/15";

const SEGMENT_CLASS =
  "size-6 min-w-6 rounded-[5px] border-0 bg-transparent px-0 text-mac-text/70 " +
  "data-[hovered=true]:text-mac-text data-[selected=true]:bg-mac-surface data-[selected=true]:text-mac-text " +
  "data-[selected=true]:shadow-[0_1px_2px_rgba(0,0,0,0.16)] " +
  "dark:data-[selected=true]:bg-white/[0.18] dark:data-[selected=true]:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

/** Popup button: icon + optional label + chevron, no chrome until hover. */
const TOOL_BUTTON_CLASS =
  "h-7 gap-1.5 rounded-[6px] border-0 bg-transparent px-2 text-[12.5px] text-mac-text/80 " +
  "data-[hovered=true]:bg-black/[0.06] data-[hovered=true]:text-mac-text " +
  "data-[pressed=true]:bg-black/[0.1] dark:data-[hovered=true]:bg-white/10";

export function Toolbar() {
  const history = useExplorer((state) => state.history);
  const historyIndex = useExplorer((state) => state.historyIndex);
  const shortcutOverrides = useExplorer((state) => state.shortcutOverrides);
  const view = useExplorer((state) => state.view);
  const setView = useExplorer((state) => state.setView);
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);
  const setFoldersFirst = useExplorer((state) => state.setFoldersFirst);
  const setSort = useExplorer((state) => state.setSort);
  const groupKey = useExplorer((state) => state.groupKey);
  const setGroup = useExplorer((state) => state.setGroup);
  const query = useExplorer((state) => state.query);
  const setQuery = useExplorer((state) => state.setQuery);
  const searchText = useExplorer((state) => state.searchText);
  const searchFilters = useExplorer((state) => state.searchFilters);
  const setSearchFilters = useExplorer((state) => state.setSearchFilters);
  const clearSearchFilters = useExplorer((state) => state.clearSearchFilters);
  const clearSearch = useExplorer((state) => state.clearSearch);
  const searchScope = useExplorer((state) => state.searchScope);
  const setSearchScope = useExplorer((state) => state.setSearchScope);
  const searching = useExplorer((state) => state.searching);
  const openDialog = useExplorer((state) => state.openDialog);
  const goBack = useExplorer((state) => state.goBack);
  const goForward = useExplorer((state) => state.goForward);
  const goUp = useExplorer((state) => state.goUp);
  const reload = useExplorer((state) => state.reload);
  const path = useExplorer((state) => state.path);
  const reveal = useExplorer((state) => state.reveal);
  const showHidden = useExplorer((state) => state.showHidden);
  const setShowHidden = useExplorer((state) => state.setShowHidden);
  const previewOpen = useExplorer((state) => state.previewOpen);
  const togglePreview = useExplorer((state) => state.togglePreview);
  const selected = useExplorer((state) => state.selected);
  const copySelection = useExplorer((state) => state.copySelection);
  const removePaths = useExplorer((state) => state.removePaths);
  const openSettings = useExplorer((state) => state.openSettings);
  const openDuplicates = useExplorer((state) => state.openDuplicates);
  const openImageBed = useExplorer((state) => state.openImageBed);
  const openTerminal = useExplorer((state) => state.openTerminal);
  const notify = useExplorer((state) => state.notify);
  const appearance = useExplorer((state) => state.appearance);
  const setAppearance = useExplorer((state) => state.setAppearance);
  const layout = useExplorer((state) => state.layout);
  const setLayout = useExplorer((state) => state.setLayout);
  const exitPanes = useExplorer((state) => state.exitPanes);
  const paneActivePath = useExplorer((state) => state.paneActivePath);
  const itemCheckboxes = useExplorer((state) => state.itemCheckboxes);
  const setItemCheckboxes = useExplorer((state) => state.setItemCheckboxes);

  const applyFilter = (key: "date" | "size", value: string | null) => {
    setSearchFilters(
      key === "date"
        ? { ...searchFilters, date: value }
        : { ...searchFilters, size: value },
    );
  };

  const kindValues = searchFilters.kinds;
  const dateValue = searchFilters.date;
  const sizeValue = searchFilters.size;
  const currentDateLabel = dateValue ? dateLabel(dateValue) : undefined;
  const currentSizeLabel = sizeValue ? sizeLabel(sizeValue) : undefined;
  const kindCount = kindValues.length;

  const toggleKind = (value: string) => {
    const next = kindValues.includes(value)
      ? kindValues.filter((item) => item !== value)
      : [...kindValues, value];
    setSearchFilters({ ...searchFilters, kinds: next });
  };

  const handleFilterAction = (key: Key) => {
    if (String(key) === "clear") clearSearchFilters();
  };

  /** Collapse text labels when the window (or the UI scale) gets narrow. */
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const node = bar.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const showLabels = width === 0 || width >= 860;

  const handleViewChange = (keys: Set<Key>) => {
    const next = Array.from(keys)[0];
    if (
      next === "grid" ||
      next === "list" ||
      next === "column" ||
      next === "gallery"
    ) {
      setView(next as ViewMode);
    }
  };

  const pwshVersion = readPowershellVersion();

  const handleSortAction = (key: Key) => {
    const value = String(key);
    if (value === "folders-first") {
      setFoldersFirst(!foldersFirst);
      return;
    }
    if (value === "dir-asc" || value === "dir-desc") {
      const wanted = value === "dir-asc" ? "asc" : "desc";
      if (sortDir !== wanted) setSort(sortKey);
      return;
    }
    setSort(value as SortKey);
  };

  const handleMore = useCallback(
    (key: Key) => {
      switch (String(key)) {
        case "hidden":
          setShowHidden(!showHidden);
          break;
        case "reveal":
          void reveal(path);
          break;
        case "terminal-powershell":
          void openTerminal(powershellShell());
          break;
        case "terminal-cmd":
          void openTerminal("cmd");
          break;
        case "terminal-cmd-admin":
          void openTerminal("cmd-admin");
          break;
        case "copy-path":
          void navigator.clipboard
            .writeText(path)
            .then(() => notify("已复制路径"))
            .catch(() => notify("复制失败"));
          break;
        case "refresh":
          reload();
          break;
        case "batch-rename":
          if (selected.length > 1) {
            openDialog({ kind: "batch-rename", paths: [...selected] });
          }
          break;
        case "new-window":
          if (path) void openWindowAt(path);
          break;
        case "duplicates":
          openDuplicates();
          break;
        case "imagebed":
          openImageBed();
          break;
        case "settings":
          openSettings();
          break;
      }
    },
    [
      openSettings,
      openDuplicates,
      openImageBed,
      openTerminal,
      notify,
      path,
      reload,
      reveal,
      setShowHidden,
      showHidden,
      openDialog,
      selected,
    ],
  );

  const applyLayout = useCallback(
    (next: PaneLayout) => {
      if (next === "1") {
        exitPanes(paneActivePath || path);
        return;
      }
      setLayout(next);
    },
    [exitPanes, paneActivePath, path, setLayout],
  );

  const handleViewOption = (key: Key) => {
    const value = String(key);
    if (value.startsWith("size-")) {
      setAppearance("gridSize", value.slice(5) as "sm" | "md" | "lg");
    } else if (value.startsWith("density-")) {
      setAppearance("density", value.slice(8) as "compact" | "comfortable" | "spacious");
    } else if (value === "extensions") {
      setAppearance("showExtensions", !appearance.showExtensions);
    } else if (value === "preview") {
      togglePreview();
    }
  };

  return (
    <div
      ref={bar}
      data-toolbar
      className="flex shrink-0 flex-col overflow-hidden border-b border-mac-line bg-mac-chrome/60 backdrop-blur-xl"
    >
      {/* Row 1: history, breadcrumbs and search — the Finder title area. */}
      <div className="flex h-10 min-w-0 items-center gap-2 px-2.5">
        <div className="flex shrink-0 items-center gap-2">
          <IconButton label="后退" hint={shortcutLabel("back", shortcutOverrides)} disabled={historyIndex <= 0} onPress={goBack}>
            <SFChevronLeft size={16} />
          </IconButton>
          <IconButton
            label="前进"
            hint={shortcutLabel("forward", shortcutOverrides)}
            disabled={historyIndex >= history.length - 1}
            onPress={goForward}
          >
            <SFChevronRight size={16} />
          </IconButton>
          <IconButton label="上一级" hint={shortcutLabel("up", shortcutOverrides)} disabled={!path} onPress={goUp}>
            <SFChevronUp size={16} />
          </IconButton>
          <IconButton label="刷新" hint={shortcutLabel("reload", shortcutOverrides)} disabled={!path} onPress={reload}>
            <SFArrowClockwise size={16} />
          </IconButton>
        </div>

        <Breadcrumbs inline />

        <div className="flex shrink-0 items-center gap-1.5">
          <Dropdown>
            <Button
              size="sm"
              variant="ghost"
              className={TOOL_BUTTON_CLASS}
              aria-label={`搜索范围：${SEARCH_SCOPE_LABELS[searchScope]}`}
            >
              <ScopeIcon scope={searchScope} />
              {showLabels && (
                <span className="whitespace-nowrap">
                  {SEARCH_SCOPE_LABELS[searchScope]}
                </span>
              )}
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[156px]">
              <Dropdown.Menu onAction={(key) => setSearchScope(String(key) as SearchScope)}>
                {(Object.keys(SEARCH_SCOPE_LABELS) as SearchScope[]).map((scope) => (
                  <Dropdown.Item key={scope} id={scope} textValue={SEARCH_SCOPE_LABELS[scope]}>
                    <MenuCheck checked={searchScope === scope} />
                    <span className="shrink-0 text-muted">
                      <ScopeIcon scope={scope} />
                    </span>
                    <Label>{SEARCH_SCOPE_LABELS[scope]}</Label>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          <Dropdown>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className={`${TOOL_ICON_CLASS} relative`}
              aria-label="筛选条件"
            >
              <SFLine3HorizontalDecrease size={16} />
              {hasFilters(query) && (
                <span className="absolute right-1 top-1 size-1.5 rounded-full bg-mac-blue" />
              )}
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[176px]">
              <Dropdown.Menu onAction={handleFilterAction}>
                <Dropdown.SubmenuTrigger>
                  <Dropdown.Item id="kind" textValue="类型">
                    <Label>类型{kindCount > 0 ? ` · ${kindCount} 项` : ""}</Label>
                    <Dropdown.SubmenuIndicator />
                  </Dropdown.Item>
                  <Dropdown.Popover placement="right top" className="min-w-[148px]">
                    <Dropdown.Menu
                      shouldCloseOnSelect={false}
                      onAction={(key) => toggleKind(String(key))}
                    >
                      {KIND_FILTERS.map((item) => (
                        <Dropdown.Item
                          key={item.value}
                          id={item.value}
                          textValue={item.label}
                        >
                          <MenuCheck checked={kindValues.includes(item.value)} />
                          <Label>{item.label}</Label>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown.SubmenuTrigger>

                <Dropdown.SubmenuTrigger>
                  <Dropdown.Item id="date" textValue="修改时间">
                    <Label>修改时间{currentDateLabel ? ` · ${currentDateLabel}` : ""}</Label>
                    <Dropdown.SubmenuIndicator />
                  </Dropdown.Item>
                  <Dropdown.Popover placement="right top" className="min-w-[148px]">
                    <Dropdown.Menu
                      shouldCloseOnSelect={false}
                      onAction={(key) => {
                        const value = String(key);
                        applyFilter("date", value === dateValue ? null : value);
                      }}
                    >
                      {dateFilters().map((item) => (
                        <Dropdown.Item
                          key={item.value}
                          id={item.value}
                          textValue={item.label}
                        >
                          <MenuCheck checked={dateValue === item.value} />
                          <Label>{item.label}</Label>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown.SubmenuTrigger>

                <Dropdown.SubmenuTrigger>
                  <Dropdown.Item id="size" textValue="大小">
                    <Label>大小{currentSizeLabel ? ` · ${currentSizeLabel}` : ""}</Label>
                    <Dropdown.SubmenuIndicator />
                  </Dropdown.Item>
                  <Dropdown.Popover placement="right top" className="min-w-[148px]">
                    <Dropdown.Menu
                      shouldCloseOnSelect={false}
                      onAction={(key) => {
                        const value = String(key);
                        applyFilter("size", value === sizeValue ? null : value);
                      }}
                    >
                      {SIZE_FILTERS.map((item) => (
                        <Dropdown.Item
                          key={item.value}
                          id={item.value}
                          textValue={item.label}
                        >
                          <MenuCheck checked={sizeValue === item.value} />
                          <Label>{item.label}</Label>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown.SubmenuTrigger>

                {hasFilters(query) && (
                  <>
                    <Separator />
                    <Dropdown.Item id="clear" textValue="清除筛选条件">
                      <Label>清除筛选条件</Label>
                    </Dropdown.Item>
                  </>
                )}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          <SearchField
            aria-label="搜索"
            value={searchText}
            onChange={setQuery}
            onSubmit={() => undefined}
            variant="secondary"
            className="w-[190px] min-w-[120px] shrink"
          >
            <SearchField.Group className="h-7 w-full rounded-[7px]">
              <SearchField.SearchIcon className="size-3.5" />
              <SearchField.Input
                data-search-input
                placeholder="搜索文件或 kind:image"
                className="w-full text-[12.5px] placeholder:text-mac-muted"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    clearSearch();
                    (event.target as HTMLInputElement).blur();
                  }
                }}
              />
              {(searchText.trim() || hasFilters(query)) && (
                <button
                  type="button"
                  aria-label="保存搜索"
                  title="保存为智能文件夹"
                  onClick={() =>
                    openDialog({
                      kind: "save-search",
                      suggested: suggestedSearchName(searchText, searchFilters),
                    })
                  }
                  className="grid size-4 shrink-0 place-items-center rounded-full text-mac-muted transition-colors hover:bg-black/[0.08] hover:text-mac-text dark:hover:bg-white/15"
                >
                  <Bookmark className="size-3" />
                </button>
              )}
              {(searchText || hasFilters(query)) && (
                <button
                  type="button"
                  aria-label="清除搜索"
                  title="清除搜索"
                  onClick={clearSearch}
                  className="grid size-4 shrink-0 place-items-center rounded-full text-mac-muted transition-colors hover:bg-black/[0.08] hover:text-mac-text dark:hover:bg-white/15"
                >
                  <SFXmark size={8} />
                </button>
              )}
            </SearchField.Group>
          </SearchField>

          {searching && (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-mac-muted" />
          )}
        </div>
      </div>

      {/* Row 2: primary actions on the left, view controls on the right. */}
      <div className="flex h-10 min-w-0 items-center gap-1.5 px-2.5">
        <Dropdown>
          <Button
            size="sm"
            variant="ghost"
            className={TOOL_BUTTON_CLASS}
            aria-label="新建"
          >
            <SFPlusSquare size={15} />
            {showLabels && <span className="whitespace-nowrap">新建</span>}
          </Button>
          <Dropdown.Popover placement="bottom start" className="w-[240px]">
            <Dropdown.Menu
              onAction={(key) => {
                const value = String(key);
                if (value === "folder") {
                  openDialog({ kind: "new-folder" });
                  return;
                }
                const type = NEW_FILE_TYPES.find((item) => item.extension === value);
                if (!type) return;
                openDialog({
                  kind: "new-file",
                  extension: type.extension,
                  label: type.label,
                  content: type.content,
                  suggested: type.suggested,
                  template: type.template,
                });
              }}
            >
              <Dropdown.Item id="folder" textValue="新建文件夹">
                <span className="grid size-5 shrink-0 place-items-center">
                  <SFFolderFillBadgePlus size={20} className="text-[var(--folder-tint)]" />
                </span>
                <Label>新建文件夹</Label>
                <span className="ml-auto text-[11px] text-muted">{shortcutLabel("new-folder", shortcutOverrides)}</span>
              </Dropdown.Item>
              <Separator />
              {NEW_FILE_TYPES.map((type) => (
                <Dropdown.Item
                  key={type.extension}
                  id={type.extension}
                  textValue={`${type.label} .${type.extension}`}
                >
                  <span className="grid size-5 shrink-0 place-items-center">
                    <FormatIcon ext={type.extension} size={20} />
                  </span>
                  <Label>{type.label}</Label>
                  <span className="ml-auto text-[11px] text-muted">
                    .{type.extension}
                  </span>
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>

        <ToolbarDivider />

        <div className="flex shrink-0 items-center gap-2">
          <IconButton
            label="剪切"
            hint={shortcutLabel("cut", shortcutOverrides)}
            disabled={selected.length === 0 || isArchivePath(path)}
            onPress={() => copySelection("cut")}
          >
            <SFScissors size={15} />
          </IconButton>
          <IconButton
            label="复制"
            hint={shortcutLabel("copy", shortcutOverrides)}
            disabled={selected.length === 0 || isArchivePath(path)}
            onPress={() => copySelection("copy")}
          >
            <SFDocumentOnDocument size={15} />
          </IconButton>
          <IconButton
            label="移到废纸篓"
            hint={shortcutLabel("delete", shortcutOverrides)}
            disabled={selected.length === 0 || isArchivePath(path)}
            onPress={() => void removePaths([...selected])}
          >
            <SFTrash size={15} />
          </IconButton>
        </div>

        {selected.length > 1 && (
          <>
            <ToolbarDivider />
            <Tooltip delay={500}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={`批量重命名 ${selected.length} 项`}
              className={TOOL_ICON_CLASS}
              isDisabled={selected.some((item) => isArchivePath(item))}
              onPress={() =>
                openDialog({ kind: "batch-rename", paths: [...selected] })
              }
            >
              <SFPencil size={16} />
            </Button>
            <Tooltip.Content>
              批量重命名 {selected.length} 项 · F2
            </Tooltip.Content>
          </Tooltip>
          </>
        )}

        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <ToggleButtonGroup
            aria-label="视图"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[view]}
            onSelectionChange={handleViewChange}
            size="sm"
            className="shrink-0 gap-0 rounded-[7px] border-0 bg-black/[0.06] p-0.5 dark:bg-white/10"
          >
            <ToggleButton id="grid" isIconOnly aria-label="图标视图" className={SEGMENT_CLASS}>
              <SFSquareGrid2x2 size={15} />
            </ToggleButton>
            <ToggleButton id="list" isIconOnly aria-label="列表视图" className={SEGMENT_CLASS}>
              <ToggleButtonGroup.Separator className="bg-black/10 dark:bg-white/10" />
              <SFListBullet size={15} />
            </ToggleButton>
            <ToggleButton id="column" isIconOnly aria-label="分栏视图" className={SEGMENT_CLASS}>
              <ToggleButtonGroup.Separator className="bg-black/10 dark:bg-white/10" />
              <SFRectangleStack size={15} />
            </ToggleButton>
            <ToggleButton id="gallery" isIconOnly aria-label="画廊视图" className={SEGMENT_CLASS}>
              <ToggleButtonGroup.Separator className="bg-black/10 dark:bg-white/10" />
              <SFPhotoOnRectangle size={15} />
            </ToggleButton>
          </ToggleButtonGroup>

          <Dropdown>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className={TOOL_ICON_CLASS}
              aria-label="视图选项"
            >
              <SFSliderHorizontal3 size={16} />
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[200px]">
              <Dropdown.Menu onAction={handleViewOption}>
                {(["sm", "md", "lg"] as const).map((size) => (
                  <Dropdown.Item key={`size-${size}`} id={`size-${size}`} textValue={`图标 ${GRID_SIZE_LABELS[size]}`}>
                    <MenuCheck checked={appearance.gridSize === size} />
                    <Label>图标大小：{GRID_SIZE_LABELS[size]}</Label>
                  </Dropdown.Item>
                ))}
                <Separator />
                {(["compact", "comfortable", "spacious"] as const).map((density) => (
                  <Dropdown.Item
                    key={`density-${density}`}
                    id={`density-${density}`}
                    textValue={`行高 ${DENSITY_LABELS[density]}`}
                  >
                    <MenuCheck checked={appearance.density === density} />
                    <Label>列表密度：{DENSITY_LABELS[density]}</Label>
                  </Dropdown.Item>
                ))}
                <Dropdown.Item
                  id="size-hint"
                  textValue="Ctrl + 滚轮微调大小"
                  isDisabled
                >
                  <Label className="text-[11px] text-muted">
                    Ctrl + 滚轮微调大小
                  </Label>
                </Dropdown.Item>
                <Separator />
                <Dropdown.Item id="extensions" textValue="显示文件扩展名">
                  <MenuCheck checked={appearance.showExtensions} />
                  <Label>显示文件扩展名</Label>
                </Dropdown.Item>
                <Dropdown.Item id="preview" textValue="显示信息面板">
                  <MenuCheck checked={previewOpen} />
                  <Label>显示信息面板</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          <LayoutSwitcher layout={layout} onPick={applyLayout} />

          <ToolbarDivider />

          <Dropdown>
            <Button
              size="sm"
              variant="ghost"
              className={TOOL_BUTTON_CLASS}
              aria-label={`排序：${SORT_LABELS[sortKey]}${sortDir === "asc" ? "升序" : "降序"}`}
            >
              <SFArrowUpArrowDown size={14} />
              <span className="whitespace-nowrap">
                {showLabels ? SORT_LABELS[sortKey] : "排序"}
              </span>
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[168px]">
              <Dropdown.Menu onAction={handleSortAction}>
                {SORT_KEYS.map((key) => (
                  <Dropdown.Item key={key} id={key} textValue={SORT_LABELS[key]}>
                    <MenuCheck checked={sortKey === key} />
                    <Label>{SORT_LABELS[key]}</Label>
                  </Dropdown.Item>
                ))}
                <Separator />
                <Dropdown.Item
                  id="folders-first"
                  textValue="文件夹置顶"
                >
                  <MenuCheck checked={foldersFirst} />
                  <Label>文件夹置顶</Label>
                </Dropdown.Item>
                <Separator />
                <Dropdown.Item id="dir-asc" textValue="升序">
                  <MenuCheck checked={sortDir === "asc"} />
                  <Label>升序</Label>
                </Dropdown.Item>
                <Dropdown.Item id="dir-desc" textValue="降序">
                  <MenuCheck checked={sortDir === "desc"} />
                  <Label>降序</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          <Dropdown>
            <Button
              size="sm"
              variant="ghost"
              className={TOOL_BUTTON_CLASS}
              aria-label={`分组：${GROUP_LABELS[groupKey]}`}
            >
              <SFLine3Horizontal size={15} />
              {showLabels && <span className="whitespace-nowrap">分组</span>}
              {groupKey !== "none" && (
                <span className="size-1.5 rounded-full bg-mac-blue" aria-hidden="true" />
              )}
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[148px]">
              <Dropdown.Menu onAction={(key) => setGroup(String(key) as GroupKey)}>
                {GROUP_KEYS.map((key) => (
                  <Dropdown.Item key={key} id={key} textValue={GROUP_LABELS[key]}>
                    <MenuCheck checked={groupKey === key} />
                    <Label>{GROUP_LABELS[key]}</Label>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          <ToolbarDivider />

          <IconButton
            label={itemCheckboxes ? "隐藏项目复选框" : "显示项目复选框"}
            active={itemCheckboxes}
            onPress={() => setItemCheckboxes(!itemCheckboxes)}
          >
            {itemCheckboxes ? (
              <SFCheckmarkSquareFill size={16} />
            ) : (
              <SFCheckmarkSquare size={16} />
            )}
          </IconButton>

          <Tooltip delay={500}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={previewOpen ? "隐藏信息面板" : "显示信息面板"}
              className={`${TOOL_ICON_CLASS} ${
                previewOpen ? "bg-black/[0.07] text-mac-text dark:bg-white/[0.12]" : ""
              }`}
              onPress={togglePreview}
            >
              <SFSidebarRight size={16} />
            </Button>
            <Tooltip.Content>
              {previewOpen ? "隐藏信息面板" : "显示信息面板"}
            </Tooltip.Content>
          </Tooltip>

          <Dropdown>
            <Button isIconOnly size="sm" variant="ghost" aria-label="更多" className={TOOL_ICON_CLASS}>
              <SFEllipsis size={18} />
            </Button>
            <Dropdown.Popover placement="bottom end" className="min-w-[216px]">
              <Dropdown.Menu onAction={handleMore}>
                <Dropdown.Item id="hidden" textValue="显示隐藏文件">
                  <MenuCheck checked={showHidden} />
                  <SFEye size={14} className="shrink-0 text-muted" />
                  <Label>显示隐藏文件</Label>
                  <span className="ml-auto text-[11px] text-muted">{shortcutLabel("hidden", shortcutOverrides)}</span>
                </Dropdown.Item>
                <Dropdown.Item
                  id="batch-rename"
                  textValue="批量重命名"
                  isDisabled={
                    selected.length < 2 ||
                    selected.some((item) => isArchivePath(item))
                  }
                >
                  <MenuCheck checked={false} />
                  <SFPencil size={14} className="shrink-0 text-muted" />
                  <Label>
                    批量重命名
                    {selected.length > 1 ? `（${selected.length} 项）` : "…"}
                  </Label>
                  <span className="ml-auto text-[11px] text-muted">F2</span>
                </Dropdown.Item>
                <Separator />
                <Dropdown.Item id="reveal" textValue="在资源管理器中打开" isDisabled={!path}>
                  <MenuCheck checked={false} />
                  <SFArrowUpRightSquare size={14} className="shrink-0 text-muted" />
                  <Label>在资源管理器中打开</Label>
                </Dropdown.Item>
                <Dropdown.SubmenuTrigger>
                  <Dropdown.Item id="terminal" textValue="在此处打开终端" isDisabled={!path}>
                    <MenuCheck checked={false} />
                    <SFAppleTerminal size={14} className="shrink-0 text-muted" />
                    <Label>在此处打开终端</Label>
                    <Dropdown.SubmenuIndicator />
                  </Dropdown.Item>
                  <Dropdown.Popover placement="right top" className="min-w-[196px]">
                    <Dropdown.Menu onAction={handleMore}>
                      <Dropdown.Item id="terminal-powershell" textValue="PowerShell">
                        <SFAppleTerminal size={14} className="shrink-0 text-muted" />
                        <Label>PowerShell {pwshVersion}</Label>
                      </Dropdown.Item>
                      <Dropdown.Item id="terminal-cmd" textValue="命令提示符">
                        <SquareTerminal size={14} className="shrink-0 text-muted" />
                        <Label>命令提示符</Label>
                      </Dropdown.Item>
                      <Dropdown.Item
                        id="terminal-cmd-admin"
                        textValue="命令提示符（管理员）"
                      >
                        <ShieldCheck size={14} className="shrink-0 text-muted" />
                        <Label>命令提示符（管理员）</Label>
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown.SubmenuTrigger>
                <Dropdown.Item id="copy-path" textValue="复制当前路径" isDisabled={!path}>
                  <MenuCheck checked={false} />
                  <SFLink size={14} className="shrink-0 text-muted" />
                  <Label>复制当前路径</Label>
                </Dropdown.Item>
                <Separator />
                <Dropdown.Item id="new-window" textValue="在新窗口中打开" isDisabled={!path}>
                  <MenuCheck checked={false} />
                  <SFRectangleStackFill size={14} className="shrink-0 text-muted" />
                  <Label>在新窗口中打开</Label>
                  <span className="ml-auto text-[11px] text-muted">{shortcutLabel("new-window", shortcutOverrides)}</span>
                </Dropdown.Item>
                <Dropdown.Item id="duplicates" textValue="查找重复文件">
                  <MenuCheck checked={false} />
                  <SFDocumentOnDocument size={14} className="shrink-0 text-muted" />
                  <Label>查找重复文件…</Label>
                </Dropdown.Item>
                <Dropdown.Item id="imagebed" textValue="图床">
                  <MenuCheck checked={false} />
                  <SFPhotoOnRectangle size={14} className="shrink-0 text-muted" />
                  <Label>图床…</Label>
                </Dropdown.Item>
                <Dropdown.Item id="refresh" textValue="刷新">
                  <MenuCheck checked={false} />
                  <SFArrowClockwise size={14} className="shrink-0 text-muted" />
                  <Label>刷新</Label>
                  <span className="ml-auto text-[11px] text-muted">{shortcutLabel("reload", shortcutOverrides)}</span>
                </Dropdown.Item>
                <Dropdown.Item id="settings" textValue="设置">
                  <MenuCheck checked={false} />
                  <SFGearshapeFill size={14} className="shrink-0 text-muted" />
                  <Label>设置</Label>
                  <span className="ml-auto text-[11px] text-muted">{shortcutLabel("settings", shortcutOverrides)}</span>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </div>
      </div>
    </div>
  );
}

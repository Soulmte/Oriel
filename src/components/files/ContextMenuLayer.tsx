import { useEffect, useMemo, useState } from "react";
import { AppWindow, ClipboardPaste, Copy, Eye, FolderOpen, FolderPlus, Info, Link2, Lock, LockKeyhole, LockOpen, MonitorUp, MoreHorizontal, PackageOpen, Pencil, RefreshCw, Scissors, LassoSelect, Send, Settings2, Share2, ShieldCheck, SquareTerminal, Star, Tag, Terminal, Trash2, Undo2, UploadCloud } from "lucide-react";
import { SFFolderFillBadgePlus, SFPlus } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import {
  isNativeShellAvailable,
  showShellContextMenu,
  showSystemProperties,
} from "../../lib/shell";
import { isArchivePath, isBrowsableArchive } from "../../lib/archivePath";
import {
  DUPLICATED_VERBS,
  SHELL_VERB_LIMIT,
  normalizeVerbLabel,
} from "../../lib/contextMenuPrefs";
import type { ShellVerb } from "../../lib/shell";
import { basename, samePath } from "../../lib/format";
import { openWindowAt } from "../../lib/window";
import { tagsForPath } from "../../lib/tags";
import { isImagePath } from "../../lib/imageBed";
import { api } from "../../lib/api";
import type { OpenWithAppDto } from "../../lib/api";
import { powershellShell, readPowershellVersion } from "../../lib/terminal";
import { FormatIcon } from "../../lib/fileIcons";
import { NEW_FILE_TYPES } from "../../lib/newFileTypes";
import { shortcutLabel } from "../../lib/shortcuts";
import { PopupMenu, type MenuItem, type QuickAction } from "../shared/PopupMenu";

export function ContextMenuLayer() {
  const menu = useExplorer((state) => state.contextMenu);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const shortcutOverrides = useExplorer((state) => state.shortcutOverrides);
  const selected = useExplorer((state) => state.selected);
  const path = useExplorer((state) => state.path);
  const clipboard = useExplorer((state) => state.clipboard);
  const undoStack = useExplorer((state) => state.undoStack);

  const openEntry = useExplorer((state) => state.openEntry);
  const openDialog = useExplorer((state) => state.openDialog);
  const beginRename = useExplorer((state) => state.beginRename);
  const copySelection = useExplorer((state) => state.copySelection);
  const startTransfer = useExplorer((state) => state.startTransfer);
  const paste = useExplorer((state) => state.paste);
  const removePaths = useExplorer((state) => state.removePaths);
  const reload = useExplorer((state) => state.reload);
  const reveal = useExplorer((state) => state.reveal);
  const toggleHidden = useExplorer((state) => state.toggleHidden);
  const notify = useExplorer((state) => state.notify);
  const undo = useExplorer((state) => state.undo);
  const extractArchiveAction = useExplorer((state) => state.extractArchive);
  const compressSelection = useExplorer((state) => state.compressSelection);
  const publishToImageBed = useExplorer((state) => state.publishToImageBed);
  const selectAll = useExplorer((state) => state.selectAll);
  const openTerminal = useExplorer((state) => state.openTerminal);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const setQuickLookOpen = useExplorer((state) => state.setQuickLookOpen);
  const contextMenuPrefs = useExplorer((state) => state.contextMenuPrefs);
  const shellVerbs = useExplorer((state) => state.shellVerbs);
  const runShellVerb = useExplorer((state) => state.runShellVerb);
  const favoriteFolders = useExplorer((state) => state.favoriteFolders);
  const addFavorite = useExplorer((state) => state.addFavorite);
  const removeFavorite = useExplorer((state) => state.removeFavorite);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const tagDefinitions = useExplorer((state) => state.tagDefinitions);
  const tagAssignments = useExplorer((state) => state.tagAssignments);
  const tagResults = useExplorer((state) => state.tagResults);
  const setEntryTags = useExplorer((state) => state.setEntryTags);
  const deleteArchiveEntries = useExplorer(
    (state) => state.deleteArchiveEntries,
  );
  const openSettings = useExplorer((state) => state.openSettings);
  const openDuplicates = useExplorer((state) => state.openDuplicates);
  const createShortcut = useExplorer((state) => state.createShortcut);
  const setReadonly = useExplorer((state) => state.setReadonly);
  const openWith = useExplorer((state) => state.openWith);
  const shareEntry = useExplorer((state) => state.share);
  const sendTo = useExplorer((state) => state.sendTo);

  const [sendToItems, setSendToItems] = useState<
    Array<{ name: string; path: string }>
  >([]);
  const [openWithApps, setOpenWithApps] = useState<OpenWithAppDto[]>([]);
  const [openWithLoading, setOpenWithLoading] = useState(false);
  const [openWithIcons, setOpenWithIcons] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    if (!menu) return;
    let cancelled = false;
    void api
      .sendToItems()
      .then((items) => {
        if (!cancelled) setSendToItems(items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [menu]);

  // The “打开方式” submenu mirrors Explorer's per-extension app list. Load it
  // while the menu is open so the first expand is already populated.
  const openWithTarget =
    menu?.entry && menu.entry.kind === "file" && !isArchivePath(menu.entry.path)
      ? menu.entry.path
      : null;

  useEffect(() => {
    if (!openWithTarget) {
      setOpenWithApps([]);
      setOpenWithLoading(false);
      return;
    }
    let cancelled = false;
    setOpenWithApps([]);
    setOpenWithLoading(true);
    void api
      .openWithApps(openWithTarget)
      .then((apps) => {
        if (!cancelled) {
          setOpenWithApps(apps);
          setOpenWithLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOpenWithApps([]);
          setOpenWithLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [openWithTarget]);

  useEffect(() => {
    const paths = [
      ...new Set(
        openWithApps
          .map((app) => app.icon)
          .filter((path): path is string => Boolean(path)),
      ),
    ];
    if (paths.length === 0) {
      setOpenWithIcons({});
      return;
    }
    let cancelled = false;
    void api
      .icons(paths, 32)
      .then(({ icons }) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const [key, value] of Object.entries(icons)) {
          if (value) next[key] = value;
        }
        setOpenWithIcons(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [openWithApps]);

  const pwshVersion = readPowershellVersion();

  const items = useMemo<MenuItem[]>(() => {
    if (!menu) return [];

    const copyPath = (paths: string[]) => {
      void navigator.clipboard
        .writeText(paths.join("\n"))
        .then(() => notify(paths.length > 1 ? `已复制 ${paths.length} 条路径` : "已复制路径"))
        .catch(() => notify("复制路径失败"));
    };

    const showInfo = (targets: string[]) => {
      openDialog({ kind: "properties", paths: targets });
    };

    const currentFavorite = path
      ? favoriteFolders.find((item) => samePath(item.path, path, platform))
      : undefined;
    const entry = menu.entry;
    if (!entry) {
      const inArchive = isArchivePath(path);
      return [
        {
          id: "new",
          label: "新建",
          icon: <SFPlus size={14} />,
          disabled: inArchive,
          title: inArchive ? "归档内容只读，请先解压到文件夹" : undefined,
          children: [
            {
              id: "new-folder",
              label: "新建文件夹",
              icon: (
                <SFFolderFillBadgePlus
                  size={16}
                  className="text-[var(--folder-tint)]"
                />
              ),
              shortcut: shortcutLabel("new-folder", shortcutOverrides),
              onSelect: () => openDialog({ kind: "new-folder" }),
            },
            { id: "new-sep", separator: true },
            ...NEW_FILE_TYPES.map((type) => ({
              id: `new-${type.extension}`,
              label: type.label,
              icon: <FormatIcon ext={type.extension} size={16} />,
              shortcut: `.${type.extension}`,
              onSelect: () =>
                openDialog({
                  kind: "new-file",
                  extension: type.extension,
                  label: type.label,
                  content: type.content,
                  suggested: type.suggested,
                  template: type.template,
                }),
            })),
          ],
        },
        {
          id: "canvas-sep",
          separator: true,
        },
        {
          id: "canvas-select-all",
          label: "全选",
          icon: <LassoSelect className="size-3.5" />,
          shortcut: shortcutLabel("select-all", shortcutOverrides),
          onSelect: selectAll,
        },
        {
          id: "canvas-favorite",
          label: currentFavorite
            ? "从收藏中移除当前文件夹"
            : "将当前文件夹添加到收藏",
          icon: <Star className="size-3.5" />,
          disabled: !path || inArchive,
          onSelect: () => {
            if (!path) return;
            if (currentFavorite) removeFavorite(currentFavorite.id);
            else addFavorite(path);
          },
        },
        { id: "canvas-sep-2", separator: true },
        ...(selected.length > 0 && !isArchivePath(path)
          ? [
              {
                id: "canvas-compress",
                label: `压缩所选…`,
                icon: <PackageOpen className="size-3.5" />,
                onSelect: () => void compressSelection(),
              } as MenuItem,
            ]
          : []),
        ...(selected.length > 1
          ? [
              {
                id: "canvas-rename-batch",
                label: `批量重命名 ${selected.length} 项…`,
                icon: <Pencil className="size-3.5" />,
                shortcut: shortcutLabel("rename", shortcutOverrides),
                disabled: selected.some((item) => isArchivePath(item)),
                onSelect: () =>
                  openDialog({ kind: "batch-rename", paths: [...selected] }),
              } as MenuItem,
            ]
          : []),
        {
          id: "canvas-new-window",
          label: "在新窗口中打开",
          icon: <AppWindow className="size-3.5" />,
          disabled: !path || inArchive,
          onSelect: () => {
            if (path) void openWindowAt(path);
          },
        },
        {
          id: "canvas-duplicates",
          label: "查找重复文件…",
          icon: <Copy className="size-3.5" />,
          disabled: !path || inArchive,
          onSelect: openDuplicates,
        },
        {
          id: "canvas-terminal",
          label: "在此处打开终端",
          icon: <Terminal className="size-3.5" />,
          disabled: !path,
          children: [
            {
              id: "canvas-terminal-powershell",
              label: `PowerShell ${pwshVersion}`,
              icon: <Terminal className="size-3.5" />,
              onSelect: () => void openTerminal(powershellShell()),
            },
            {
              id: "canvas-terminal-cmd",
              label: "命令提示符",
              icon: <SquareTerminal className="size-3.5" />,
              onSelect: () => void openTerminal("cmd"),
            },
            {
              id: "canvas-terminal-cmd-admin",
              label: "命令提示符（管理员）",
              icon: <ShieldCheck className="size-3.5" />,
              onSelect: () => void openTerminal("cmd-admin"),
            },
          ],
        },
        {
          id: "canvas-copy-path",
          label: "复制当前路径",
          icon: <Link2 className="size-3.5" />,
          disabled: !path,
          onSelect: () => copyPath([path]),
        },
        { id: "canvas-sep-3", separator: true },
        {
          id: "canvas-reveal",
          label: "在资源管理器中打开",
          icon: <MonitorUp className="size-3.5" />,
          disabled: !path,
          onSelect: () => void reveal(path),
        },
        {
          id: "canvas-info",
          label: "显示简介",
          icon: <Info className="size-3.5" />,
          shortcut: shortcutLabel("info", shortcutOverrides),
          disabled: !path,
          onSelect: () => showInfo([path]),
        },
      ];
    }

    const targets =
      selected.includes(entry.path) && selected.length > 1
        ? selected
        : [entry.path];
    const lookup = (target: string) =>
      entries.find((item) => item.path === target) ??
      results?.find((item) => item.path === target) ??
      tagResults?.find((item) => item.path === target);
    const targetEntries = targets.map(lookup);
    const targetsKnown = targetEntries.every(Boolean);
    const allReadonly =
      targets.length === 1
        ? entry.readonly
        : targetsKnown && targetEntries.every((item) => item?.readonly);
    const targetsInArchive = targets.some((target) => isArchivePath(target));
    const sendToChildren: MenuItem[] =
      sendToItems.length > 0
        ? sendToItems.map((item, index) => ({
            id: `send-to-${index}`,
            label: item.name,
            icon: <Send className="size-3.5" />,
            onSelect: () => void sendTo(item.path, targets),
          }))
        : [
            {
              id: "send-to-empty",
              label: "没有可用的发送目标",
              disabled: true,
            },
          ];

    const manageTags = () => {
      try {
        localStorage.setItem("oriel:pref-settings-section", "tags");
      } catch {
        // Settings still opens on its default page.
      }
      openSettings();
    };

    const tagChildren: MenuItem[] =
      tagDefinitions.length > 0
        ? [
            ...tagDefinitions.map((tag) => {
              const all = targets.every((path) =>
                tagsForPath(tagAssignments, path).includes(tag.id),
              );
              return {
                id: `tag-${tag.id}`,
                label: tag.name,
                icon: (
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                ),
                checked: all,
                keepOpen: true,
                onSelect: () => {
                  for (const path of targets) {
                    const current = tagsForPath(
                      useExplorer.getState().tagAssignments,
                      path,
                    );
                    const next = all
                      ? current.filter((id) => id !== tag.id)
                      : current.includes(tag.id)
                        ? current
                        : [...current, tag.id];
                    setEntryTags([path], next);
                  }
                },
              } as MenuItem;
            }),
            { id: "tag-sep", separator: true } as MenuItem,
            {
              id: "tags-manage",
              label: "管理标签…",
              icon: <Settings2 className="size-3.5" />,
              onSelect: manageTags,
            } as MenuItem,
          ]
        : [
            {
              id: "tags-empty",
              label: "还没有标签",
              disabled: true,
            } as MenuItem,
            {
              id: "tags-manage",
              label: "管理标签…",
              icon: <Settings2 className="size-3.5" />,
              onSelect: manageTags,
            } as MenuItem,
          ];

    if (targets.length > 1) {
      return [
        {
          id: "copy-path",
          label: "复制路径",
          icon: <Link2 className="size-3.5" />,
          onSelect: () => copyPath(targets),
        },
        {
          id: "show-info",
          label: `显示简介（${targets.length} 项）`,
          icon: <Info className="size-3.5" />,
          shortcut: shortcutLabel("info", shortcutOverrides),
          onSelect: () => showInfo(targets),
        },
        {
          id: "tags",
          label: "标签",
          icon: <Tag className="size-3.5" />,
          disabled: targetsInArchive,
          children: tagChildren,
        },
        {
          id: "readonly",
          label: allReadonly ? "取消只读" : "设为只读",
          icon: allReadonly ? (
            <LockOpen className="size-3.5" />
          ) : (
            <Lock className="size-3.5" />
          ),
          disabled: targetsInArchive,
          onSelect: () => void setReadonly(targets, !allReadonly),
        },
        ...(!targetsInArchive
          ? [
              {
                id: "send-to",
                label: "发送到",
                icon: <Send className="size-3.5" />,
                children: sendToChildren,
              } as MenuItem,
            ]
          : []),
        ...(targetsInArchive
          ? [
              {
                id: "delete-archive",
                label: `从压缩包删除（${targets.length} 项）`,
                icon: <Trash2 className="size-3.5" />,
                danger: true,
                onSelect: () => {
                  if (
                    window.confirm(
                      `确定从压缩包删除这 ${targets.length} 个项目吗？`,
                    )
                  ) {
                    void deleteArchiveEntries(targets);
                  }
                },
              } as MenuItem,
            ]
          : []),
        ...(targets.some((path) => !isArchivePath(path))
          ? [
              {
                id: "compress",
                label: `压缩…（${targets.length} 个）`,
                icon: <PackageOpen className="size-3.5" />,
                onSelect: () => void compressSelection(),
              } as MenuItem,
            ]
          : []),
        ...(!targetsInArchive && targets.some(isImagePath)
          ? [
              {
                id: "publish-image",
                label: `发布到图床（${targets.filter(isImagePath).length} 张）`,
                icon: <UploadCloud className="size-3.5" />,
                onSelect: () =>
                  void publishToImageBed(targets.filter(isImagePath)),
              } as MenuItem,
            ]
          : []),
      ];
    }

    const isFolder = entry.kind === "directory";
    const insideArchive = isArchivePath(entry.path);
    const isArchiveFile = entry.kind === "file" && isBrowsableArchive(entry.ext);
    const entryFavorite = favoriteFolders.find((item) =>
      samePath(item.path, entry.path, platform),
    );

    const openWithChildren: MenuItem[] = [
      ...openWithApps.flatMap((app, index) => {
        const divider =
          index > 0 &&
          openWithApps[index - 1]?.recommended &&
          !app.recommended
            ? [{ id: "open-with-more", separator: true } as MenuItem]
            : [];
        return [
          ...divider,
          {
            id: `open-with-${app.id}`,
            label: app.name,
            icon:
              app.icon && openWithIcons[app.icon] ? (
                <img
                  src={openWithIcons[app.icon]}
                  alt=""
                  className="size-4 rounded-[3px] object-contain"
                />
              ) : (
                <AppWindow className="size-3.5 text-muted" />
              ),
            onSelect: () => void openWith(entry.path, app.id),
          } as MenuItem,
        ];
      }),
      ...(openWithLoading && openWithApps.length === 0
        ? [
            {
              id: "open-with-loading",
              label: "正在查找应用…",
              disabled: true,
            } as MenuItem,
          ]
        : []),
      ...(!openWithLoading && openWithApps.length === 0
        ? [
            {
              id: "open-with-empty",
              label: "没有可用的应用",
              disabled: true,
            } as MenuItem,
          ]
        : []),
      { id: "open-with-sep", separator: true },
      {
        id: "open-with-picker",
        label: "选择其他应用…",
        icon: <AppWindow className="size-3.5" />,
        onSelect: () => void openWith(entry.path),
      },
    ];

    const archiveItems: MenuItem[] = insideArchive
      ? [
          { id: "sep-archive", separator: true } as MenuItem,
          {
            id: "extract-here",
            label: "解压到当前文件夹",
            icon: <PackageOpen className="size-3.5" />,
            onSelect: () => void extractArchiveAction(entry.path, "here"),
          },
          {
            id: "extract-folder",
            label: "解压到同名文件夹",
            icon: <FolderPlus className="size-3.5" />,
            onSelect: () => void extractArchiveAction(entry.path, "folder"),
          },
        ]
      : isArchiveFile
        ? [
            { id: "sep-archive", separator: true } as MenuItem,
            {
              id: "extract-here-file",
              label: "解压到当前文件夹",
              icon: <PackageOpen className="size-3.5" />,
              onSelect: () => void extractArchiveAction(entry.path, "here"),
            },
            {
              id: "extract-folder-file",
              label: "解压到同名文件夹",
              icon: <FolderPlus className="size-3.5" />,
              onSelect: () => void extractArchiveAction(entry.path, "folder"),
            },
          ]
        : [];

    return [
      ...archiveItems,
      {
        id: "open",
        label: "打开",
        icon: <FolderOpen className="size-3.5" />,
        shortcut: shortcutLabel("open", shortcutOverrides),
        onSelect: () => void openEntry(entry),
      },
      ...(isFolder && !insideArchive
        ? [
            {
              id: "open-new-window",
              label: "在新窗口中打开",
              icon: <AppWindow className="size-3.5" />,
              onSelect: () => void openWindowAt(entry.path),
            } as MenuItem,
          ]
        : []),
      {
        id: "quick-look",
        label: "快速预览",
        icon: <Eye className="size-3.5" />,
        shortcut: shortcutLabel("quick-look", shortcutOverrides),
        onSelect: () => {
          selectOnly(entry.path);
          setQuickLookOpen(true);
        },
      },
      {
        id: "show-info",
        label: "显示简介",
        icon: <Info className="size-3.5" />,
        shortcut: shortcutLabel("info", shortcutOverrides),
        onSelect: () => showInfo(targets),
      },
      ...(isFolder && !insideArchive
        ? [
            {
              id: "favorite",
              label: entryFavorite ? "从边栏收藏中移除" : "添加到边栏收藏",
              icon: <Star className="size-3.5" />,
              onSelect: () => {
                if (entryFavorite) removeFavorite(entryFavorite.id);
                else addFavorite(entry.path);
              },
            } as MenuItem,
          ]
        : []),
      {
        id: "tags",
        label: "标签",
        icon: <Tag className="size-3.5" />,
        disabled: insideArchive,
        children: tagChildren,
      },
      ...(!insideArchive
        ? [
            {
              id: "shortcut",
              label: "创建快捷方式",
              icon: <Link2 className="size-3.5" />,
              onSelect: () => void createShortcut(entry.path),
            } as MenuItem,
            {
              id: "readonly",
              label: allReadonly ? "取消只读" : "设为只读",
              icon: allReadonly ? (
                <LockOpen className="size-3.5" />
              ) : (
                <Lock className="size-3.5" />
              ),
              onSelect: () => void setReadonly(targets, !allReadonly),
            } as MenuItem,
            ...(!isFolder
              ? [
                  {
                    id: "open-with",
                    label: "打开方式",
                    icon: <AppWindow className="size-3.5" />,
                    children: openWithChildren,
                  } as MenuItem,
                ]
              : []),
            {
              id: "send-to",
              label: "发送到",
              icon: <Send className="size-3.5" />,
              children: sendToChildren,
            } as MenuItem,
            {
              id: "share",
              label: "共享…",
              icon: <Share2 className="size-3.5" />,
              onSelect: () => void shareEntry(entry.path),
            } as MenuItem,
            {
              id: "compress",
              label: "压缩…",
              icon: <PackageOpen className="size-3.5" />,
              onSelect: () => {
                selectOnly(entry.path);
                void compressSelection();
              },
            } as MenuItem,
            ...(!isFolder && isImagePath(entry.path)
              ? [
                  {
                    id: "publish-image",
                    label: "发布到图床…",
                    icon: <UploadCloud className="size-3.5" />,
                    onSelect: () => void publishToImageBed([entry.path]),
                  } as MenuItem,
                ]
              : []),
          ]
        : []),
      ...(isFolder || insideArchive
        ? []
        : [
            {
              id: "file-locks",
              label: "查看占用进程",
              icon: <LockKeyhole className="size-3.5" />,
              onSelect: () => openDialog({ kind: "locks", path: entry.path }),
            } as MenuItem,
          ]),
      ...(insideArchive
        ? []
        : [
            {
              id: "permissions",
              label: "所有者与权限…",
              icon: <ShieldCheck className="size-3.5" />,
              onSelect: () => openDialog({ kind: "permissions", path: entry.path }),
            } as MenuItem,
          ]),
      ...(isNativeShellAvailable()
        ? [
            {
              id: "properties",
              label: "Windows 属性…",
              icon: <Settings2 className="size-3.5" />,
              onSelect: () => {
                void showSystemProperties(entry.path).catch((error: unknown) => {
                  notify(error instanceof Error ? error.message : String(error));
                });
              },
            } as MenuItem,
          ]
        : []),
      { id: "sep-0", separator: true },
      {
        id: "copy-path",
        label: "复制路径",
        icon: <Link2 className="size-3.5" />,
        onSelect: () => copyPath(targets),
      },
      ...(isFolder && clipboard && clipboard.paths.length > 0
        ? [
            {
              id: "paste-into",
              label: "粘贴到此文件夹",
              icon: <ClipboardPaste className="size-3.5" />,
              onSelect: () =>
                void startTransfer(
                  clipboard.mode === "copy" ? "copy" : "move",
                  clipboard.paths,
                  entry.path,
                ),
            } as MenuItem,
          ]
        : []),
      { id: "sep-2", separator: true },
      {
        id: "reveal",
        label: `在资源管理器中显示 “${basename(entry.name) || entry.name}”`,
        icon: <MonitorUp className="size-3.5" />,
        onSelect: () => void reveal(entry.path),
      },
      { id: "sep-3", separator: true },
      ...(insideArchive
        ? [
            {
              id: "delete-archive",
              label: "从压缩包删除",
              icon: <Trash2 className="size-3.5" />,
              danger: true,
              onSelect: () => {
                if (window.confirm("确定从压缩包删除这个项目吗？")) {
                  void deleteArchiveEntries(targets);
                }
              },
            } as MenuItem,
          ]
        : [
            {
              id: "delete",
              label: "永久删除",
              icon: <Trash2 className="size-3.5" />,
              shortcut: `Shift+${shortcutLabel("delete", shortcutOverrides)}`,
              danger: true,
              onSelect: () => void removePaths(targets, true),
            } as MenuItem,
          ]),
      ...(isNativeShellAvailable()
        ? [
            { id: "sep-native", separator: true } as MenuItem,
            {
              id: "native-menu",
              label: "显示更多选项…",
              icon: <MoreHorizontal className="size-3.5" />,
              onSelect: () => {
                setContextMenu(null);
                void showShellContextMenu(entry.path)
                  .catch((error: unknown) => {
                    notify(error instanceof Error ? error.message : String(error));
                  })
                  .finally(() => void reload());
              },
            } as MenuItem,
          ]
        : []),
    ];
  }, [
    menu,
    selected,
    path,
    clipboard,
    undoStack,
    openDialog,
    openEntry,
    beginRename,
    paste,
    removePaths,
    reload,
    reveal,
    copySelection,
    toggleHidden,
    notify,
    undo,
    selectAll,
    openTerminal,
    startTransfer,
    favoriteFolders,
    addFavorite,
    removeFavorite,
    platform,
    entries,
    results,
    tagResults,
    openWithApps,
    openWithLoading,
    openWithIcons,
    tagDefinitions,
    tagAssignments,
    setEntryTags,
    publishToImageBed,
    deleteArchiveEntries,
    openSettings,
    createShortcut,
    setReadonly,
    openWith,
    shareEntry,
    sendTo,
    sendToItems,
  ]);

  if (!menu) return null;

  const prefs = contextMenuPrefs;
  const visible = items.filter((item) => {
    if (item.separator) return true;
    if (item.id === "native-menu") return prefs.showNativeMenu;
    return !prefs.hidden.includes(item.id);
  });

  // Hide separators that end up leading, trailing or doubled.
  const cleaned = visible.filter(
    (item, index) =>
      !(item.separator && (index === 0 || visible[index - 1]?.separator)),
  );
  while (cleaned.length > 0 && cleaned[cleaned.length - 1]?.separator) {
    cleaned.pop();
  }

  const shellItems: MenuItem[] =
    prefs.mergeShell && isNativeShellAvailable() && menu.entry
      ? (() => {
          const path = menu.entry!.path;
          const seen = new Set<string>();

          const toItem = (verb: ShellVerb, index: number, prefix: string): MenuItem => {
            const label = normalizeVerbLabel(verb.label);
            const id = `${prefix}-${index}-${verb.id}`;
            const children = (verb.children ?? [])
              .filter((child) => !prefs.hiddenVerbs.includes(normalizeVerbLabel(child.label)))
              .map((child, childIndex) => toItem(child, childIndex, id));

            if (children.length > 0) {
              return { id, label, children };
            }

            return {
              id,
              label,
              onSelect: () => {
                setContextMenu(null);
                void runShellVerb(path, verb.id);
              },
            };
          };

          const candidates = shellVerbs
            .filter((verb) => !DUPLICATED_VERBS.has(normalizeVerbLabel(verb.label)))
            .filter((verb) => !prefs.hiddenVerbs.includes(normalizeVerbLabel(verb.label)))
            .filter((verb) => {
              const key = normalizeVerbLabel(verb.label);
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });

          // A machine with Photoshop, Paint, Clipchamp and 7-Zip offers twenty
          // verbs for one image. Keep the menu scannable: five inline, the rest
          // behind a submenu instead of pushing our own actions off the screen.
          const inline = candidates
            .slice(0, SHELL_VERB_LIMIT)
            .map((verb, index) => toItem(verb, index, "shell"));
          const overflow = candidates.slice(SHELL_VERB_LIMIT);
          if (overflow.length > 0) {
            inline.push({
              id: "shell-more",
              label: `更多系统操作（${overflow.length}）`,
              icon: <MoreHorizontal className="size-3.5" />,
              children: overflow.map((verb, index) =>
                toItem(verb, index + SHELL_VERB_LIMIT, "shell-overflow"),
              ),
            });
          }
          return inline;
        })()
      : [];

  const finalItems: MenuItem[] =
    shellItems.length > 0
      ? [
          ...cleaned,
          { id: "sep-shell", separator: true } as MenuItem,
          ...shellItems,
        ]
      : cleaned;

  const inArchive = isArchivePath(path);
  const allQuickActions: QuickAction[] = menu.entry
    ? (() => {
        const entry = menu.entry!;
        const targets =
          selected.includes(entry.path) && selected.length > 1
            ? [...selected]
            : [entry.path];
        const multiple = targets.length > 1;
        return [
          {
            id: "quick-edit",
            label: "重命名",
            icon: <Pencil className="size-4" />,
            disabled: targets.some((item) => isArchivePath(item)),
            onSelect: () => {
              if (multiple) openDialog({ kind: "batch-rename", paths: targets });
              else beginRename(entry.path);
            },
          },
          {
            id: "quick-copy",
            label: "复制",
            icon: <Copy className="size-4" />,
            disabled: inArchive,
            onSelect: () => copySelection("copy"),
          },
          {
            id: "quick-cut",
            label: "剪切",
            icon: <Scissors className="size-4" />,
            disabled: inArchive,
            onSelect: () => copySelection("cut"),
          },
          {
            id: "quick-delete",
            label: "删除",
            icon: <Trash2 className="size-4" />,
            danger: true,
            disabled: inArchive || targets.some((item) => isArchivePath(item)),
            onSelect: () => void removePaths(targets),
          },
        ];
      })()
    : [
        {
          id: "quick-paste",
          label: "粘贴",
          icon: <ClipboardPaste className="size-4" />,
          disabled: inArchive || !clipboard || clipboard.paths.length === 0,
          onSelect: () => void paste(),
        },
        {
          id: "quick-undo",
          label: "撤销",
          icon: <Undo2 className="size-4" />,
          disabled: undoStack.length === 0,
          onSelect: () => void undo(),
        },
        {
          id: "quick-refresh",
          label: "刷新",
          icon: <RefreshCw className="size-4" />,
          onSelect: reload,
        },
        {
          id: "quick-hidden",
          label: "隐藏项",
          icon: <Eye className="size-4" />,
          onSelect: toggleHidden,
        },
      ];

  const quickActions = allQuickActions.filter(
    (action) => !contextMenuPrefs.hidden.includes(action.id),
  );

  return (
    <PopupMenu
      x={menu.x}
      y={menu.y}
      items={finalItems}
      quickActions={quickActions}
      minWidth={menu.entry ? 230 : 196}
      onClose={() => setContextMenu(null)}
    />
  );
}

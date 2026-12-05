import { useMemo } from "react";
import { ClipboardPaste, Copy, Eye, FolderOpen, FolderPlus, Info, Link2, LockKeyhole, MonitorUp, MoreHorizontal, PackageOpen, Pencil, RefreshCw, Scissors, LassoSelect, Settings2, ShieldCheck, SquareTerminal, Terminal, Trash2, Undo2 } from "lucide-react";
import { SFFolderFillBadgePlus, SFPlus } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../store/explorer";
import {
  isNativeShellAvailable,
  showShellContextMenu,
  showSystemProperties,
} from "../lib/shell";
import { isArchivePath, isBrowsableArchive } from "../lib/archivePath";
import {
  DUPLICATED_VERBS,
  SHELL_VERB_LIMIT,
  normalizeVerbLabel,
} from "../lib/contextMenuPrefs";
import type { ShellVerb } from "../lib/shell";
import { basename } from "../lib/format";
import { powershellShell, readPowershellVersion } from "../lib/terminal";
import { FormatIcon } from "../lib/fileIcons";
import { NEW_FILE_TYPES } from "../lib/newFileTypes";
import { PopupMenu, type MenuItem, type QuickAction } from "./PopupMenu";

export function ContextMenuLayer() {
  const menu = useExplorer((state) => state.contextMenu);
  const setContextMenu = useExplorer((state) => state.setContextMenu);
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
  const selectAll = useExplorer((state) => state.selectAll);
  const openTerminal = useExplorer((state) => state.openTerminal);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const setQuickLookOpen = useExplorer((state) => state.setQuickLookOpen);
  const contextMenuPrefs = useExplorer((state) => state.contextMenuPrefs);
  const shellVerbs = useExplorer((state) => state.shellVerbs);
  const runShellVerb = useExplorer((state) => state.runShellVerb);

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
              shortcut: "Ctrl+Shift+N",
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
          shortcut: "Ctrl+A",
          onSelect: selectAll,
        },
        { id: "canvas-sep-2", separator: true },
        ...(selected.length > 0 && !isArchivePath(path)
          ? [
              {
                id: "canvas-compress",
                label: `压缩所选为 ZIP`,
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
                shortcut: "F2",
                disabled: selected.some((item) => isArchivePath(item)),
                onSelect: () =>
                  openDialog({ kind: "batch-rename", paths: [...selected] }),
              } as MenuItem,
            ]
          : []),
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
          shortcut: "Ctrl+I",
          disabled: !path,
          onSelect: () => showInfo([path]),
        },
      ];
    }

    const targets =
      selected.includes(entry.path) && selected.length > 1
        ? selected
        : [entry.path];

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
          shortcut: "Ctrl+I",
          onSelect: () => showInfo(targets),
        },
        ...(targets.some((path) => !isArchivePath(path))
          ? [
              {
                id: "compress",
                label: `压缩为 ZIP（${targets.length} 个）`,
                icon: <PackageOpen className="size-3.5" />,
                onSelect: () => void compressSelection(),
              } as MenuItem,
            ]
          : []),
      ];
    }

    const isFolder = entry.kind === "directory";
    const insideArchive = isArchivePath(entry.path);
    const isArchiveFile = entry.kind === "file" && isBrowsableArchive(entry.ext);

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
        shortcut: "Enter",
        onSelect: () => void openEntry(entry),
      },
      {
        id: "quick-look",
        label: "快速预览",
        icon: <Eye className="size-3.5" />,
        shortcut: "空格",
        onSelect: () => {
          selectOnly(entry.path);
          setQuickLookOpen(true);
        },
      },
      {
        id: "show-info",
        label: "显示简介",
        icon: <Info className="size-3.5" />,
        shortcut: "Ctrl+I",
        onSelect: () => showInfo(targets),
      },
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
      {
        id: "delete",
        label: "永久删除",
        icon: <Trash2 className="size-3.5" />,
        shortcut: "Shift+Delete",
        danger: true,
        onSelect: () => void removePaths(targets, true),
      },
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

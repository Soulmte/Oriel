import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Modal } from "@heroui/react";
import { SFFolderFill, SFMagnifyingglass } from "sf-symbols-lib/dualtone";
import type { ConflictPolicy } from "@oriel/shared";
import { useExplorer } from "../../store/explorer";
import type { DialogState } from "../../store/explorer";
import { basename, fileKindLabel, formatBytes, formatDate } from "../../lib/format";
import { FileIcon, FormatIcon } from "../../lib/fileIcons";
import { PropertiesPanel } from "../preview/PropertiesPanel";
import { PermissionsDialog } from "./PermissionsDialog";
import { isNativeShellAvailable } from "../../lib/shell";
import { relaunchElevated } from "../../lib/system";
import { LocksDialog } from "./LocksDialog";
import { CompressDialog } from "./CompressDialog";
import { ArchivePasswordDialog } from "./ArchivePasswordDialog";
import { ImageBedResultDialog } from "../tools/ImageBedResultDialog";
import { ImageBedProgressDialog } from "../tools/ImageBedProgressDialog";

/** macOS alert shape: a small sheet, a centred title, buttons bottom-right. */
const DIALOG = "w-[452px] max-w-[452px] gap-0! rounded-[12px] p-0!";
/** Get Info is a compact sheet with metadata rows, not an alert. */
const DIALOG_INFO = "w-[400px] max-w-[400px] gap-0! rounded-[12px] p-0!";
/** Process lists need one more column than an alert. */
const DIALOG_WIDE = "w-[566px] max-w-[566px] gap-0! rounded-[12px] p-0!";
const HEADER = "justify-center px-5 pb-0 pt-4";
const HEADING = "text-center text-[13px] font-semibold text-mac-text";
const BODY = "px-5 pb-0 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-4";

const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const DESTRUCTIVE = `${BUTTON} bg-[#ff3b30] text-white data-[hovered=true]:bg-[#ff3b30]/90`;
const DANGER_TEXT = "text-red-600 dark:text-red-400";

/** Text field in the alert, same language as the settings fields. */
const INPUT =
  "h-7 w-full rounded-[6px] bg-mac-surface px-2 text-[12.5px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] outline-none transition-[box-shadow] duration-100 " +
  "placeholder:text-mac-muted/70 " +
  "focus:shadow-[0_0_0_1px_var(--color-mac-blue),0_0_0_3px_var(--color-mac-blue-soft)]";

const FIELD_LABEL = "shrink-0 text-[11.5px] text-mac-muted";

/** Splits `report.final.pdf` into stem + extension (no dot). */
function splitName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { stem: name, extension: "" };
  return { stem: name.slice(0, dot), extension: name.slice(dot + 1) };
}

export function Dialogs() {
  const dialog = useExplorer((state) => state.dialog);
  const closeDialog = useExplorer((state) => state.closeDialog);
  const createFolder = useExplorer((state) => state.createFolder);
  const createFile = useExplorer((state) => state.createFile);
  const renameEntry = useExplorer((state) => state.renameEntry);
  const submitTransfer = useExplorer((state) => state.submitTransfer);
  const performRemove = useExplorer((state) => state.performRemove);
  const purgeRecycle = useExplorer((state) => state.purgeRecycle);
  const emptyRecycle = useExplorer((state) => state.emptyRecycle);
  const saveSearch = useExplorer((state) => state.saveSearch);
  const renameSavedSearch = useExplorer((state) => state.renameSavedSearch);

  const [stem, setStem] = useState("");
  const [extension, setExtension] = useState("");
  const [busy, setBusy] = useState(false);
  const stemRef = useRef<HTMLInputElement>(null);

  const nameDialog = dialog && (dialog.kind === "new-folder" || dialog.kind === "new-file" || dialog.kind === "rename")
    ? dialog
    : null;

  /**
   * The modal keeps rendering while its close animation runs, but `dialog` is
   * already null by then. Remember the last name dialog so the icon, heading
   * and file kind do not snap back to the generic page/new-file look on exit.
   */
  const lastNamed = useRef<Extract<
    DialogState,
    { kind: "new-folder" } | { kind: "new-file" } | { kind: "rename" }
  > | null>(null);
  useEffect(() => {
    if (nameDialog) lastNamed.current = nameDialog;
  }, [nameDialog]);
  const shown = nameDialog ?? lastNamed.current;

  useEffect(() => {
    if (!dialog) return;
    setBusy(false);

    if (dialog.kind === "new-folder") {
      setStem("未命名文件夹");
      setExtension("");
    } else if (dialog.kind === "new-file") {
      const suggested = dialog.suggested ?? `新建${dialog.label}`;
      setStem(suggested);
      setExtension(dialog.extension);
    } else if (dialog.kind === "rename") {
      const parts = splitName(dialog.entry.name);
      setStem(parts.stem);
      setExtension(parts.extension);
    } else if (dialog.kind === "save-search") {
      setStem(dialog.suggested);
      setExtension("");
    } else {
      setStem("");
      setExtension("");
    }
  }, [dialog]);

  // Select the stem so typing replaces the name but keeps the extension.
  useEffect(() => {
    if (!nameDialog) return;
    const timer = setTimeout(() => {
      stemRef.current?.focus();
      stemRef.current?.select();
    }, 30);
    return () => clearTimeout(timer);
  }, [nameDialog]);

  // The batch rename dialog is its own modal; keeping this one closed avoids
  // two backdrops fighting over the focus trap.
  const isOpen = dialog !== null && dialog.kind !== "batch-rename";

  // HeroUI keeps the sheet mounted while it animates out, but `dialog` is
  // already null by then. Reuse the last one so the exit frame keeps showing
  // the same content instead of falling through to the rename form.
  const lastDialog = useRef<DialogState | null>(null);
  useEffect(() => {
    if (dialog) lastDialog.current = dialog;
  }, [dialog]);
  const active = dialog ?? lastDialog.current;

  const errorDialog = active?.kind === "error" ? active : null;
  const propertiesDialog = active?.kind === "properties" ? active : null;
  const locksDialog = active?.kind === "locks" ? active : null;
  const compressDialog = active?.kind === "compress" ? active : null;
  const archivePasswordDialog =
    active?.kind === "archive-password" ? active : null;
  const imageBedResultDialog =
    active?.kind === "imagebed-result" ? active : null;
  const imageBedProgressDialog =
    active?.kind === "imagebed-progress" ? active : null;
  const permissionsDialog = active?.kind === "permissions" ? active : null;
  const conflictDialog = active?.kind === "conflict" ? active : null;
  const saveSearchDialog = active?.kind === "save-search" ? active : null;
  const removeDialog = active?.kind === "confirm-remove" ? active : null;
  const purgeDialog = active?.kind === "confirm-purge" ? active : null;
  const closeTabDialog = active?.kind === "confirm-close-tab" ? active : null;
  const closeTabs = useExplorer((state) => state.closeTabs);

  const entry = shown?.kind === "rename" ? shown.entry : null;
  const isDirectory =
    shown?.kind === "new-folder" ||
    (shown?.kind === "rename" && shown.entry.kind === "directory");
  const extensionLocked = shown?.kind === "new-file";

  const assembled = useMemo(() => {
    const trimmedStem = stem.trim();
    const trimmedExt = isDirectory ? "" : extension.trim().replace(/^\.+/, "");
    return trimmedExt ? `${trimmedStem}.${trimmedExt}` : trimmedStem;
  }, [stem, extension, isDirectory]);

  const canSubmit = stem.trim().length > 0 && !busy;

  const submit = async () => {
    if (!nameDialog || !canSubmit) return;

    setBusy(true);
    const ok =
      nameDialog.kind === "new-folder"
        ? await createFolder(stem.trim())
        : nameDialog.kind === "new-file"
          ? await createFile(assembled, nameDialog.content, nameDialog.template)
          : await renameEntry(assembled);
    setBusy(false);

    if (ok) closeDialog();
  };

  const resolveConflict = async (policy: ConflictPolicy) => {
    if (!conflictDialog) return;
    const { action, sources, target } = conflictDialog;
    closeDialog();
    await submitTransfer(action, sources, target, policy);
  };

  const submitSavedSearch = () => {
    if (!saveSearchDialog) return;
    const name = stem.trim();
    if (!name) return;
    if (saveSearchDialog.id) {
      renameSavedSearch(saveSearchDialog.id, name);
      closeDialog();
    } else if (saveSearch(name)) {
      closeDialog();
    }
  };

  return (
    <Modal.Backdrop
      isOpen={isOpen}
      onOpenChange={(open) => {
        // Publishing owns the dialog until it finishes or fails.
        if (!open && active?.kind === "imagebed-progress") return;
        if (!open) closeDialog();
      }}
    >
      <Modal.Container placement="center">
        <Modal.Dialog
          className={
            locksDialog
              ? DIALOG_WIDE
              : propertiesDialog
                ? DIALOG_INFO
                : permissionsDialog || imageBedResultDialog
                  ? DIALOG_WIDE
                  : DIALOG
          }
        >
          {locksDialog ? (
            <LocksDialog path={locksDialog.path} onClose={closeDialog} />
          ) : compressDialog ? (
            <CompressDialog
              paths={compressDialog.paths}
              target={compressDialog.target}
              defaultName={compressDialog.defaultName}
              onClose={closeDialog}
            />
          ) : archivePasswordDialog ? (
            <ArchivePasswordDialog
              action={archivePasswordDialog.action}
              count={archivePasswordDialog.paths.length}
              onClose={closeDialog}
            />
          ) : imageBedProgressDialog ? (
            <ImageBedProgressDialog
              provider={imageBedProgressDialog.provider}
              total={imageBedProgressDialog.total}
              completed={imageBedProgressDialog.completed}
              failed={imageBedProgressDialog.failed}
              current={imageBedProgressDialog.current}
            />
          ) : imageBedResultDialog ? (
            <ImageBedResultDialog
              provider={imageBedResultDialog.provider}
              items={imageBedResultDialog.items}
              errors={imageBedResultDialog.errors}
              copied={imageBedResultDialog.copied}
              onClose={closeDialog}
            />
          ) : permissionsDialog ? (
            <PermissionsDialog
              path={permissionsDialog.path}
              onClose={closeDialog}
            />
          ) : propertiesDialog ? (
            <PropertiesPanel
              paths={propertiesDialog.paths}
              onClose={closeDialog}
            />
          ) : errorDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>操作失败</Modal.Heading>
              </Modal.Header>
              <Modal.Body className={BODY}>
                <p className="select-text text-[12px] leading-5 text-mac-muted">
                  {errorDialog.message}
                </p>
              </Modal.Body>
              <Modal.Footer className={FOOTER}>
                {isNativeShellAvailable() &&
                  errorDialog.message.includes("管理员身份重启") && (
                    <Button
                      className={SECONDARY}
                      onPress={() => void relaunchElevated()}
                    >
                      以管理员身份重启…
                    </Button>
                  )}
                <Button className={PRIMARY} onPress={closeDialog}>
                  好
                </Button>
              </Modal.Footer>
            </>
          ) : conflictDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>发现同名项目</Modal.Heading>
              </Modal.Header>

              <Modal.Body className={BODY}>
                <p className="text-[12px] leading-5 text-mac-muted">
                  目标位置已有 {conflictDialog.conflicts.length} 个同名项目
                </p>
                <ul className="mt-2 max-h-[116px] space-y-0.5 overflow-y-auto rounded-[8px] bg-black/[0.04] px-2.5 py-1.5 text-[12px] dark:bg-white/[0.06]">
                  {conflictDialog.conflicts.slice(0, 6).map((item) => (
                    <li key={item.destination} className="truncate text-mac-text">
                      {basename(item.destination)}
                    </li>
                  ))}
                  {conflictDialog.conflicts.length > 6 && (
                    <li className="text-mac-muted">
                      …以及另外 {conflictDialog.conflicts.length - 6} 个
                    </li>
                  )}
                </ul>
                <p className="mt-2 text-[11px] leading-4 text-mac-muted/80">
                  「替换」会删除已有的同名项目，无法撤销
                </p>
              </Modal.Body>

              <Modal.Footer className={FOOTER}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button className={SECONDARY} onPress={() => void resolveConflict("skip")}>
                  跳过
                </Button>
                <Button
                  className={`${BUTTON} bg-transparent ${DANGER_TEXT}`}
                  onPress={() => void resolveConflict("overwrite")}
                >
                  替换
                </Button>
                <Button className={PRIMARY} onPress={() => void resolveConflict("rename")}>
                  保留两者
                </Button>
              </Modal.Footer>
            </>
          ) : purgeDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>
                  {purgeDialog.all ? "清空废纸篓？" : "永久删除？"}
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body className={BODY}>
                <p className="text-center text-[12px] leading-5 text-mac-muted">
                  {purgeDialog.all
                    ? "将永久删除废纸篓中的所有项目，此操作无法撤销"
                    : `将永久删除 ${purgeDialog.ids.length} 个项目，此操作无法撤销`}
                </p>
              </Modal.Body>
              <Modal.Footer className={`${FOOTER} permanent-delete-actions`}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button
                  className={DESTRUCTIVE}
                  onPress={() => {
                    const { ids, all } = purgeDialog;
                    closeDialog();
                    if (all) void emptyRecycle();
                    else void purgeRecycle(ids);
                  }}
                >
                  {purgeDialog.all ? "清空" : "永久删除"}
                </Button>
              </Modal.Footer>
            </>
          ) : closeTabDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>关闭标签页？</Modal.Heading>
              </Modal.Header>
              <Modal.Body className={BODY}>
                <p className="text-center text-[12px] leading-5 text-mac-muted">
                  {closeTabDialog.message}
                </p>
              </Modal.Body>
              <Modal.Footer className={FOOTER}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button
                  className={PRIMARY}
                  onPress={() => {
                    const { tabId, tabIds } = closeTabDialog;
                    closeDialog();
                    closeTabs(tabIds ?? [tabId], true);
                  }}
                >
                  关闭标签页
                </Button>
              </Modal.Footer>
            </>
          ) : removeDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>
                  {removeDialog.permanent ? "永久删除？" : "移到废纸篓？"}
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body className={BODY}>
                <p className="text-center text-[12px] leading-5 text-mac-muted">
                  {removeDialog.permanent
                    ? `将永久删除 ${removeDialog.paths.length} 个项目，文件不会进入废纸篓，也无法撤销`
                    : `将把 ${removeDialog.paths.length} 个项目移到废纸篓，可以再还原`}
                </p>
                <ul className="mt-2 max-h-[116px] space-y-0.5 overflow-y-auto rounded-[8px] bg-black/[0.04] px-2.5 py-1.5 text-[12px] dark:bg-white/[0.06]">
                  {removeDialog.paths.slice(0, 6).map((item) => (
                    <li key={item} className="truncate text-mac-text">
                      {basename(item) || item}
                    </li>
                  ))}
                  {removeDialog.paths.length > 6 && (
                    <li className="text-mac-muted">
                      …以及另外 {removeDialog.paths.length - 6} 个
                    </li>
                  )}
                </ul>
              </Modal.Body>
              <Modal.Footer className={removeDialog.permanent ? `${FOOTER} permanent-delete-actions` : FOOTER}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button
                  className={removeDialog.permanent ? DESTRUCTIVE : PRIMARY}
                  onPress={() => {
                    const paths = [...removeDialog.paths];
                    const permanent = removeDialog.permanent;
                    closeDialog();
                    void performRemove(paths, permanent);
                  }}
                >
                  {removeDialog.permanent ? "永久删除" : "移到废纸篓"}
                </Button>
              </Modal.Footer>
            </>
          ) : saveSearchDialog ? (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>
                  {saveSearchDialog.id ? "重命名搜索" : "保存搜索"}
                </Modal.Heading>
              </Modal.Header>

              <Modal.Body className={BODY}>
                <form
                  className="flex items-center gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    submitSavedSearch();
                  }}
                >
                  <span className="grid size-12 shrink-0 place-items-center">
                    <SFMagnifyingglass size={40} className="text-[#0a84ff]" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <label className="flex items-center gap-2">
                      <span className={`${FIELD_LABEL} w-11 text-right`}>名称</span>
                      <input
                        autoFocus
                        aria-label="名称"
                        className={INPUT}
                        value={stem}
                        onChange={(event) => setStem(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") closeDialog();
                        }}
                      />
                    </label>
                    <p className="pl-[52px] text-[11px] leading-4 text-mac-muted/80">
                      保存当前的搜索文字、筛选条件与范围，之后可在侧边栏一键打开。
                    </p>
                  </div>
                </form>
              </Modal.Body>

              <Modal.Footer className={FOOTER}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button
                  className={PRIMARY}
                  isDisabled={!stem.trim()}
                  onPress={submitSavedSearch}
                >
                  保存
                </Button>
              </Modal.Footer>
            </>
          ) : (
            <>
              <Modal.Header className={HEADER}>
                <Modal.Heading className={HEADING}>
                  {shown?.kind === "rename"
                    ? "重命名"
                    : shown?.kind === "new-file"
                      ? `新建${/^[A-Za-z]/.test(shown.label) ? " " : ""}${shown.label}`
                      : "新建文件夹"}
                </Modal.Heading>
              </Modal.Header>

              <Modal.Body className={BODY}>
                <form
                  className="flex items-center gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  {/* Left: what the item is */}
                  <div className="flex w-[92px] shrink-0 flex-col items-center gap-1.5">
                    <span className="grid size-12 place-items-center">
                      {entry ? (
                        <FileIcon entry={entry} size={48} />
                      ) : isDirectory ? (
                        <SFFolderFill
                          size={44}
                          className="text-[var(--folder-tint)]"
                        />
                      ) : (
                        <FormatIcon ext={extension} size={44} />
                      )}
                    </span>
                    <span className="w-full truncate text-center text-[10.5px] leading-4 text-mac-muted">
                      {entry
                        ? fileKindLabel(entry)
                        : isDirectory
                          ? "文件夹"
                          : shown?.kind === "new-file"
                            ? shown.label
                            : "新文件"}
                    </span>
                    {entry && entry.kind === "file" && (
                      <span className="text-center text-[10.5px] leading-4 tabular-nums text-mac-muted/80">
                        {formatBytes(entry.size)}
                      </span>
                    )}
                    {entry && (
                      <span className="text-center text-[10.5px] leading-4 text-mac-muted/80">
                        {formatDate(entry.mtimeMs)}
                      </span>
                    )}
                  </div>

                  {/* Right: name and extension, edited separately */}
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <label className="flex items-center gap-2">
                      <span className={`${FIELD_LABEL} w-11 text-right`}>名称</span>
                      <input
                        ref={stemRef}
                        aria-label="名称"
                        className={INPUT}
                        value={stem}
                        onChange={(event) => setStem(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            void submit();
                          }
                          if (event.key === "Escape") closeDialog();
                        }}
                      />
                    </label>

                    {!isDirectory && (
                      <label className="flex items-center gap-2">
                        <span className={`${FIELD_LABEL} w-11 text-right`}>扩展名</span>
                        <div className="flex min-w-0 flex-1 items-center gap-1">
                          <span className="text-[12.5px] text-mac-muted">.</span>
                          <input
                            aria-label="扩展名"
                            className={`${INPUT} ${extensionLocked ? "text-mac-muted" : ""}`}
                            value={extension}
                            readOnly={extensionLocked}
                            onChange={(event) => setExtension(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void submit();
                              }
                              if (event.key === "Escape") closeDialog();
                            }}
                          />
                        </div>
                      </label>
                    )}

                    {/* Only worth a line when the extension is actually shown. */}
                    {!isDirectory && (
                      <p
                        className="truncate pl-[52px] text-[11px] text-mac-muted/80"
                        title={assembled}
                      >
                        {assembled || " "}
                      </p>
                    )}
                  </div>
                </form>
              </Modal.Body>

              <Modal.Footer className={FOOTER}>
                <Button className={SECONDARY} onPress={closeDialog}>
                  取消
                </Button>
                <Button
                  className={PRIMARY}
                  isPending={busy}
                  isDisabled={!canSubmit}
                  onPress={() => void submit()}
                >
                  {dialog?.kind === "rename" ? "重命名" : "创建"}
                </Button>
              </Modal.Footer>
            </>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Modal } from "@heroui/react";
import { clsx } from "clsx";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Loader2,
  Network,
  Server,
} from "lucide-react";
import type { NetworkNodeDto } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import { useExplorer } from "../../store/explorer";

const DIALOG = "w-[520px] max-w-[520px] gap-0! rounded-[12px] p-0!";
const HEADER = "justify-center px-5 pb-0 pt-4";
const HEADING = "text-center text-[13px] font-semibold text-mac-text";
const BODY = "px-5 pb-0 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-4";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const INPUT =
  "h-7 w-full rounded-[6px] bg-mac-surface px-2 text-[12.5px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] outline-none transition-[box-shadow] duration-100 " +
  "placeholder:text-mac-muted/70 " +
  "focus:shadow-[0_0_0_1px_var(--color-mac-blue),0_0_0_3px_var(--color-mac-blue-soft)]";
const FIELD_LABEL = "shrink-0 text-[11.5px] text-mac-muted";
const FIELD_ROW = "flex items-center gap-3";

/** Z down to D: the letters users expect for mapped shares. */
function freeLetters(used: Set<string>): string[] {
  const letters: string[] = [];
  for (let code = "Z".charCodeAt(0); code >= "D".charCodeAt(0); code -= 1) {
    const letter = String.fromCharCode(code);
    if (!used.has(`${letter}:`)) letters.push(`${letter}:`);
  }
  return letters;
}

function TreeRow({
  node,
  depth,
  onPick,
}: {
  node: NetworkNodeDto;
  depth: number;
  onPick: (node: NetworkNodeDto) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const expandable = node.children.length > 0;
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (expandable) setOpen((value) => !value);
          else if (node.kind === "share") onPick(node);
        }}
        title={node.remote}
        className="flex h-6 w-full items-center gap-1 rounded-[4px] pr-1 text-left text-[12px] text-mac-text outline-none hover:bg-black/[0.05] focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.08]"
        style={{ paddingLeft: depth * 14 }}
      >
        {expandable ? (
          <ChevronRight
            className={`size-3 shrink-0 text-mac-muted transition-transform ${open ? "rotate-90" : ""}`}
          />
        ) : (
          <span className="size-3 shrink-0" />
        )}
        {node.kind === "container" ? (
          <Server className="size-3.5 shrink-0 text-[#5e5ce6]" />
        ) : (
          <FolderOpen className="size-3.5 shrink-0 text-[var(--folder-tint)]" />
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {open &&
        node.children.map((child) => (
          <TreeRow
            key={child.remote}
            node={child}
            depth={depth + 1}
            onPick={onPick}
          />
        ))}
    </div>
  );
}

export function ConnectServerDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const drives = useExplorer((state) => state.drives);
  const go = useExplorer((state) => state.go);
  const loadDrives = useExplorer((state) => state.loadDrives);
  const notify = useExplorer((state) => state.notify);

  const [remote, setRemote] = useState("");
  const [local, setLocal] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [persist, setPersist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const [driveAnchor, setDriveAnchor] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const driveTrigger = useRef<HTMLButtonElement>(null);
  const drivePanel = useRef<HTMLDivElement>(null);

  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseNodes, setBrowseNodes] = useState<NetworkNodeDto[]>([]);
  const [browseTruncated, setBrowseTruncated] = useState(false);

  const letters = useMemo(
    () => freeLetters(new Set(drives.map((drive) => drive.name))),
    [drives],
  );

  // A grid panel instead of a menu: 25 equivalent letters make a menu that is
  // taller than the dialog, while a 8-column grid fits in three rows. Same
  // shape as the accent picker in settings.
  useEffect(() => {
    if (!driveOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (drivePanel.current?.contains(target)) return;
      if (driveTrigger.current?.contains(target)) return;
      setDriveOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDriveOpen(false);
    };
    const onScroll = () => setDriveOpen(false);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [driveOpen]);

  const toggleDrivePicker = () => {
    if (driveOpen) {
      setDriveOpen(false);
      return;
    }
    const rect = driveTrigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 288;
    setDriveAnchor({
      left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      top: rect.bottom + 6,
    });
    setDriveOpen(true);
  };

  // Reset each time the sheet opens, and preselect the first free letter.
  useEffect(() => {
    if (!open) return;
    setRemote("");
    setLocal(letters[0] ?? "");
    setUsername("");
    setPassword("");
    setPersist(false);
    setError(null);
    setBusy(false);
    setBrowseOpen(false);
    setBrowseNodes([]);
    // Only run on open; letters changes while typing must not clear the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const browse = async () => {
    setBrowseOpen((value) => !value);
    if (browseNodes.length > 0 || browseLoading) return;
    setBrowseLoading(true);
    try {
      const result = await api.networkBrowse();
      setBrowseNodes(result.nodes);
      setBrowseTruncated(result.truncated);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBrowseLoading(false);
    }
  };

  const submit = async () => {
    if (!remote.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const connection = await api.networkConnect({
        remote: remote.trim(),
        local: local || undefined,
        username: username.trim() || undefined,
        password: password || undefined,
        persist,
      });
      await loadDrives();
      const target = connection.local ? `${connection.local}\\` : connection.remote;
      notify(`已连接 ${target}`);
      onClose();
      go(target);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(value) => {
        if (!value && !busy) onClose();
      }}
    >
      <Modal.Container placement="center">
        <Modal.Dialog className={DIALOG}>
          <Modal.Header className={HEADER}>
            <Modal.Heading className={HEADING}>连接服务器</Modal.Heading>
          </Modal.Header>

          <Modal.Body className={BODY}>
            <div className="flex flex-col gap-2.5">
              <label className={FIELD_ROW}>
                <span className={`${FIELD_LABEL} w-[64px]`}>服务器</span>
                <input
                  autoFocus
                  value={remote}
                  onChange={(event) => setRemote(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void submit();
                  }}
                  placeholder={"\\\\192.168.1.10\\共享"}
                  className={INPUT}
                  spellCheck={false}
                />
              </label>

              <div className={FIELD_ROW}>
                <span className={`${FIELD_LABEL} w-[64px]`}>驱动器</span>
                <button
                  ref={driveTrigger}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={driveOpen}
                  aria-label="选择驱动器号"
                  onClick={toggleDrivePicker}
                  className={`${INPUT} flex items-center justify-between gap-1 text-left`}
                >
                  <span className="truncate">{local || "不映射"}</span>
                  <ChevronDown className="size-3 shrink-0 text-mac-muted" />
                </button>
              </div>

              {driveOpen && driveAnchor && (
                <div
                  ref={drivePanel}
                  style={{
                    position: "fixed",
                    left: driveAnchor.left,
                    top: driveAnchor.top,
                  }}
                  className="z-[100100] w-[288px] rounded-[12px] border border-mac-line bg-mac-surface p-3 shadow-[0_18px_44px_rgba(0,0,0,0.22)]"
                >
                  <p className="mb-2 text-[11px] font-medium text-mac-muted">
                    映射到盘符
                  </p>
                  {letters.length === 0 ? (
                    <p className="pb-1 text-[11.5px] text-mac-muted">
                      没有空闲盘符
                    </p>
                  ) : (
                    <div className="grid grid-cols-8 gap-1.5">
                      {letters.map((letter) => {
                        const selected = local === letter;
                        return (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => {
                              setLocal(letter);
                              setDriveOpen(false);
                            }}
                            className={clsx(
                              "h-6 rounded-[5px] text-[11.5px] tabular-nums outline-none transition-colors",
                              selected
                                ? "bg-mac-blue text-white"
                                : "bg-black/[0.05] text-mac-text hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14]",
                            )}
                          >
                            {letter.replace(":", "")}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="my-2.5 h-px bg-black/[0.07] dark:bg-white/10" />

                  <button
                    type="button"
                    onClick={() => {
                      setLocal("");
                      setDriveOpen(false);
                    }}
                    className="flex h-6 w-full items-center justify-between rounded-[5px] px-1.5 text-left text-[12px] text-mac-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                  >
                    不映射（只用 UNC 路径）
                    {local === "" && <Check className="size-3.5" />}
                  </button>
                </div>
              )}

              <label className={FIELD_ROW}>
                <span className={`${FIELD_LABEL} w-[64px]`}>用户名</span>
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="可留空，使用当前 Windows 账户"
                  className={INPUT}
                  spellCheck={false}
                />
              </label>

              <label className={FIELD_ROW}>
                <span className={`${FIELD_LABEL} w-[64px]`}>密码</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="只交给 Windows，不会保存在 Oriel"
                  className={INPUT}
                />
              </label>

              <label className="flex items-center gap-2 pl-[76px] text-[12px] text-mac-text">
                <input
                  type="checkbox"
                  checked={persist}
                  onChange={(event) => setPersist(event.target.checked)}
                  className="size-3.5 accent-[var(--color-mac-blue)]"
                />
                登录时重新连接
              </label>

              <div className="rounded-[8px] bg-black/[0.03] p-2 dark:bg-white/[0.05]">
                <button
                  type="button"
                  onClick={() => void browse()}
                  className="flex h-6 w-full items-center gap-1.5 rounded-[4px] px-1 text-left text-[12px] text-mac-text outline-none hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:hover:bg-white/[0.06]"
                >
                  <ChevronRight
                    className={`size-3 text-mac-muted transition-transform ${browseOpen ? "rotate-90" : ""}`}
                  />
                  <Network className="size-3.5 text-[#5e5ce6]" />
                  浏览网络
                  {browseLoading && <Loader2 className="size-3 animate-spin text-mac-muted" />}
                </button>
                {browseOpen && !browseLoading && browseNodes.length === 0 && (
                  <p className="px-5 py-1 text-[11.5px] text-mac-muted">
                    没有发现可用的网络位置
                  </p>
                )}
                {browseOpen && (
                  <div className="mt-1 max-h-44 overflow-auto pr-1">
                    {browseNodes.map((node) => (
                      <TreeRow
                        key={node.remote}
                        node={node}
                        depth={0}
                        onPick={(picked) => setRemote(picked.remote)}
                      />
                    ))}
                    {browseTruncated && (
                      <p className="px-2 py-1 text-[11px] text-mac-muted">
                        列表过长，只显示了一部分
                      </p>
                    )}
                  </div>
                )}
              </div>

              {error && (
                <p className="select-text text-[11.5px] leading-4 text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>
          </Modal.Body>

          <Modal.Footer className={FOOTER}>
            <Button className={SECONDARY} onPress={onClose} isDisabled={busy}>
              取消
            </Button>
            <Button
              className={PRIMARY}
              onPress={() => void submit()}
              isDisabled={busy || !remote.trim()}
            >
              {busy ? "连接中…" : "连接"}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

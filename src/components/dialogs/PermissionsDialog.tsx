import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Button, Modal, Spinner } from "@heroui/react";
import { Ban, Check, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { api, errorMessage, type AclEntryDto, type AclInfoDto, type AclRights } from "../../lib/api";
import { basename } from "../../lib/format";
import { isNativeShellAvailable, showSystemProperties } from "../../lib/shell";
import { relaunchElevated } from "../../lib/system";

const BODY = "px-5 pb-0 pt-2.5";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-4";
const BUTTON = "h-7 rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const INPUT =
  "h-7 w-full rounded-[6px] bg-mac-surface px-2 text-[12.5px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] outline-none transition-[box-shadow] duration-100 " +
  "placeholder:text-mac-muted/70 " +
  "focus:shadow-[0_0_0_1px_var(--color-mac-blue),0_0_0_3px_var(--color-mac-blue-soft)]";

const RIGHTS: Array<{ value: AclRights; label: string }> = [
  { value: "read", label: "读取" },
  { value: "write", label: "写入" },
  { value: "modify", label: "修改" },
  { value: "full", label: "完全控制" },
];

function QuickAccount({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] text-mac-muted transition-colors hover:bg-black/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12]"
    >
      {label}
    </button>
  );
}

/**
 * Owner and ACL management for one file or folder. Reading is native and
 * language independent; edits go through the system tools, so the dialog also
 * doubles as the place to request elevation when Windows refuses.
 */
export function PermissionsDialog({
  path,
  onClose,
}: {
  path: string;
  onClose: () => void;
}) {
  const [info, setInfo] = useState<AclInfoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trustee, setTrustee] = useState("");
  const [rights, setRights] = useState<AclRights>("read");
  const [recursive, setRecursive] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  const name = basename(path);
  const isDirectory = info?.directory ?? false;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.acl(path);
      setInfo(next);
      setTrustee((current) => current || next.currentUser);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setInfo(null);
    setPendingRemove(null);
    setTrustee("");
    setRights("read");
    setRecursive(false);
    void load();
  }, [load]);

  const run = useCallback(
    async (label: string, action: () => Promise<AclInfoDto>) => {
      setBusy(label);
      setError(null);
      try {
        setInfo(await action());
        setPendingRemove(null);
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const grant = () =>
    run("grant", () => api.grantAcl(path, trustee.trim(), rights, recursive && isDirectory));

  const remove = (entry: string) =>
    run("remove", () => api.revokeAcl(path, entry, recursive && isDirectory));

  const takeOwner = () =>
    run("owner", () => api.takeAclOwner(path, recursive && isDirectory));

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const list: AclEntryDto[] = [];
    for (const entry of info?.entries ?? []) {
      const key = `${entry.trustee}|${entry.allow}|${entry.rights}|${entry.inherited}|${entry.inheritOnly}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(entry);
    }
    // Explicit entries are the ones this dialog can change; keep them above
    // the inherited block so a folder with a long parent ACL stays usable.
    const inherited = (entry: AclEntryDto) => entry.inherited || entry.inheritOnly;
    return list.sort((a, b) => Number(inherited(a)) - Number(inherited(b)));
  }, [info]);
  const disabled = busy !== null || loading;

  return (
    <>
      <Modal.Header className="justify-start px-5 pb-0 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-black/[0.04] ring-1 ring-inset ring-black/[0.04] dark:bg-white/[0.06] dark:ring-white/[0.05]">
            <ShieldCheck size={20} className="text-mac-blue" />
          </span>
          <div className="min-w-0 flex-1">
            <Modal.Heading className="truncate text-left text-[14px] font-semibold leading-5 text-mac-text">
              权限
            </Modal.Heading>
            <p className="truncate text-[11.5px] text-mac-muted">{name}</p>
          </div>
          {info?.elevated && (
            <span className="shrink-0 rounded-full bg-mac-blue/10 px-2 py-0.5 text-[10.5px] text-mac-blue">
              管理员
            </span>
          )}
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        {loading && !info ? (
          <div className="grid h-[220px] place-items-center">
            <Spinner size="sm" />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {info && !info.elevated && (
              <div className="flex items-start gap-2 rounded-[8px] bg-[#fff6dd] px-3 py-2 text-[11.5px] leading-4 text-[#7a5a00] dark:bg-[#3a2f12] dark:text-[#e6c26a]">
                <span className="min-w-0 flex-1">
                  当前以普通权限运行。修改系统文件或他人的权限需要管理员权限。
                </span>
                {isNativeShellAvailable() && (
                  <button
                    type="button"
                    onClick={() => void relaunchElevated()}
                    className="shrink-0 rounded-[4px] px-1 font-medium text-mac-blue hover:underline"
                  >
                    以管理员重启
                  </button>
                )}
              </div>
            )}

            <div className="rounded-[8px] bg-black/[0.03] px-3 py-2 dark:bg-white/[0.04]">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] text-mac-muted">所有者</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-mac-text" title={info?.owner}>
                  {info?.owner || "—"}
                </span>
                <span
                  className="shrink-0"
                  title={info?.elevated ? undefined : "需要以管理员身份运行"}
                >
                  <Button
                    className={SECONDARY}
                    isDisabled={disabled || !info?.elevated}
                    onPress={() => void takeOwner()}
                  >
                    取得所有权
                  </Button>
                </span>
              </div>
              {info?.group &&
                info.group !== info.owner &&
                !info.group.endsWith("\\None") && (
                <div className="mt-1 flex items-center gap-2">
                  <span className="shrink-0 text-[11px] text-mac-muted">所属组</span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-mac-muted">
                    {info.group}
                  </span>
                </div>
              )}
              {isDirectory && (
                <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-mac-muted">
                  <input
                    type="checkbox"
                    checked={recursive}
                    onChange={(event) => setRecursive(event.target.checked)}
                    className="size-3 accent-[var(--color-mac-blue)]"
                  />
                  同时应用到子文件夹和文件
                </label>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center gap-2">
                <span className="text-[11px] font-medium text-mac-muted">权限条目</span>
                <span className="text-[10.5px] text-mac-muted/70">{entries.length} 项</span>
                <span className="flex-1" />
                <button
                  type="button"
                  title="重新读取"
                  onClick={() => void load()}
                  disabled={disabled}
                  className="grid size-5 place-items-center rounded-[4px] text-mac-muted transition-colors hover:bg-black/[0.06] disabled:opacity-40 dark:hover:bg-white/[0.08]"
                >
                  <RefreshCw size={11} />
                </button>
              </div>
              <div
                data-acl-list
                className="max-h-[220px] overflow-y-auto rounded-[8px] shadow-[0_0_0_1px_var(--color-mac-line)]"
              >
                {entries.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[11.5px] text-mac-muted">
                    没有显式权限条目
                  </p>
                ) : (
                  <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                    {entries.map((entry, index) => {
                      const inheritedLike = entry.inherited || entry.inheritOnly;
                      const previous = index > 0 ? entries[index - 1] : null;
                      const startsInherited =
                        inheritedLike &&
                        (!previous || (!previous.inherited && !previous.inheritOnly));
                      return (
                        <Fragment key={`${entry.trustee}-${entry.allow ? "a" : "d"}-${index}`}>
                          {startsInherited && (
                            <div className="bg-black/[0.03] px-2.5 py-1 text-[9.5px] text-mac-muted dark:bg-white/[0.04]">
                              继承的权限
                            </div>
                          )}
                          <div
                            data-acl-entry={entry.trustee}
                            className="flex items-center gap-2 px-2.5 py-1"
                          >
                        <span
                          className={
                            entry.allow
                              ? "grid size-4 shrink-0 place-items-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : "grid size-4 shrink-0 place-items-center rounded-full bg-red-500/12 text-red-600 dark:text-red-400"
                          }
                          title={entry.allow ? "允许" : "拒绝"}
                        >
                          {entry.allow ? <Check size={10} /> : <Ban size={10} />}
                        </span>
                        <span
                          className="min-w-0 flex-1 truncate text-[11.5px] text-mac-text"
                          title={entry.trustee}
                        >
                          {entry.trustee}
                        </span>
                        {(entry.inherited || entry.inheritOnly) && (
                          <span className="shrink-0 rounded-[3px] bg-black/[0.05] px-1 text-[9.5px] text-mac-muted dark:bg-white/[0.08]">
                            {entry.inheritOnly ? "仅子项" : "继承"}
                          </span>
                        )}
                        <span
                          className="w-[70px] shrink-0 text-right text-[11px] text-mac-muted"
                          title={`0x${entry.mask.toString(16).toUpperCase()}`}
                        >
                          {entry.rights}
                        </span>
                        <span className="w-[42px] shrink-0 text-right">
                          {!entry.inherited && !entry.inheritOnly ? (
                            pendingRemove === entry.trustee ? (
                              <span className="flex items-center justify-end gap-1 text-[10px]">
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => void remove(entry.trustee)}
                                  className="text-red-600 hover:underline dark:text-red-400"
                                >
                                  移除
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingRemove(null)}
                                  className="text-mac-muted hover:underline"
                                >
                                  取消
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                title="移除这条权限"
                                disabled={disabled}
                                onClick={() => setPendingRemove(entry.trustee)}
                                className="grid size-5 place-items-center rounded-[4px] text-mac-muted/70 transition-colors hover:bg-red-500/10 hover:text-red-600 disabled:opacity-40 dark:hover:text-red-400"
                              >
                                <Trash2 size={11} />
                              </button>
                            )
                          ) : null}
                        </span>
                      </div>
                    </Fragment>
                  );
                })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5 rounded-[8px] bg-black/[0.03] px-3 py-2 dark:bg-white/[0.04]">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] text-mac-muted">账户</span>
                <input
                  value={trustee}
                  onChange={(event) => setTrustee(event.target.value)}
                  placeholder="账户名，例如 Everyone"
                  className={INPUT}
                  spellCheck={false}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {info?.currentUser && (
                  <QuickAccount label="当前账户" onClick={() => setTrustee(info?.currentUser ?? "")} />
                )}
                <QuickAccount label="Everyone" onClick={() => setTrustee("Everyone")} />
                <QuickAccount label="Users" onClick={() => setTrustee("Users")} />
                <QuickAccount label="Administrators" onClick={() => setTrustee("Administrators")} />
              </div>
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] text-mac-muted">权限</span>
                <div className="flex flex-1 overflow-hidden rounded-[6px] shadow-[0_0_0_1px_var(--color-mac-line)]">
                  {RIGHTS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setRights(option.value)}
                      className={
                        "h-6 flex-1 text-[11px] transition-colors " +
                        (rights === option.value
                          ? "bg-mac-blue text-white"
                          : "bg-mac-surface text-mac-muted hover:bg-black/[0.04] dark:hover:bg-white/[0.08]")
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <Button
                  className={PRIMARY}
                  isDisabled={disabled || !trustee.trim()}
                  onPress={() => void grant()}
                >
                  添加
                </Button>
              </div>
            </div>

            {error && (
              <p className="rounded-[6px] bg-red-500/10 px-3 py-2 text-[11px] leading-4 text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>
        )}
      </Modal.Body>

      <Modal.Footer className={FOOTER}>
        {busy && <Spinner size="sm" className="mr-auto" />}
        {isNativeShellAvailable() && (
          <Button
            className={SECONDARY}
            onPress={() => {
              void showSystemProperties(path).catch((caught: unknown) =>
                setError(errorMessage(caught)),
              );
            }}
          >
            打开 Windows 属性…
          </Button>
        )}
        <Button className={PRIMARY} onPress={onClose}>
          关闭
        </Button>
      </Modal.Footer>
    </>
  );
}

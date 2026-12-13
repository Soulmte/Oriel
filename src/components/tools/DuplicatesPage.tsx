import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@heroui/react";
import { AlertTriangle, ExternalLink, FolderOpen, Search, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { api, errorMessage } from "../../lib/api";
import type { DuplicateGroupDto, DuplicateReportDto } from "../../lib/api";
import { formatBytes, formatDate } from "../../lib/format";
import { isArchivePath } from "../../lib/archivePath";
import { useExplorer } from "../../store/explorer";

function wasteOf(group: DuplicateGroupDto): number {
  return group.size * Math.max(0, group.files.length - 1);
}

export function DuplicatesPage() {
  const path = useExplorer((state) => state.path);
  const close = useExplorer((state) => state.closeDuplicates);
  const reveal = useExplorer((state) => state.reveal);
  const notify = useExplorer((state) => state.notify);

  const [root, setRoot] = useState(
    path && !isArchivePath(path) ? path : "",
  );
  const [report, setReport] = useState<DuplicateReportDto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Which copy stays in each group; defaults to the oldest file. */
  const [keepers, setKeepers] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmHashes, setConfirmHashes] = useState<string[] | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (confirmHashes && confirmHashes.length > 0) {
      confirmRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [confirmHashes]);

  const groups = report?.groups ?? [];
  const allSelected = groups.length > 0 && selected.size === groups.length;
  const totalWaste = groups.reduce((sum, group) => sum + wasteOf(group), 0);

  const keeperFor = (group: DuplicateGroupDto) =>
    keepers[group.hash] && group.files.some((file) => file.path === keepers[group.hash])
      ? keepers[group.hash]
      : group.files[0]?.path ?? "";

  const pending = useMemo(() => {
    const chosen = groups.filter((group) => selected.has(group.hash));
    let files = 0;
    let bytes = 0;
    for (const group of chosen) {
      const keep = keeperFor(group);
      files += group.files.filter((file) => file.path !== keep).length;
      bytes += wasteOf(group);
    }
    return { groups: chosen, files, bytes };
  }, [groups, selected, keepers]);

  const confirmGroups = useMemo(
    () =>
      confirmHashes
        ? groups.filter((group) => confirmHashes.includes(group.hash))
        : [],
    [confirmHashes, groups],
  );

  const confirmStats = useMemo(() => {
    let files = 0;
    let bytes = 0;
    for (const group of confirmGroups) {
      files += group.files.filter((file) => file.path !== keeperFor(group)).length;
      bytes += wasteOf(group);
    }
    return { files, bytes };
  }, [confirmGroups, keepers]);

  const scan = async () => {
    const target = root.trim();
    if (!target || scanning) return;
    setScanning(true);
    setError(null);
    setReport(null);
    setConfirmHashes(null);
    try {
      const result = await api.findDuplicates([target]);
      setReport(result);
      setKeepers(
        Object.fromEntries(
          result.groups.map((group) => [group.hash, group.files[0]?.path ?? ""]),
        ),
      );
      setSelected(new Set(result.groups.map((group) => group.hash)));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setScanning(false);
    }
  };

  const toggleGroup = (hash: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(groups.map((group) => group.hash)));
  };

  const removeGroups = async (chosen: DuplicateGroupDto[]) => {
    if (removing || chosen.length === 0) return;
    const paths: string[] = [];
    for (const group of chosen) {
      const keep = keeperFor(group);
      for (const file of group.files) {
        if (file.path !== keep) paths.push(file.path);
      }
    }
    if (paths.length === 0) return;

    setRemoving(true);
    setError(null);
    setConfirmHashes(null);
    try {
      const result = await api.remove(paths, false);
      if (result.deleted === paths.length) {
        const removed = new Set(paths);
        setReport((previous) =>
          previous
            ? {
                ...previous,
                groups: previous.groups
                  .map((group) => ({
                    ...group,
                    files: group.files.filter((file) => !removed.has(file.path)),
                  }))
                  .filter((group) => group.files.length > 1),
              }
            : previous,
        );
        const hashes = new Set(chosen.map((group) => group.hash));
        setSelected((previous) => {
          const next = new Set(previous);
          for (const hash of hashes) next.delete(hash);
          return next;
        });
        notify(`已移动 ${result.deleted} 个重复文件到回收站`);
      } else {
        notify(
          `已移动 ${result.deleted} 个文件，其余 ${paths.length - result.deleted} 个未能处理，正在重新扫描`,
        );
        await scan();
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-mac-canvas">
      <div className="mx-auto w-full max-w-[980px] px-8 pb-14 pt-7">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-mac-text">
              重复文件
            </h1>
            <p className="mt-1 text-[11.5px] leading-5 text-mac-muted">
              先按大小筛选，再计算 SHA-256；空文件不计入。每组默认保留最早的一份，可以逐组改选。
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="h-7 shrink-0 rounded-[6px] px-2.5 text-[12px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
          >
            返回文件
          </button>
        </header>

        <div className="flex items-center gap-2 rounded-[9px] border border-mac-line bg-mac-chrome p-2">
          <Search className="ml-1 size-4 shrink-0 text-mac-muted" />
          <input
            value={root}
            onChange={(event) => setRoot(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void scan();
              }
            }}
            aria-label="扫描位置"
            spellCheck={false}
            placeholder="要扫描的文件夹路径"
            className="h-7 min-w-0 flex-1 bg-transparent px-1 text-[12px] text-mac-text outline-none placeholder:text-mac-muted/60"
          />
          {path && !isArchivePath(path) && path !== root && (
            <button
              type="button"
              onClick={() => setRoot(path)}
              title={path}
              className="flex h-7 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-[11px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              <FolderOpen className="size-3.5" />
              当前文件夹
            </button>
          )}
          <button
            type="button"
            disabled={scanning || !root.trim()}
            onClick={() => void scan()}
            className="h-7 min-w-[76px] shrink-0 rounded-[6px] bg-mac-blue px-3 text-[12.5px] font-normal text-white transition-colors hover:bg-mac-blue/90 disabled:cursor-default disabled:opacity-40"
          >
            {scanning ? "扫描中…" : report ? "重新扫描" : "开始扫描"}
          </button>
        </div>

        {scanning && (
          <div className="mt-10 flex flex-col items-center gap-2 text-[12px] text-mac-muted">
            <Spinner size="sm" />
            正在枚举文件并计算哈希，大目录可能需要一会儿…
          </div>
        )}

        {error && (
          <div className="mt-8 flex items-start gap-2 rounded-[8px] border border-[#ff9f0a]/30 bg-[#ff9f0a]/10 px-4 py-3 text-[12px] leading-5 text-mac-text">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#ff9f0a]" />
            {error}
          </div>
        )}

        {report && !scanning && (
          <div className="mt-6">
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-mac-muted">
              <span>扫描 {report.scanned.toLocaleString()} 个文件</span>
              <span>大小相同的候选 {report.candidates.toLocaleString()} 个</span>
              <span>重复组 {groups.length}</span>
              {groups.length > 0 && (
                <span className="text-mac-text">可释放 {formatBytes(totalWaste)}</span>
              )}
              {report.truncated && (
                <span className="text-[#ff9f0a]">· 已达到扫描上限，结果可能不完整</span>
              )}
            </div>

            {groups.length === 0 ? (
              <div className="grid place-items-center rounded-[10px] border border-mac-line bg-mac-chrome py-16 text-center">
                <Search className="mb-3 size-8 text-mac-muted/40" />
                <p className="text-[13px] font-medium text-mac-text">
                  没有发现重复文件
                </p>
                <p className="mt-1 text-[11.5px] text-mac-muted">
                  换一个更大的文件夹再试试
                </p>
              </div>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[9px] border border-mac-line bg-mac-chrome px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-mac-text">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="size-3.5 accent-[var(--color-mac-blue)]"
                    />
                    {allSelected ? "取消全选" : "全选"}
                  </label>
                  <span className="text-[11px] text-mac-muted">
                    已选 {pending.groups.length} 组 · {pending.files} 个文件 ·{" "}
                    {formatBytes(pending.bytes)}
                  </span>
                  <span className="flex-1" />
                  <button
                    type="button"
                    disabled={pending.files === 0 || removing}
                    onClick={() => setConfirmHashes([...selected])}
                    className="flex h-7 items-center gap-1.5 rounded-[6px] bg-[#ff453a] px-2.5 text-[11.5px] font-medium text-white transition-opacity disabled:opacity-40"
                  >
                    <Trash2 className="size-3.5" />
                    清理已选…
                  </button>
                </div>

                {confirmGroups.length > 0 && confirmStats.files > 0 && (
                  <div
                    ref={confirmRef}
                    className="sticky top-0 z-20 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[9px] border border-[#ff453a]/35 bg-[#ffecec]/95 px-3 py-2 text-[11.5px] text-mac-text shadow-sm backdrop-blur-sm dark:bg-[#3a1f1f]/95"
                  >
                    <span className="min-w-0 flex-1">
                      将把 {confirmStats.files} 个文件移到回收站，预计释放{" "}
                      {formatBytes(confirmStats.bytes)}；每组保留你选中的一份。
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmHashes(null)}
                      className="h-7 rounded-[6px] px-2.5 text-[11.5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={removing}
                      onClick={() => void removeGroups(confirmGroups)}
                      className="h-7 rounded-[6px] bg-[#ff453a] px-2.5 text-[11.5px] font-medium text-white disabled:opacity-50"
                    >
                      移到回收站
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-3">
                  {groups.map((group) => {
                    const keep = keeperFor(group);
                    const wasted = wasteOf(group);
                    return (
                      <section
                        key={group.hash}
                        className={clsx(
                          "overflow-hidden rounded-[10px] border bg-mac-chrome transition-colors",
                          selected.has(group.hash)
                            ? "border-mac-blue/35"
                            : "border-mac-line",
                        )}
                      >
                        <div className="flex items-center gap-3 border-b border-mac-line px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={selected.has(group.hash)}
                            onChange={() => toggleGroup(group.hash)}
                            aria-label="选择这一组"
                            className="size-3.5 shrink-0 accent-[var(--color-mac-blue)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-mac-text">
                              {formatBytes(group.size)} × {group.files.length}
                            </div>
                            <div className="text-[10.5px] text-mac-muted">
                              可释放 {formatBytes(wasted)} · 默认保留最早的一份
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() => setConfirmHashes([group.hash])}
                            className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] text-[#ff453a] transition-colors hover:bg-[#ff453a]/10 disabled:opacity-40"
                          >
                            <Trash2 className="size-3.5" />
                            清理此组
                          </button>
                        </div>

                        <div className="divide-y divide-mac-line/60">
                          {group.files.map((file) => {
                            const isKeeper = file.path === keep;
                            return (
                              <label
                                key={file.path}
                                className={clsx(
                                  "flex cursor-pointer items-center gap-2 px-4 py-1.5 text-[11.5px] transition-colors",
                                  isKeeper
                                    ? "bg-mac-blue/[0.07]"
                                    : "hover:bg-black/[0.03] dark:hover:bg-white/[0.04]",
                                )}
                              >
                                <input
                                  type="radio"
                                  name={`keep-${group.hash}`}
                                  checked={isKeeper}
                                  onChange={() =>
                                    setKeepers((previous) => ({
                                      ...previous,
                                      [group.hash]: file.path,
                                    }))
                                  }
                                  aria-label={`保留 ${file.name}`}
                                  className="size-3.5 shrink-0 accent-[var(--color-mac-blue)]"
                                />
                                <span className="w-[38px] shrink-0 text-[10px] text-mac-muted">
                                  {isKeeper ? (
                                    <span className="rounded-[3px] bg-mac-blue/15 px-1 text-mac-blue">
                                      保留
                                    </span>
                                  ) : (
                                    "删除"
                                  )}
                                </span>
                                <span
                                  className="min-w-0 flex-1 text-mac-text"
                                  title={file.path}
                                >
                                  <span className="block truncate">{file.name}</span>
                                  <span className="block truncate text-[10px] text-mac-muted">
                                    {file.path}
                                  </span>
                                </span>
                                <span
                                  className="shrink-0 text-[10px] tabular-nums text-mac-muted"
                                  title={`修改于 ${formatDate(file.mtimeMs)}`}
                                >
                                  {formatDate(file.mtimeMs)}
                                </span>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    void reveal(file.path);
                                  }}
                                  aria-label="在资源管理器中显示"
                                  title="在资源管理器中显示"
                                  className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                                >
                                  <ExternalLink className="size-3.5" />
                                </button>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

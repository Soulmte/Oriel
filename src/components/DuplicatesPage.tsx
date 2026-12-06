import { useState } from "react";
import { Button, Spinner } from "@heroui/react";
import { AlertTriangle, ExternalLink, Search, Trash2 } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import type { DuplicateReportDto } from "../lib/api";
import { formatBytes } from "../lib/format";
import { isArchivePath } from "../lib/archivePath";
import { useExplorer } from "../store/explorer";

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
  const [error, setError] = useState<string | null>(null);

  const scan = async () => {
    const target = root.trim();
    if (!target || scanning) return;
    setScanning(true);
    setError(null);
    setReport(null);
    try {
      const result = await api.findDuplicates([target]);
      setReport(result);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setScanning(false);
    }
  };

  const removeDuplicates = async (paths: string[]) => {
    if (paths.length === 0) return;
    if (
      !window.confirm(
        `把 ${paths.length} 个重复文件移到回收站吗？每组会保留第一个文件。`,
      )
    ) {
      return;
    }
    try {
      await api.remove(paths, false);
      notify(`已移动 ${paths.length} 个重复文件到回收站`);
      await scan();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-mac-surface">
      <div className="mx-auto w-full max-w-[980px] px-8 pb-14 pt-7">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-mac-text">
              重复文件
            </h1>
            <p className="mt-1 text-[11.5px] leading-5 text-mac-muted">
              先按大小筛选，再计算 SHA-256；只扫描你指定的文件夹。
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
          <Button
            size="sm"
            variant="secondary"
            isDisabled={scanning || !root.trim()}
            onPress={() => void scan()}
          >
            {scanning ? "扫描中…" : "开始扫描"}
          </Button>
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
              <span>
                大小相同的候选 {report.candidates.toLocaleString()} 个
              </span>
              <span>重复组 {report.groups.length}</span>
              {report.truncated && (
                <span className="text-[#ff9f0a]">
                  · 已达到扫描上限，结果可能不完整
                </span>
              )}
            </div>

            {report.groups.length === 0 ? (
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
              <div className="flex flex-col gap-3">
                {report.groups.map((group) => {
                  const wasted = group.size * (group.files.length - 1);
                  return (
                    <section
                      key={group.hash}
                      className="overflow-hidden rounded-[10px] border border-mac-line bg-mac-chrome"
                    >
                      <div className="flex items-center gap-3 border-b border-mac-line px-4 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-mac-text">
                            {formatBytes(group.size)} × {group.files.length}
                          </div>
                          <div className="text-[10.5px] text-mac-muted">
                            可释放 {formatBytes(wasted)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void removeDuplicates(
                              group.files.slice(1).map((file) => file.path),
                            )
                          }
                          className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] text-[#ff453a] transition-colors hover:bg-[#ff453a]/10"
                        >
                          <Trash2 className="size-3.5" />
                          保留第一个，删除其余
                        </button>
                      </div>

                      <div className="divide-y divide-mac-line/60">
                        {group.files.map((file, index) => (
                          <div
                            key={file.path}
                            className="flex items-center gap-2 px-4 py-1.5 text-[11.5px]"
                          >
                            <span className="w-10 shrink-0 text-[10px] tabular-nums text-mac-muted">
                              {index === 0 ? "保留" : `#${index + 1}`}
                            </span>
                            <span
                              className="min-w-0 flex-1 truncate text-mac-text"
                              title={file.path}
                            >
                              {file.name}
                              <span className="ml-2 text-mac-muted">
                                {file.path}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => void reveal(file.path)}
                              aria-label="在资源管理器中显示"
                              title="在资源管理器中显示"
                              className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                            >
                              <ExternalLink className="size-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

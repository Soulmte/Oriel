import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FolderOpen } from "lucide-react";
import type { EntryDto } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import { archiveParent, parseArchivePath } from "../../lib/archivePath";
import { FileIcon } from "../../lib/fileIcons";
import { formatBytes } from "../../lib/format";
import { useExplorer } from "../../store/explorer";

const PAGE = 10;
const action = "shrink-0 whitespace-nowrap rounded-[5px] px-1.5 py-1 text-[11.5px] text-mac-blue hover:bg-mac-blue/10 focus-visible:ring-2 focus-visible:ring-mac-blue/50";

/** Archive drill-down stays local until the user explicitly opens the main browser. */
export function ContentsPreview({ root, archive }: { root: string; archive: boolean }) {
  const navigate = useExplorer(state => state.navigate);
  const openEntry = useExplorer(state => state.openEntry);
  const showHidden = useExplorer(state => state.showHidden);
  const [path, setPath] = useState(root);
  const [items, setItems] = useState<EntryDto[] | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const parent = archive && path !== root ? archiveParent(path) : null;
  const inner = archive ? parseArchivePath(path).inner : "";

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setFailure("");
    setLimit(PAGE);
    api.list(path, showHidden).then(result => {
      if (!cancelled) setItems(result.entries);
    }).catch(error => {
      if (!cancelled) setFailure(errorMessage(error));
    });
    return () => { cancelled = true; };
  }, [path, attempt, showHidden]);

  return (
    <section data-file-shortcuts-disabled className="mt-3 min-w-0 text-mac-text" aria-label={archive ? "归档内容" : "文件夹内容"}>
      <div className="mb-1 flex min-w-0 items-center gap-1 whitespace-nowrap">
        <h3 className="text-[12px] font-medium">{archive ? "归档内容" : "内容"}</h3>
        {items && <span className="min-w-0 truncate text-[11px] tabular-nums text-mac-muted">{items.length} 项</span>}
        {archive && (
          <button type="button" className={`${action} ml-auto flex items-center gap-1`} title="在主窗口浏览当前目录" onClick={() => void navigate(path)}>
            <FolderOpen size={13} />浏览
          </button>
        )}
      </div>
      <div className="overflow-hidden rounded-[8px] border border-mac-line bg-mac-surface">
        {parent && (
          <button type="button" onClick={() => setPath(parent)} title={`返回上级 · ${inner}`}
            className="flex w-full min-w-0 items-center gap-1.5 whitespace-nowrap border-b border-mac-line bg-mac-blue/5 px-2 py-1.5 text-left text-[11px] leading-[17px] text-mac-blue hover:bg-mac-blue/10">
            <span className="inline-flex shrink-0 items-center gap-0.5"><ChevronLeft size={13} />返回上级</span>
            <bdi className="min-w-0 flex-1 truncate text-right text-mac-muted">{inner}</bdi>
          </button>
        )}
        {failure ? (
          <div role="alert" className="break-words p-2 text-[12px] text-mac-muted">
            {failure}<button type="button" className={action} onClick={() => setAttempt(n => n + 1)}>重试</button>
          </div>
        ) : !items || items.length === 0 ? (
          <p role="status" className="p-2 text-center text-[12px] text-mac-muted">{items ? "没有可显示的项目" : "正在读取…"}</p>
        ) : (
          <div key={path} className="max-h-72 overflow-y-auto p-1">
            {items.slice(0, limit).map(item => {
              const folder = item.kind === "directory";
              const row = "flex w-full min-w-0 items-center gap-1.5 rounded-[5px] px-1.5 py-[3px] text-left text-[11px] leading-[17px]";
              const content = (
                <>
                  <FileIcon entry={item} size={15} />
                  <bdi className="min-w-0 flex-1 truncate">{item.name}</bdi>
                  {folder ? <ChevronRight size={13} className="shrink-0 text-mac-muted" /> : (
                    <span className="shrink-0 text-[11px] tabular-nums text-mac-muted">{formatBytes(item.size)}</span>
                  )}
                </>
              );
              if (archive && !folder) return <div key={item.path} title={item.name} className={row}>{content}</div>;
              return (
                <button key={item.path} type="button" title={item.name}
                  className={`${row} hover:bg-mac-blue/10 focus-visible:bg-mac-blue/10`}
                  onClick={() => archive ? setPath(item.path) : void openEntry(item)}>
                  {content}
                </button>
              );
            })}
            {items.length > limit && (
              <button type="button" className={`${action} w-full`} onClick={() => setLimit(n => n + PAGE)}>
                显示更多（剩余 {items.length - limit} 项）
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

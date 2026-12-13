import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { api } from "../../lib/api";
import {
  fitPptxStage,
  PPTX_MAX_BYTES,
  PPTX_RENDER_WIDTH,
  type PptxViewer,
} from "../../lib/pptxPreview";

const NAV_BUTTON =
  "grid size-6 place-items-center rounded-[6px] text-white/60 transition-colors " +
  "duration-100 hover:bg-white/[0.12] hover:text-white disabled:opacity-25 " +
  "disabled:hover:bg-transparent";

/** Renders one slide of a PowerPoint deck at a time, with paging controls. */
export function PptxPreview({
  path,
  size,
  className,
}: {
  path: string;
  size: number;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<PptxViewer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);

  const tooLarge = size > PPTX_MAX_BYTES;

  const fit = useCallback(() => {
    const scroll = scrollRef.current;
    const stage = stageRef.current;
    if (!scroll || !stage) return;
    fitPptxStage(scroll, stage, 18);
  }, []);

  useEffect(() => {
    const node = stageRef.current;
    viewerRef.current = null;
    setReady(false);
    setFailed(false);
    setLoading(!tooLarge);
    setPage(0);
    setCount(0);
    if (!node || tooLarge) {
      node?.replaceChildren();
      return;
    }

    let cancelled = false;
    node.replaceChildren();

    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(path));
        if (!response.ok) throw new Error("read failed");
        const buffer = await response.arrayBuffer();
        const { init } = await import("pptx-preview");
        if (cancelled || node !== stageRef.current) return;
        const viewer = init(node, { width: PPTX_RENDER_WIDTH });
        viewerRef.current = viewer;
        await viewer.load(buffer);
        if (cancelled || node !== stageRef.current) return;
        viewer.renderSingleSlide(0);
        setCount(viewer.slideCount);
        setPage(0);
        setReady(true);
        requestAnimationFrame(fit);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      node.replaceChildren();
    };
  }, [path, tooLarge, fit]);

  useEffect(() => {
    if (!ready) return;
    fit();
    const scroll = scrollRef.current;
    if (!scroll) return;
    const observer = new ResizeObserver(fit);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [ready, fit]);

  const step = (delta: number) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const next = Math.max(0, Math.min(count - 1, page + delta));
    viewer.renderSingleSlide(next);
    setPage(next);
    requestAnimationFrame(fit);
  };

  return (
    <div
      className={clsx(
        "relative h-full w-full overflow-hidden rounded-[8px] bg-[#ececef] text-left dark:bg-[#1b1b1e]",
        className,
      )}
    >
      <div
        ref={scrollRef}
        className="absolute inset-0 flex items-center justify-center overflow-hidden p-3"
      >
        <div ref={stageRef} className="pptx-stage" />
      </div>

      {!failed && (loading || !ready) && !tooLarge && (
        <div className="absolute inset-0 grid place-items-center bg-[#ececef]/85 text-[12px] text-[#6b6b70] dark:bg-[#1b1b1e]/85 dark:text-white/55">
          正在渲染演示文稿…
        </div>
      )}
      {tooLarge && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-[12px] leading-5 text-mac-muted">
          演示文稿超过 200 MB，已跳过预览
          <br />
          双击用默认应用打开
        </div>
      )}
      {failed && !tooLarge && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-[12px] leading-5 text-mac-muted">
          无法渲染这个演示文稿
          <br />
          双击用默认应用打开
        </div>
      )}

      {ready && count > 1 && (
        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-black/55 px-1.5 py-1 backdrop-blur-sm">
          <button
            type="button"
            aria-label="上一页幻灯片"
            disabled={page <= 0}
            onClick={() => step(-1)}
            className={NAV_BUTTON}
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <span className="min-w-[44px] text-center text-[10.5px] tabular-nums text-white/60">
            {page + 1} / {count}
          </span>
          <button
            type="button"
            aria-label="下一页幻灯片"
            disabled={page >= count - 1}
            onClick={() => step(1)}
            className={NAV_BUTTON}
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

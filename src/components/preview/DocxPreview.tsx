import { useCallback, useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { api } from "../../lib/api";

/**
 * Page-for-page Word rendering shared by the gallery stage. The inspector and
 * Quick Look keep their own compact versions; this one simply fills its box.
 */
export function DocxPreview({
  path,
  className,
}: {
  path: string;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    let cancelled = false;
    node.replaceChildren();
    setReady(false);
    setFailed(false);
    setLoading(true);

    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(path));
        if (!response.ok) throw new Error("read failed");
        const blob = await response.blob();
        const { renderAsync } = await import("docx-preview");
        if (cancelled) return;
        await renderAsync(blob, node, undefined, {
          className: "docx",
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          renderHeaders: true,
          renderFooters: true,
          useBase64URL: true,
        });
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      node.replaceChildren();
    };
  }, [path]);

  const fit = useCallback(() => {
    const scroll = scrollRef.current;
    const stage = stageRef.current;
    if (!scroll || !stage) return;
    const wrapper = stage.querySelector<HTMLElement>(".docx-wrapper");
    if (!wrapper) return;
    wrapper.style.zoom = "1";
    const natural = wrapper.scrollWidth || wrapper.offsetWidth;
    if (!natural) return;
    const zoom = Math.max(
      0.15,
      Math.min(1.7, (scroll.clientWidth - 24) / natural),
    );
    wrapper.style.zoom = String(zoom);
  }, []);

  useEffect(() => {
    if (!ready) return;
    fit();
    const scroll = scrollRef.current;
    if (!scroll) return;
    const observer = new ResizeObserver(fit);
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [ready, fit]);

  return (
    <div
      className={clsx(
        "relative h-full w-full overflow-hidden rounded-[8px] bg-[#e9e9ec] text-left",
        className,
      )}
    >
      <div ref={scrollRef} className="absolute inset-0 overflow-auto p-3">
        <div ref={stageRef} className="docx-stage" />
      </div>
      {!failed && (loading || !ready) && (
        <div className="absolute inset-0 grid place-items-center bg-[#e9e9ec]/80 text-[12px] text-[#6b6b70]">
          正在渲染 Word 文档…
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-[12px] leading-5 text-[#6b6b70]">
          无法渲染这个 Word 文档
          <br />
          双击用默认应用打开
        </div>
      )}
    </div>
  );
}

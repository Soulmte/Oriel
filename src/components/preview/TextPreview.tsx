import { useEffect, useMemo, useState } from "react";
import type { PreviewResponse } from "@oriel/shared";
import { clsx } from "clsx";
import { api } from "../../lib/api";
import { Markdown } from "../../lib/markdown";
import {
  renderTokens,
  syntaxLanguage,
  tokenizeCode,
} from "../../lib/codeHighlight";
import { MARKDOWN_EXTS, MAX_PREVIEW_CHARS } from "../../lib/previewFormats";

/** Text, Markdown and source files shown in the gallery stage. */
export function TextPreview({
  path,
  className,
}: {
  path: string;
  className?: string;
}) {
  const [text, setText] = useState<PreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setText(null);
    setFailed(false);
    setLoading(true);
    void api
      .preview(path)
      .then((response) => {
        if (!cancelled) setText(response);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const content = text?.content ?? "";
  const shown = content.slice(0, MAX_PREVIEW_CHARS);
  const markdown = Boolean(
    text?.ext && MARKDOWN_EXTS.has(text.ext.toLowerCase()),
  );
  const tokens = useMemo(() => {
    if (!text?.content || markdown) return null;
    return tokenizeCode(shown, syntaxLanguage(text.ext, text.name));
  }, [text, shown, markdown]);

  if (loading) {
    return (
      <div className="grid h-full w-full place-items-center text-[12px] text-mac-muted">
        正在读取内容…
      </div>
    );
  }

  if (failed || !text || text.content === null) {
    return (
      <div className="grid h-full w-full place-items-center px-6 text-center text-[12px] leading-5 text-mac-muted">
        没有可预览的文本内容
        <br />
        双击用默认应用打开
      </div>
    );
  }

  if (markdown) {
    return (
      <div
        className={clsx(
          "h-full w-full select-text overflow-auto rounded-[8px] border border-mac-line bg-mac-surface px-6 py-5 text-left shadow-sm",
          className,
        )}
      >
        <div className="text-[13px] leading-7 text-mac-text">
          <Markdown text={shown} />
        </div>
        {content.length > MAX_PREVIEW_CHARS && (
          <p className="mt-3 text-[10.5px] text-mac-muted">
            仅显示前 {MAX_PREVIEW_CHARS.toLocaleString("zh-CN")} 个字符
          </p>
        )}
      </div>
    );
  }

  const lineCount = shown.split("\n").length;
  const gutter = Array.from({ length: lineCount }, (_, index) => index + 1).join(
    "\n",
  );

  return (
    <div
      className={clsx(
        "ql-code h-full w-full select-text overflow-hidden rounded-[8px] border border-white/[0.06] bg-[#212124] shadow-sm",
        className,
      )}
    >
      <div className="h-full overflow-auto">
        <div className="flex w-max min-w-full items-stretch">
          <pre
            aria-hidden="true"
            className="sticky left-0 z-10 shrink-0 select-none border-r border-white/[0.07] bg-[#26262a] px-3 py-4 text-right font-mono text-[12px] leading-6 text-white/25"
            style={{ minWidth: `${String(lineCount).length + 2}ch` }}
          >
            {gutter}
          </pre>
          <pre className="shrink-0 px-4 py-4 font-mono text-[12px] leading-6 text-white/90">
            {tokens ? renderTokens(tokens) : shown}
          </pre>
        </div>
      </div>
      {content.length > MAX_PREVIEW_CHARS && (
        <div className="border-t border-white/[0.07] bg-[#1d1d1f] px-3 py-1 text-[10px] text-white/45">
          仅显示前 {MAX_PREVIEW_CHARS.toLocaleString("zh-CN")} 个字符
        </div>
      )}
    </div>
  );
}

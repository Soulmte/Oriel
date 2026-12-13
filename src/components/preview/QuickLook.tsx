import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EntryDto, FileInfoDto, PreviewResponse } from "@oriel/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SFFolderFill, SFXmark } from "sf-symbols-lib/dualtone";
import { useExplorer } from "../../store/explorer";
import { FileIcon } from "../../lib/fileIcons";
import { api } from "../../lib/api";
import {
  isArchivePath,
  isBrowsableArchive,
} from "../../lib/archivePath";
import {
  fileKindLabel,
  formatBytes,
  sortEntriesCached,
} from "../../lib/format";
import { renderTokens, syntaxLanguage, tokenizeCode } from "../../lib/codeHighlight";
import { Markdown } from "../../lib/markdown";
import { filterEntriesByTags } from "../../lib/tags";
import {
  ALPHA_IMAGE_EXTENSIONS,
  AUDIO_EXTENSIONS,
  BINARY_EXTENSIONS,
  DOCX_EXTS,
  IMAGE_EXTENSIONS,
  MARKDOWN_EXTS,
  MAX_PREVIEW_CHARS,
  OFFICE_TEXT_EXTS,
  PPTX_EXTS,
  SPREADSHEET_EXTS,
  VIDEO_EXTENSIONS,
} from "../../lib/previewFormats";
import { fitPptxStage, PPTX_MAX_BYTES, PPTX_RENDER_WIDTH, type PptxViewer } from "../../lib/pptxPreview";
import { SpreadsheetPreview } from "./SpreadsheetPreview";

function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const NAV_BUTTON =
  "grid size-6 place-items-center rounded-[6px] text-white/60 transition-colors " +
  "duration-100 hover:bg-white/[0.12] hover:text-white disabled:opacity-25 " +
  "disabled:hover:bg-transparent";

/**
 * Finder-style Quick Look: Space on a selection opens a centred overlay instead
 * of resizing the layout. Arrows walk the listing (the selection follows, so
 * closing returns to the item on screen), Space/Esc/background dismiss it.
 */
export function QuickLook() {
  const open = useExplorer((state) => state.quickLookOpen);
  const setOpen = useExplorer((state) => state.setQuickLookOpen);
  const selected = useExplorer((state) => state.selected);
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const query = useExplorer((state) => state.query);
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);
  const tagAssignments = useExplorer((state) => state.tagAssignments);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const tagResults = useExplorer((state) => state.tagResults);
  const route = useExplorer((state) => state.route);
  const layout = useExplorer((state) => state.layout);
  const shellIcons = useExplorer((state) => state.shellIcons);
  const openEntry = useExplorer((state) => state.openEntry);
  const selectOnly = useExplorer((state) => state.selectOnly);

  const sorted = useMemo(() => {
    const source = query.trim()
      ? results ?? []
      : tagFilter.length > 0
        ? tagResults ?? []
        : entries;
    const filtered = filterEntriesByTags(
      source,
      tagAssignments,
      tagFilter,
    );
    return sortEntriesCached(filtered, sortKey, sortDir, foldersFirst);
  }, [
    entries,
    results,
    query,
    tagResults,
    sortKey,
    sortDir,
    foldersFirst,
    tagAssignments,
    tagFilter,
  ]);

  const resolved = useMemo<EntryDto | null>(() => {
    if (selected.length === 0) return null;
    const last = selected[selected.length - 1];
    return sorted.find((item) => item.path === last) ?? null;
  }, [selected, sorted]);

  // The listing is refreshed in the background (watcher patches, re-sorting).
  // A single refresh that momentarily drops the row must not dismiss the
  // overlay, so the last good entry is kept until the overlay closes.
  const heldRef = useRef<EntryDto | null>(null);
  if (resolved) heldRef.current = resolved;
  if (!open) heldRef.current = null;

  const entry = resolved ?? heldRef.current;
  const active = open && Boolean(entry);

  const [info, setInfo] = useState<FileInfoDto | null>(null);
  const [text, setText] = useState<PreviewResponse | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [docxLoading, setDocxLoading] = useState(false);
  const [docxReady, setDocxReady] = useState(false);
  const [docxFailed, setDocxFailed] = useState(false);
  const [pptxLoading, setPptxLoading] = useState(false);
  const [pptxReady, setPptxReady] = useState(false);
  const [pptxFailed, setPptxFailed] = useState(false);
  const [pptxPage, setPptxPage] = useState(0);
  const [pptxCount, setPptxCount] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [previewIcon, setPreviewIcon] = useState<string | null>(null);
  const docxScrollRef = useRef<HTMLDivElement | null>(null);
  const docxStageRef = useRef<HTMLDivElement | null>(null);
  const pptxScrollRef = useRef<HTMLDivElement | null>(null);
  const pptxStageRef = useRef<HTMLDivElement | null>(null);
  const pptxViewerRef = useRef<PptxViewer | null>(null);

  const entryPath = entry?.path ?? "";
  const entryExt = entry?.ext ?? "";
  const isDirectory = entry?.kind === "directory";
  const isDocx = DOCX_EXTS.has(entryExt);
  const isPptx = PPTX_EXTS.has(entryExt);
  const isSpreadsheet = SPREADSHEET_EXTS.has(entryExt);
  const pptxTooLarge = isPptx && (entry?.size ?? 0) > PPTX_MAX_BYTES;
  const isVideo = VIDEO_EXTENSIONS.has(entryExt);
  const isAudio = AUDIO_EXTENSIONS.has(entryExt);
  const isPdf = entryExt === "pdf";
  const isSvg = entryExt === "svg";
  const isImage = IMAGE_EXTENSIONS.has(entryExt);
  const skipText =
    !entry ||
    isDirectory ||
    isPptx ||
    isSpreadsheet ||
    BINARY_EXTENSIONS.has(entryExt);
  const archiveNode = isArchivePath(entryPath);
  const archiveFile =
    Boolean(entry) && !isDirectory && !archiveNode && isBrowsableArchive(entryExt);
  const listable = isDirectory || archiveFile;
  const shellIcon = entry ? shellIcons[entry.path] : undefined;

  // The listing is no longer the thing on screen (navigated away, split view,
  // tab switched): the overlay has nothing left to preview.
  useEffect(() => {
    if (open && (!entry || route !== "files" || layout !== "1")) setOpen(false);
  }, [open, entry, route, layout, setOpen]);

  useEffect(() => {
    setMediaFailed(false);
    setImageFailed(false);
    setDuration(null);
  }, [entryPath, entryExt]);

  useEffect(() => {
    setPreviewIcon(null);
    if (!active || !entryPath || !shellIcon) return;
    let cancelled = false;
    api
      .icons([entryPath], 256)
      .then((result) => {
        if (!cancelled) setPreviewIcon(result.icons[entryPath] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [active, entryPath, shellIcon]);

  useEffect(() => {
    setInfo(null);
    if (!active || !entryPath) return;
    let cancelled = false;
    api
      .info(entryPath)
      .then((response) => {
        if (!cancelled) setInfo(response);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [active, entryPath]);

  useEffect(() => {
    setText(null);
    if (!active || !entryPath || skipText) {
      setTextLoading(false);
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    api
      .preview(entryPath)
      .then((response) => {
        if (!cancelled) setText(response);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setTextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, entryPath, skipText]);

  useEffect(() => {
    setDocxReady(false);
    setDocxFailed(false);
    const node = docxStageRef.current;
    if (!active || !entryPath || !isDocx || !node) {
      setDocxLoading(false);
      node?.replaceChildren();
      return;
    }
    let cancelled = false;
    node.replaceChildren();
    setDocxLoading(true);
    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(entryPath));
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
        if (cancelled || node !== docxStageRef.current) return;
        setDocxReady(true);
      } catch {
        if (!cancelled) setDocxFailed(true);
      } finally {
        if (!cancelled) setDocxLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      node.replaceChildren();
    };
  }, [active, entryPath, isDocx]);

  /** Shrink the rendered page to the overlay width; the document keeps its ratio. */
  const fitDocx = useCallback(() => {
    const scroll = docxScrollRef.current;
    const stage = docxStageRef.current;
    if (!scroll || !stage) return;
    const wrapper = stage.querySelector<HTMLElement>(".docx-wrapper");
    if (!wrapper) return;
    wrapper.style.zoom = "1";
    const natural = wrapper.scrollWidth || wrapper.offsetWidth;
    if (!natural) return;
    const available = scroll.clientWidth - 24;
    const zoom = Math.max(0.2, Math.min(1.6, available / natural));
    wrapper.style.zoom = String(zoom);
  }, []);

  useEffect(() => {
    if (!docxReady) return;
    fitDocx();
    const scroll = docxScrollRef.current;
    if (!scroll) return;
    const observer = new ResizeObserver(() => fitDocx());
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [docxReady, fitDocx]);

  // Presentations render slide-by-slide: the deck is parsed once with `load`,
  // then only the current page is painted, so a huge deck still opens fast.
  useEffect(() => {
    setPptxReady(false);
    setPptxFailed(false);
    setPptxPage(0);
    setPptxCount(0);
    pptxViewerRef.current = null;
    const node = pptxStageRef.current;
    if (!active || !entryPath || !isPptx || pptxTooLarge || !node) {
      setPptxLoading(false);
      node?.replaceChildren();
      return;
    }
    let cancelled = false;
    node.replaceChildren();
    setPptxLoading(true);
    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(entryPath));
        if (!response.ok) throw new Error("read failed");
        const buffer = await response.arrayBuffer();
        const { init } = await import("pptx-preview");
        if (cancelled || node !== pptxStageRef.current) return;
        const viewer = init(node, { width: PPTX_RENDER_WIDTH });
        pptxViewerRef.current = viewer;
        await viewer.load(buffer);
        if (cancelled || node !== pptxStageRef.current) return;
        viewer.renderSingleSlide(0);
        setPptxCount(viewer.slideCount);
        setPptxPage(0);
        setPptxReady(true);
        requestAnimationFrame(() => {
          const scroll = pptxScrollRef.current;
          if (scroll && node === pptxStageRef.current) {
            fitPptxStage(scroll, node);
          }
        });
      } catch {
        if (!cancelled) setPptxFailed(true);
      } finally {
        if (!cancelled) setPptxLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      pptxViewerRef.current?.destroy();
      pptxViewerRef.current = null;
      node.replaceChildren();
    };
  }, [active, entryPath, isPptx, pptxTooLarge]);

  useEffect(() => {
    if (!pptxReady) return;
    const scroll = pptxScrollRef.current;
    const stage = pptxStageRef.current;
    if (!scroll || !stage) return;
    fitPptxStage(scroll, stage);
    const observer = new ResizeObserver(() => fitPptxStage(scroll, stage));
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [pptxReady]);

  const stepPptx = useCallback((delta: number) => {
    const viewer = pptxViewerRef.current;
    if (!viewer) return;
    const last = Math.max(0, viewer.slideCount - 1);
    const next = Math.min(Math.max(viewer.currentIndex + delta, 0), last);
    if (next === viewer.currentIndex) return;
    viewer.renderSingleSlide(next);
    setPptxPage(next);
  }, []);

  const openedAtRef = useRef(0);
  const close = useCallback(() => {
    // A stray second key event (key auto-repeat, IME) right after opening used
    // to dismiss the overlay before it could be read.
    if (performance.now() - openedAtRef.current < 220) return;
    setOpen(false);
  }, [setOpen]);
  useEffect(() => {
    if (active) openedAtRef.current = performance.now();
  }, [active]);

  const index = entry ? sorted.findIndex((item) => item.path === entry.path) : -1;
  const canPrev = index > 0;
  const canNext = index >= 0 && index < sorted.length - 1;
  const step = useCallback(
    (delta: number) => {
      const next = sorted[index + delta];
      if (next) selectOnly(next.path);
    },
    [sorted, index, selectOnly],
  );

  // Capture-phase listener: while the overlay is up it owns Space, Escape and
  // the arrows, so the listing behind it does not also react (and start its own
  // type-ahead selection).
  useEffect(() => {
    if (!active) return;
    const handler = (event: KeyboardEvent) => {
      const state = useExplorer.getState();
      if (state.dialog || state.contextMenu) return;
      const target = event.target;
      const element = target instanceof Element ? target : null;
      if (element?.closest("input, textarea, select, [contenteditable='true']")) return;
      // An IME treats Space as a composition key; leave those events alone.
      if (event.isComposing || event.keyCode === 229) return;

      const handled = () => {
        event.preventDefault();
        event.stopPropagation();
      };

      if (event.code === "Space" || event.key === " " || event.key === "Escape") {
        // Swallow auto-repeat: holding Space must not close what it just opened.
        handled();
        if (!event.repeat) close();
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        handled();
        step(-1);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        handled();
        step(1);
        return;
      }
      if (event.key === "Enter") {
        handled();
        if (entry) {
          close();
          void openEntry(entry);
        }
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [active, close, step, entry, openEntry]);

  const previewText = text?.content ?? "";
  const shownText = previewText.slice(0, MAX_PREVIEW_CHARS);

  const isMarkdown = Boolean(text?.ext && MARKDOWN_EXTS.has(text.ext.toLowerCase()));
  const isOfficeText = Boolean(text?.ext && OFFICE_TEXT_EXTS.has(text.ext.toLowerCase()));
  /** Code previews get a grammar when Prism has one; otherwise plain text. */
  const codeTokens = useMemo(() => {
    if (!text || text.content === null || isMarkdown || isOfficeText) return null;
    return tokenizeCode(shownText, syntaxLanguage(text.ext, text.name));
  }, [text, shownText, isMarkdown, isOfficeText]);

  const svgFrame = useMemo(() => {
    if (!isSvg) return null;
    const source = previewText;
    const view = /viewBox\s*=\s*["']([^"']+)["']/i.exec(source)?.[1];
    const root = /<svg\b[^>]*>/i.exec(source)?.[0] ?? "";
    const widthAttr = /(?:^|\s)width\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)?.[1];
    const heightAttr = /(?:^|\s)height\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)?.[1];

    let ratioWidth = 4;
    let ratioHeight = 3;
    if (view) {
      const parts = view.split(/[\s,]+/).map(Number);
      if (parts.length === 4 && (parts[2] ?? 0) > 0 && (parts[3] ?? 0) > 0) {
        ratioWidth = parts[2] as number;
        ratioHeight = parts[3] as number;
      }
    } else if (widthAttr && heightAttr) {
      ratioWidth = Number(widthAttr);
      ratioHeight = Number(heightAttr);
    }
    if (!(ratioWidth > 0) || !(ratioHeight > 0)) {
      ratioWidth = 4;
      ratioHeight = 3;
    }

    const available = Math.max(240, Math.min(920, Math.round(window.innerWidth * 0.8)));
    const maxHeight = Math.max(240, Math.round(window.innerHeight * 0.62));
    const naturalWidth = widthAttr ? Number(widthAttr) : 0;
    let frameWidth = naturalWidth > 0 && naturalWidth < available ? naturalWidth : available;
    let frameHeight = frameWidth * (ratioHeight / ratioWidth);
    if (frameHeight > maxHeight) {
      frameHeight = maxHeight;
      frameWidth = frameHeight * (ratioWidth / ratioHeight);
    }
    return { width: Math.round(frameWidth), height: Math.round(frameHeight) };
  }, [isSvg, previewText]);

  if (!active || !entry) return null;

  const previewShellIcon = previewIcon ?? shellIcon;
  const imageUrl = api.mediaUrl(entry.path);
  const mediaUrl = isVideo || isAudio || isSvg ? imageUrl : null;
  const pdfUrl = isPdf ? imageUrl : null;

  const checkerboard = entryExt ? ALPHA_IMAGE_EXTENSIONS.has(entryExt) : false;
  const imageStyle = checkerboard
    ? {
        backgroundImage:
          "repeating-conic-gradient(rgba(255,255,255,0.07) 0% 25%, transparent 0% 50%)",
        backgroundSize: "16px 16px",
      }
    : undefined;

  const position = index >= 0 ? `${index + 1} / ${sorted.length}` : "";

  const meta = isDirectory
    ? fileKindLabel(entry)
    : `${fileKindLabel(entry)} · ${formatBytes(entry.size)}`;

  const facts: string[] = [];
  if (info?.image) {
    facts.push(`${info.image.width} × ${info.image.height}`);
  }
  if (duration !== null && Number.isFinite(duration)) facts.push(formatDuration(duration));
  if (info?.pdf?.pages) facts.push(`${info.pdf.pages} 页`);
  if (pptxCount > 0) facts.push(`${pptxCount} 页`);
  if (text?.truncated || previewText.length > MAX_PREVIEW_CHARS) {
    facts.push(`仅显示前 ${MAX_PREVIEW_CHARS.toLocaleString("zh-CN")} 个字符`);
  }

  const body = (() => {
    if (isPdf && pdfUrl && !mediaFailed) {
      return (
        <iframe
          key={pdfUrl}
          src={pdfUrl}
          title={entry.name}
          onError={() => setMediaFailed(true)}
          className="h-[70vh] w-[min(880px,86vw)] rounded-[8px] border-0 bg-white"
        />
      );
    }
    if (isVideo && mediaUrl && !mediaFailed) {
      return (
        <video
          key={mediaUrl}
          src={mediaUrl}
          controls
          preload="metadata"
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onError={() => setMediaFailed(true)}
          className="max-h-[70vh] max-w-full rounded-[8px] bg-black"
        />
      );
    }
    if (isAudio && mediaUrl && !mediaFailed) {
      return (
        <div className="flex w-[380px] max-w-full flex-col items-center gap-5 px-6 py-8">
          <FileIcon entry={entry} size={84} shellIcon={previewShellIcon} />
          <audio
            src={mediaUrl}
            controls
            autoPlay
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onError={() => setMediaFailed(true)}
            className="w-full"
          />
        </div>
      );
    }
    if (isSvg && mediaUrl && svgFrame && !imageFailed) {
      return (
        <img
          key={mediaUrl}
          src={mediaUrl}
          alt=""
          width={svgFrame.width}
          height={svgFrame.height}
          draggable={false}
          onError={() => setImageFailed(true)}
          className="max-h-[70vh] max-w-full rounded-[8px] object-contain"
          style={{ width: svgFrame.width, height: svgFrame.height, ...imageStyle }}
        />
      );
    }
    if (!isDirectory && isImage && !imageFailed) {
      return (
        <img
          key={imageUrl}
          src={imageUrl}
          alt=""
          draggable={false}
          onError={() => setImageFailed(true)}
          className="max-h-[70vh] max-w-full rounded-[8px] object-contain"
          style={imageStyle}
        />
      );
    }
    if (isDocx && !docxFailed) {
      return (
        <div className="relative h-[70vh] w-[min(860px,86vw)] overflow-hidden rounded-[8px] bg-[#e9e9ec] text-left">
          <div ref={docxScrollRef} className="absolute inset-0 overflow-auto p-3">
            <div ref={docxStageRef} className="docx-stage" />
          </div>
          {(docxLoading || !docxReady) && (
            <div className="absolute inset-0 grid place-items-center bg-[#e9e9ec]/85 text-[12px] text-[#6b6b70]">
              正在渲染 Word 文档…
            </div>
          )}
        </div>
      );
    }
    if (pptxTooLarge) {
      return (
        <div className="flex flex-col items-center gap-3 px-10 py-8">
          <FileIcon entry={entry} size={104} shellIcon={previewShellIcon} />
          <span className="text-[12px] text-white/50">
            演示文稿超过 200 MB，已跳过预览 · 按 Enter 用默认应用打开
          </span>
        </div>
      );
    }
    if (isPptx && !pptxFailed) {
      return (
        <div className="relative h-[70vh] w-[min(880px,86vw)] overflow-hidden rounded-[8px] bg-[#141416] text-left">
          <div
            ref={pptxScrollRef}
            className="absolute inset-0 flex items-center justify-center overflow-hidden p-3"
          >
            <div ref={pptxStageRef} className="pptx-stage" />
          </div>
          {(pptxLoading || !pptxReady) && (
            <div className="absolute inset-0 grid place-items-center bg-[#141416]/85 text-[12px] text-white/55">
              正在渲染演示文稿…
            </div>
          )}
          {pptxReady && pptxCount > 1 && (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-black/55 px-1.5 py-1 backdrop-blur-sm">
              <button
                type="button"
                aria-label="上一页幻灯片"
                disabled={pptxPage <= 0}
                onClick={() => stepPptx(-1)}
                className={NAV_BUTTON}
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="min-w-[44px] text-center text-[10.5px] tabular-nums text-white/60">
                {pptxPage + 1} / {pptxCount}
              </span>
              <button
                type="button"
                aria-label="下一页幻灯片"
                disabled={pptxPage >= pptxCount - 1}
                onClick={() => stepPptx(1)}
                className={NAV_BUTTON}
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      );
    }
    if (isPptx) {
      return (
        <div className="flex flex-col items-center gap-3 px-10 py-8">
          <FileIcon entry={entry} size={104} shellIcon={previewShellIcon} />
          <span className="text-[12px] text-white/50">
            无法渲染这个演示文稿 · 按 Enter 用默认应用打开
          </span>
        </div>
      );
    }
    if (isSpreadsheet) {
      return (
        <div className="h-[70vh] w-[min(980px,88vw)] overflow-hidden rounded-[8px] bg-mac-surface text-left shadow-[0_24px_80px_rgba(0,0,0,0.45)]">
          <SpreadsheetPreview path={entry.path} size={entry.size} />
        </div>
      );
    }
    if (textLoading) {
      return (
        <div className="grid h-[220px] w-[420px] max-w-full place-items-center rounded-[8px] bg-white/[0.06] text-[12px] text-white/55">
          正在读取内容…
        </div>
      );
    }
    if (text && text.content !== null) {
      if (isMarkdown) {
        return (
          <div className="max-h-[70vh] w-[min(820px,86vw)] select-text overflow-auto rounded-[8px] bg-white/[0.06] px-6 py-5 text-left">
            <div className="quicklook-markdown text-[13px] leading-7 text-white/90">
              <Markdown text={shownText} />
            </div>
          </div>
        );
      }

      if (isOfficeText) {
        return (
          <div className="max-h-[70vh] w-[min(820px,86vw)] select-text overflow-auto rounded-[8px] bg-white/[0.06] px-6 py-5 text-left">
            <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-7 text-white/90">
              {shownText}
            </pre>
          </div>
        );
      }

      const lineCount = shownText.split("\n").length;
      const gutter = Array.from({ length: lineCount }, (_, index) => index + 1).join("\n");

      return (
        <div className="ql-code max-h-[70vh] w-[min(920px,90vw)] select-text overflow-hidden rounded-[8px] border border-white/[0.06] bg-[#212124]">
          <div className="max-h-[70vh] overflow-auto">
            <div className="flex w-max min-w-full items-stretch">
              <pre
                aria-hidden="true"
                className="sticky left-0 z-10 shrink-0 select-none border-r border-white/[0.07] bg-[#26262a] px-3 py-4 text-right font-mono text-[12px] leading-6 text-white/25"
                style={{ minWidth: `${String(lineCount).length + 2}ch` }}
              >
                {gutter}
              </pre>
              <pre className="shrink-0 px-4 py-4 font-mono text-[12px] leading-6 text-white/90">
                {codeTokens ? renderTokens(codeTokens) : shownText}
              </pre>
            </div>
          </div>
        </div>
      );
    }
    if (listable) {
      return (
        <div className="flex flex-col items-center gap-3 px-10 py-8">
          {isDirectory ? (
            <SFFolderFill size={104} className="text-[var(--folder-tint)]" />
          ) : (
            <FileIcon entry={entry} size={104} shellIcon={previewShellIcon} />
          )}
          <span className="text-[12px] text-white/55">
            {isDirectory ? "文件夹" : "压缩包"} · 按 Enter 打开
          </span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-4 px-10 py-8">
        <FileIcon entry={entry} size={104} shellIcon={previewShellIcon} />
        <span className="text-[12px] text-white/50">
          没有可预览的内容 · 按 Enter 用默认应用打开
        </span>
      </div>
    );
  })();

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[90] flex select-none items-center justify-center bg-black/30 p-6 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`快速预览 ${entry.name}`}
        onMouseDown={(event) => event.stopPropagation()}
        className="quicklook-surface animate-quicklook-in flex max-h-full w-fit min-w-[min(340px,88vw)] max-w-[min(1180px,94vw)] flex-col overflow-hidden rounded-[14px] border border-white/[0.12] bg-[#1d1d1f]/95 text-[#f5f5f7] shadow-[0_28px_90px_rgba(0,0,0,0.6)]"
      >
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-white/[0.09] pl-3.5 pr-2">
          <FileIcon entry={entry} size={16} shellIcon={previewShellIcon} />
          <span className="min-w-0 truncate text-[12.5px] font-medium">{entry.name}</span>
          <span className="shrink-0 text-[10.5px] text-white/40">{meta}</span>
          <span className="flex-1" />
          <button
            type="button"
            aria-label="关闭预览"
            title="关闭预览 · 空格"
            onClick={close}
            className={NAV_BUTTON}
          >
            <SFXmark size={11} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
          {body}
        </div>

        <footer className="flex h-9 shrink-0 items-center gap-3 border-t border-white/[0.09] px-3.5">
          <span className="min-w-0 truncate text-[10.5px] text-white/40">
            {facts.join(" · ")}
          </span>
          <span className="flex-1" />
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="上一个"
              title="上一个 · ←"
              disabled={!canPrev}
              onClick={() => step(-1)}
              className={NAV_BUTTON}
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <span className="min-w-[52px] text-center text-[10.5px] tabular-nums text-white/45">
              {position}
            </span>
            <button
              type="button"
              aria-label="下一个"
              title="下一个 · →"
              disabled={!canNext}
              onClick={() => step(1)}
              className={NAV_BUTTON}
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
          <span className="hidden text-[10.5px] text-white/30 sm:inline">
            空格 关闭 · ← → 切换
          </span>
        </footer>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EntryDto, FileInfoDto, PreviewResponse } from "@oriel/shared";
import { clsx } from "clsx";
import {
  SFArrowDownRightAndArrowUpLeft,
  SFArrowUpLeftAndArrowDownRight,
  SFChevronLeft,
  SFChevronRight,
  SFEye,
  SFFolderFill,
  SFXmark,
} from "sf-symbols-lib/dualtone";
import { PathRow } from "../chrome/PathRow";
import { useExplorer } from "../../store/explorer";
import { FileIcon } from "../../lib/fileIcons";
import { thumbnailFor } from "../../lib/thumbnails";
import { FolderIcon } from "../files/FolderIcon";
import { api } from "../../lib/api";
import { buildArchivePath, isArchivePath, isBrowsableArchive } from "../../lib/archivePath";
import {
  fileKindLabel,
  formatAgo,
  formatBytes,
  formatDate,
  parentPath,
} from "../../lib/format";
import { Markdown } from "../../lib/markdown";
import { renderTokens, syntaxLanguage, tokenizeCode } from "../../lib/codeHighlight";
import {
  ALPHA_IMAGE_EXTENSIONS,
  ANIMATED_IMAGE_EXTENSIONS,
  AUDIO_EXTENSIONS,
  BINARY_EXTENSIONS,
  DOCX_EXTS,
  MARKDOWN_EXTS,
  MAX_PREVIEW_CHARS,
  OFFICE_TEXT_EXTS,
  PPTX_EXTS,
  SPREADSHEET_EXTS,
  VIDEO_EXTENSIONS,
} from "../../lib/previewFormats";
import { fitPptxStage, PPTX_MAX_BYTES, PPTX_RENDER_WIDTH, type PptxViewer } from "../../lib/pptxPreview";
import { tagsForPath } from "../../lib/tags";
import { SpreadsheetPreview } from "./SpreadsheetPreview";

/** Entries listed under 内容 / 归档内容. */
const CHILD_LIMIT = 10;
/** Icons shown in the multi-selection collage. */
const MULTI_ICON_LIMIT = 6;
/** Rows listed under 选中的项目. */
const MULTI_ROW_LIMIT = 12;
const ROW_BUTTON =
  "flex w-full items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-left text-[11.5px] text-mac-text " +
  "transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]";
const MIN_WIDTH = 220;
const MAX_WIDTH = 560;
const WIDTH_KEY = "oriel:pref-preview-width";

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

function readWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampWidth(raw) : 300;
  } catch {
    return 300;
  }
}

/**
 * Rejects when a document renderer stops making progress. The preview then
 * shows its failure state instead of spinning forever.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error("render timeout")), ms);
    }),
  ]);
}

/** The tags shared by every selected path, with a click-to-edit row. */
function TagInfoRow({ paths }: { paths: string[] }) {
  const definitions = useExplorer((state) => state.tagDefinitions);
  const assignments = useExplorer((state) => state.tagAssignments);
  const common = definitions.filter(
    (tag) =>
      paths.length > 0 &&
      paths.every((path) =>
        tagsForPath(assignments, path).includes(tag.id),
      ),
  );

  return (
    <div className="flex items-start gap-3 py-1.5">
      <span className="shrink-0 pt-px text-[11px] text-mac-muted">标签</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1 text-right text-[11px]">
        {common.length === 0 ? (
          <span className="text-mac-muted">无</span>
        ) : (
          common.map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full bg-black/[0.055] px-1.5 py-0.5 dark:bg-white/[0.09]"
            >
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: tag.color }}
              />
              <span className="max-w-[120px] truncate text-mac-text/85">
                {tag.name}
              </span>
            </span>
          ))
        )}
      </div>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function InfoRow({
  label,
  value,
  mono,
  title,
}: {
  label: string;
  value: string;
  mono?: boolean;
  title?: string;
}) {
  return (
    <div className="flex items-start gap-2 py-1.5">
      <span className="shrink-0 pt-0.5 text-[11px] text-mac-muted">{label}</span>
      <span
        className={clsx(
          "min-w-0 flex-1 select-text break-words text-right text-[12px] text-mac-text",
          mono && "font-mono text-[11px]",
        )}
        title={title ?? value}
      >
        {value}
      </span>
    </div>
  );
}

/** Section heading shared by 内容, 归档内容 and 选中的项目. */
function SectionTitle({ label, hint }: { label: string; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline gap-1">
      <span className="text-[11px] font-medium text-mac-muted">{label}</span>
      {hint && (
        <span className="text-[10.5px] text-mac-muted/70">{hint}</span>
      )}
    </div>
  );
}

/**
 * Right-edge inspector: a compact preview plus metadata, folder contents and
 * multi-selection totals. Space still opens the larger Quick Look overlay, so
 * the same item can be inspected in place or blown up on demand.
 */
export function PreviewPanel() {
  const open = useExplorer((state) => state.previewOpen);
  const selected = useExplorer((state) => state.selected);
  const entries = useExplorer((state) => state.entries);
  const results = useExplorer((state) => state.results);
  const tagResults = useExplorer((state) => state.tagResults);
  const tagFilter = useExplorer((state) => state.tagFilter);
  const query = useExplorer((state) => state.query);
  const platform = useExplorer((state) => state.system?.platform ?? "win32");
  const setPreviewOpen = useExplorer((state) => state.setPreviewOpen);
  const setQuickLookOpen = useExplorer((state) => state.setQuickLookOpen);
  const openEntry = useExplorer((state) => state.openEntry);
  const navigate = useExplorer((state) => state.navigate);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const shellIcons = useExplorer((state) => state.shellIcons);
  const requestFolderSizes = useExplorer((state) => state.requestFolderSizes);

  const [width, setWidth] = useState(readWidth);
  const wide = width >= 500;
  const toggleWide = useCallback(() => {
    const next = clampWidth(wide ? 300 : MAX_WIDTH);
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // Persisting is best effort.
    }
  }, [wide]);
  const layoutEpoch = useExplorer((state) => state.layoutEpoch);
  const widthRef = useRef(width);
  widthRef.current = width;
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const [info, setInfo] = useState<FileInfoDto | null>(null);
  const [children, setChildren] = useState<EntryDto[] | null>(null);
  const [childCount, setChildCount] = useState(0);
  /** 256 px shell icon for the header; the listing only caches 64 px. */
  const [previewIcon, setPreviewIcon] = useState<string | null>(null);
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
  const [pptxThumbFailed, setPptxThumbFailed] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const docxScrollRef = useRef<HTMLDivElement | null>(null);
  const docxStageRef = useRef<HTMLDivElement | null>(null);
  const pptxScrollRef = useRef<HTMLDivElement | null>(null);
  const pptxStageRef = useRef<HTMLDivElement | null>(null);
  const pptxViewerRef = useRef<PptxViewer | null>(null);

  const sourceEntries = useMemo(
    () =>
      query.trim() && results
        ? results
        : tagFilter.length > 0
          ? tagResults ?? []
          : entries,
    [entries, results, query, tagFilter, tagResults],
  );

  const selectedEntries = useMemo(() => {
    if (selected.length <= 1) return [];
    const byPath = new Map<string, EntryDto>();
    for (const item of sourceEntries) byPath.set(item.path, item);
    return selected
      .map((path) => byPath.get(path))
      .filter((item): item is EntryDto => Boolean(item));
  }, [selected, sourceEntries]);

  const entry = useMemo<EntryDto | null>(() => {
    if (selected.length === 0) return null;
    const last = selected[selected.length - 1];
    return sourceEntries.find((item) => item.path === last) ?? null;
  }, [selected, sourceEntries]);

  const isMulti = selected.length > 1;

  const entryPath = entry?.path ?? "";
  const shellIcon = entry ? shellIcons[entry.path] : undefined;
  const entryExt = entry?.ext ?? "";
  const isDirectory = entry?.kind === "directory";
  const isDocx = DOCX_EXTS.has(entryExt);
  const isPptx = PPTX_EXTS.has(entryExt);
  const isSpreadsheet = SPREADSHEET_EXTS.has(entryExt);
  const pptxTooLarge = isPptx && (entry?.size ?? 0) > PPTX_MAX_BYTES;
  // The shell renders slide 1 for PowerPoint files, so the panel can show the
  // first slide instantly instead of a spinner while the full deck parses.
  const pptxThumb =
    entry && isPptx
      ? api.thumbnailUrl(entry.path, entry.mtimeMs, 640)
      : undefined;
  const showPptxThumb = Boolean(pptxThumb) && !pptxThumbFailed;
  const isVideo = VIDEO_EXTENSIONS.has(entryExt);
  const isAudio = AUDIO_EXTENSIONS.has(entryExt);
  // WebView2 ships the Chromium PDF viewer, so a PDF only needs a URL.
  const isPdf = entryExt === "pdf";
  // SVG is rendered by the browser itself, no rasterising needed.
  const isSvg = entryExt === "svg";
  const skipText =
    !entry ||
    isDirectory ||
    isPptx ||
    isSpreadsheet ||
    BINARY_EXTENSIONS.has(entryExt);

  const dirSize = useExplorer((state) =>
    entryPath ? state.folderSizes[entryPath] : undefined,
  );

  /** Viewing an entry that lives inside an archive virtual path. */
  const archiveNode = isArchivePath(entryPath);
  /** A real archive file selected in the listing. */
  const archiveFile =
    Boolean(entry) && !isDirectory && !archiveNode && isBrowsableArchive(entryExt);
  /** Both of these can be listed, but their children may not open like real files. */
  const virtualTree = archiveNode || archiveFile;
  const listable = isDirectory || archiveFile;

  // The listing caches 64 px shell icons; request 256 px for the one item on
  // screen so executable artwork stays sharp in the header.
  useEffect(() => {
    setPreviewIcon(null);
    if (!open || !entryPath || !shellIcon) return;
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
  }, [open, entryPath, shellIcon]);

  // "重置布局" in the settings bumps this counter.
  useEffect(() => {
    if (layoutEpoch === 0) return;
    setWidth(clampWidth(300));
    try {
      localStorage.setItem(WIDTH_KEY, "300");
    } catch {
      // Ignore.
    }
  }, [layoutEpoch]);

  useEffect(() => {
    setInfo(null);
    if (!open || !entryPath) return;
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
  }, [open, entryPath]);

  // Recursive folder size comes from the shared cache so the list view and the
  // panel never walk the same folder twice.
  useEffect(() => {
    if (open && entryPath && isDirectory) requestFolderSizes([entryPath]);
  }, [open, entryPath, isDirectory, requestFolderSizes]);

  // A folder's first few entries (or an archive's), so the panel shows what is
  // inside instead of just an icon. A real .zip has to be addressed through its
  // archive:// virtual root; the raw file path lists the file itself.
  useEffect(() => {
    setChildren(null);
    setChildCount(0);
    if (!open || !entryPath || !listable) return;
    let cancelled = false;
    api
      .list(archiveFile ? buildArchivePath(entryPath, "") : entryPath, false)
      .then((response) => {
        if (cancelled) return;
        setChildCount(response.entries.length);
        setChildren(response.entries.slice(0, CHILD_LIMIT));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, entryPath, listable, archiveFile]);

  // Reset per-selection view state.
  useEffect(() => {
    setMediaFailed(false);
    setImageFailed(false);
    setDuration(null);
  }, [entryPath, entryExt]);

  // Text preview.
  useEffect(() => {
    setText(null);
    if (!open || !entryPath || skipText) {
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
  }, [open, entryPath, skipText]);

  // Word documents render page-for-page with their own layout; docx-preview is
  // imported lazily so the bundle stays small.
  useEffect(() => {
    setDocxReady(false);
    setDocxFailed(false);
    const node = docxStageRef.current;
    if (!open || !entryPath || !isDocx || !node) {
      setDocxLoading(false);
      node?.replaceChildren();
      return;
    }
    let cancelled = false;
    // A fresh holder per run: docx-preview cannot be cancelled, and React
    // StrictMode runs effects twice in dev - the abandoned run must not keep
    // mutating the DOM the live run is rendering into.
    const holder = document.createElement("div");
    node.replaceChildren(holder);
    setDocxLoading(true);
    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(entryPath));
        if (!response.ok) throw new Error("read failed");
        const blob = await response.blob();
        const { renderAsync } = await import("docx-preview");
        if (cancelled) return;
        await withTimeout(
          renderAsync(blob, holder, undefined, {
            className: "docx",
            inWrapper: true,
            breakPages: true,
            ignoreLastRenderedPageBreak: true,
            renderHeaders: true,
            renderFooters: true,
            useBase64URL: true,
          }),
          20_000,
        );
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
      holder.remove();
    };
  }, [open, entryPath, isDocx]);

  /** Shrink the rendered page to the panel width; the document keeps its ratio. */
  const fitDocx = useCallback(() => {
    const scroll = docxScrollRef.current;
    const stage = docxStageRef.current;
    if (!scroll || !stage) return;
    const wrapper = stage.querySelector<HTMLElement>(".docx-wrapper");
    if (!wrapper) return;
    wrapper.style.zoom = "1";
    const natural = wrapper.scrollWidth || wrapper.offsetWidth;
    if (!natural) return;
    const available = scroll.clientWidth - 8;
    const zoom = Math.max(0.2, Math.min(1.3, available / natural));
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

  // Presentations are parsed once and painted one page at a time; see QuickLook.
  useEffect(() => {
    setPptxReady(false);
    setPptxFailed(false);
    setPptxPage(0);
    setPptxCount(0);
    setPptxThumbFailed(false);
    pptxViewerRef.current = null;
    const node = pptxStageRef.current;
    if (!open || !entryPath || !isPptx || pptxTooLarge || !node) {
      setPptxLoading(false);
      node?.replaceChildren();
      return;
    }
    let cancelled = false;
    // Same holder trick as Word: an abandoned StrictMode run renders into a
    // detached element instead of the live stage.
    const holder = document.createElement("div");
    node.replaceChildren(holder);
    setPptxLoading(true);
    void (async () => {
      try {
        const response = await fetch(api.mediaUrl(entryPath));
        if (!response.ok) throw new Error("read failed");
        const buffer = await response.arrayBuffer();
        const { init } = await import("pptx-preview");
        if (cancelled || node !== pptxStageRef.current) return;
        const viewer = init(holder, { width: PPTX_RENDER_WIDTH });
        pptxViewerRef.current = viewer;
        await withTimeout(viewer.load(buffer), 20_000);
        if (cancelled || node !== pptxStageRef.current) return;
        viewer.renderSingleSlide(0);
        setPptxCount(viewer.slideCount);
        setPptxPage(0);
        setPptxReady(true);
        requestAnimationFrame(() => {
          const scroll = pptxScrollRef.current;
          if (scroll && node === pptxStageRef.current) {
            fitPptxStage(scroll, node, 16);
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
      holder.remove();
    };
  }, [open, entryPath, isPptx, pptxTooLarge]);

  useEffect(() => {
    if (!pptxReady) return;
    const scroll = pptxScrollRef.current;
    const stage = pptxStageRef.current;
    if (!scroll || !stage) return;
    fitPptxStage(scroll, stage, 16);
    const observer = new ResizeObserver(() => fitPptxStage(scroll, stage, 16));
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

  const startDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragRef.current = { startX: event.clientX, startWidth: width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [width]);

  const moveDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setWidth(clampWidth(drag.startWidth - (event.clientX - drag.startX)));
  }, []);

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    try {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
    } catch {
      // Persisting is best effort.
    }
  }, []);

  const displayText = useMemo(() => {
    const ext = text?.ext?.toLowerCase() ?? "";
    const content = (text?.content ?? "").slice(0, MAX_PREVIEW_CHARS);
    if (ext === "json" || ext === "jsonc") {
      try {
        return JSON.stringify(JSON.parse(content), null, 2);
      } catch {
        // Truncated or commented JSON: show it as it is.
        return content;
      }
    }
    return content;
  }, [text]);

  /** Same Prism grammars Quick Look uses, so the panel and the overlay agree. */
  const codeTokens = useMemo(() => {
    if (!text) return null;
    const ext = text.ext.toLowerCase();
    if (MARKDOWN_EXTS.has(ext) || OFFICE_TEXT_EXTS.has(ext)) return null;
    return tokenizeCode(displayText, syntaxLanguage(ext, text.name));
  }, [text, displayText]);

  if (!open) return null;

  const previewShellIcon = previewIcon ?? shellIcon;

  const thumbnail = entry ? thumbnailFor(entry, 512) : undefined;
  // GIF/APNG/animated WebP must load the original file: the server thumbnail is
  // a single still frame, which is why the preview looked frozen.
  const animatedUrl =
    entry && ANIMATED_IMAGE_EXTENSIONS.has(entryExt)
      ? api.mediaUrl(entry.path)
      : null;
  const imageSource = animatedUrl ?? thumbnail;
  const mediaUrl =
    entry && (isVideo || isAudio || isSvg) ? api.mediaUrl(entry.path) : null;
  const pdfUrl = entry && isPdf ? api.mediaUrl(entry.path) : null;

  const isMarkdown = Boolean(text?.ext && MARKDOWN_EXTS.has(text.ext.toLowerCase()));
  const isOfficeText = Boolean(text?.ext && OFFICE_TEXT_EXTS.has(text.ext.toLowerCase()));
  /** Code-ish previews keep a monospace face; prose and office text do not. */
  const textIsCode = !isMarkdown && !isOfficeText;
  const previewText = text?.content ?? "";
  const shownText = previewText.slice(0, MAX_PREVIEW_CHARS);

  /**
   * An SVG that declares `width="100%" height="100%"` has no intrinsic size, so
   * an <img> lays it out at 0×0. Derive a box from the viewBox (or an absolute
   * width/height) and let it shrink to the panel width.
   */
  const svgFrame = (() => {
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

    const available = Math.max(120, width - 32);
    const naturalWidth = widthAttr ? Number(widthAttr) : 0;
    let frameWidth =
      naturalWidth > 0 && naturalWidth < available ? naturalWidth : available;
    let frameHeight = frameWidth * (ratioHeight / ratioWidth);
    if (frameHeight > 240) {
      frameHeight = 240;
      frameWidth = frameHeight * (ratioWidth / ratioHeight);
    }
    return { width: Math.round(frameWidth), height: Math.round(frameHeight) };
  })();

  const checkerboard = entryExt ? ALPHA_IMAGE_EXTENSIONS.has(entryExt) : false;
  const imageStyle = checkerboard
    ? {
        backgroundImage:
          "repeating-conic-gradient(rgba(0,0,0,0.05) 0% 25%, transparent 0% 50%)",
        backgroundSize: "14px 14px",
      }
    : undefined;

  const sizeLabel = (() => {
    if (!entry) return "—";
    if (!isDirectory) return formatBytes(entry.size);
    if (archiveNode) return "—";
    if (dirSize) {
      return `${formatBytes(dirSize.size)}${dirSize.partial ? "＋" : ""}`;
    }
    return "正在计算…";
  })();

  const subtitle = entry
    ? `${fileKindLabel(entry)}${entry.mtimeMs ? ` · ${formatAgo(entry.mtimeMs)}` : ""}`
    : "";

  const totals = (() => {
    let files = 0;
    let dirs = 0;
    let bytes = 0;
    for (const item of selectedEntries) {
      if (item.kind === "directory") dirs += 1;
      else {
        files += 1;
        bytes += item.size;
      }
    }
    return { files, dirs, bytes, missing: selected.length - selectedEntries.length };
  })();

  const sharedParent = (() => {
    if (selected.length === 0) return null;
    const parents = new Set(
      selected.map((path) => parentPath(path, platform) ?? ""),
    );
    return parents.size === 1 ? [...parents][0] || null : null;
  })();

  const childAction = (child: EntryDto): (() => void) | null => {
    if (virtualTree) {
      // Navigating inside an archive only works for folders; files there are
      // opened by browsing, not by a virtual path the shell cannot see.
      return child.kind === "directory" ? () => void navigate(child.path) : null;
    }
    return () => void openEntry(child);
  };

  return (
    <aside
      className="relative flex shrink-0 flex-col border-l border-mac-line bg-mac-chrome/50"
      style={{ width }}
      aria-label="信息"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整信息面板宽度"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="absolute -left-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize"
      />

      <div className="flex h-8 shrink-0 items-center border-b border-mac-line pl-3 pr-2">
        <span className="text-[11.5px] font-medium text-mac-text/70">信息</span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={wide ? "还原信息面板" : "展开信息面板"}
          title={wide ? "还原宽度" : "展开宽度"}
          onClick={toggleWide}
          className="grid size-6 place-items-center rounded-[6px] text-mac-text/55 transition-colors duration-100 hover:bg-black/[0.07] hover:text-mac-text dark:hover:bg-white/[0.1]"
        >
          {wide ? (
            <SFArrowDownRightAndArrowUpLeft size={11} />
          ) : (
            <SFArrowUpLeftAndArrowDownRight size={11} />
          )}
        </button>
        <button
          type="button"
          aria-label="关闭信息"
          onClick={() => setPreviewOpen(false)}
          className="grid size-6 place-items-center rounded-[6px] text-mac-text/55 transition-colors duration-100 hover:bg-black/[0.07] hover:text-mac-text dark:hover:bg-white/[0.1]"
        >
          <SFXmark size={11} />
        </button>
      </div>

      {isMulti ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-4 pb-2 pt-4">
            <div className="grid min-h-[110px] place-items-center">
              {selectedEntries.length > 0 ? (
                <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
                  {selectedEntries.slice(0, MULTI_ICON_LIMIT).map((item) => (
                    <FileIcon
                      key={item.path}
                      entry={item}
                      size={44}
                      shellIcon={shellIcons[item.path]}
                    />
                  ))}
                </div>
              ) : (
                <SFFolderFill size={72} className="text-[var(--folder-tint)]" />
              )}
            </div>
            <div className="mt-2 text-center text-[13px] font-medium leading-5 text-mac-text">
              {selected.length} 个项目
            </div>
            <div className="mt-0.5 text-center text-[11px] text-mac-muted">
              {totals.files} 个文件 · {totals.dirs} 个文件夹
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-mac-line px-4 py-3">
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              <InfoRow
                label="总计"
                value={`${formatBytes(totals.bytes)}${totals.dirs > 0 ? " · 不含文件夹" : ""}`}
                title="只累加文件大小，文件夹未递归计算"
              />
              <PathRow
                value={sharedParent ?? "多个位置"}
                copyText={sharedParent ?? selected.join("\n")}
                copiedHint={
                  sharedParent ? "已复制路径" : `已复制 ${selected.length} 个路径`
                }
              />
              {totals.missing > 0 && (
                <InfoRow
                  label="说明"
                  value={`${totals.missing} 项不在当前列表中，未计入统计`}
                />
              )}
              <TagInfoRow paths={selected} />
            </div>

            <div className="mt-3">
              <SectionTitle
                label="选中的项目"
                hint={`共 ${selected.length} 项`}
              />
              <div className="flex flex-col gap-0.5">
                {selectedEntries.slice(0, MULTI_ROW_LIMIT).map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => selectOnly(item.path)}
                    title={`只选中 ${item.name}`}
                    className={ROW_BUTTON}
                  >
                    <FileIcon
                      entry={item}
                      size={14}
                      shellIcon={shellIcons[item.path]}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.kind === "file" && (
                      <span className="shrink-0 text-[10.5px] text-mac-muted">
                        {formatBytes(item.size)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {selected.length > MULTI_ROW_LIMIT && (
                <p className="mt-1 px-1 text-[10.5px] text-mac-muted">
                  …以及另外 {selected.length - MULTI_ROW_LIMIT} 项
                </p>
              )}
            </div>
          </div>
        </div>
      ) : !entry ? (
        <div className="grid flex-1 place-items-center px-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <SFEye size={22} className="text-mac-muted" />
            <p className="text-[12px] leading-5 text-mac-muted">
              选择一个项目查看信息
            </p>
            <p className="text-[11px] leading-5 text-mac-muted/70">
              按空格快速预览图片、视频、PDF、文本与压缩包
            </p>
            <p className="text-[10.5px] text-mac-muted/60">
              Ctrl+Y 也可预览 · 拖动左侧边缘调整宽度
            </p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 px-4 pb-3 pt-4">
            <div className="grid min-h-[110px] place-items-center">
              {isPdf && pdfUrl && !mediaFailed ? (
                <iframe
                  key={pdfUrl}
                  src={pdfUrl}
                  title={entry.name}
                  onError={() => setMediaFailed(true)}
                  className="h-[200px] w-full rounded-md border border-mac-line bg-white"
                />
              ) : isVideo && mediaUrl && !mediaFailed ? (
                <video
                  src={mediaUrl}
                  controls
                  preload="metadata"
                  onLoadedMetadata={(event) =>
                    setDuration(event.currentTarget.duration)
                  }
                  onError={() => setMediaFailed(true)}
                  className="max-h-[200px] w-full rounded-md bg-black/40"
                />
              ) : isAudio && mediaUrl && !mediaFailed ? (
                <div className="flex w-full flex-col items-center gap-3">
                  <FileIcon entry={entry} size={56} shellIcon={previewShellIcon} />
                  <audio
                    src={mediaUrl}
                    controls
                    preload="metadata"
                    onLoadedMetadata={(event) =>
                      setDuration(event.currentTarget.duration)
                    }
                    onError={() => setMediaFailed(true)}
                    className="w-full"
                  />
                </div>
              ) : isSvg && mediaUrl && svgFrame && !imageFailed ? (
                <button
                  type="button"
                  title="双击用默认应用打开"
                  onDoubleClick={() => void openEntry(entry)}
                  className="grid max-w-full place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50"
                >
                  <img
                    src={mediaUrl}
                    alt=""
                    width={svgFrame.width}
                    height={svgFrame.height}
                    draggable={false}
                    onError={() => setImageFailed(true)}
                    className="max-w-full rounded-md object-contain"
                    style={{
                      width: svgFrame.width,
                      height: svgFrame.height,
                      ...imageStyle,
                    }}
                  />
                </button>
              ) : imageSource && !imageFailed && !isDocx && !isPptx && skipText ? (
                <button
                  type="button"
                  title="双击用默认应用打开"
                  onDoubleClick={() => void openEntry(entry)}
                  className="grid max-w-full place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-mac-blue/50"
                >
                  <img
                    src={imageSource}
                    alt=""
                    draggable={false}
                    onError={() => setImageFailed(true)}
                    className="max-h-[200px] w-auto max-w-full rounded-md object-contain"
                    style={imageStyle}
                  />
                </button>
              ) : isDocx ? (
                <div className="relative h-[200px] w-full overflow-hidden rounded-md border border-mac-line bg-[#e9e9ec] text-left shadow-sm">
                  <div ref={docxScrollRef} className="absolute inset-0 overflow-auto p-2">
                    <div ref={docxStageRef} className="docx-stage" />
                  </div>
                  {docxFailed ? (
                    <div className="absolute inset-0 grid place-items-center bg-[#e9e9ec]/90 px-6 text-center text-[11.5px] leading-5 text-[#6b6b70]">
                      无法渲染这个 Word 文档
                      <br />
                      双击用默认应用打开
                    </div>
                  ) : (
                    (docxLoading || !docxReady) && (
                      <div className="absolute inset-0 grid place-items-center bg-[#e9e9ec]/80 text-[11.5px] text-[#6b6b70]">
                        正在渲染 Word 文档…
                      </div>
                    )
                  )}
                </div>
              ) : pptxTooLarge ? (
                <div className="relative h-[200px] w-full overflow-hidden rounded-md border border-mac-line bg-[#ececef] shadow-sm dark:bg-[#1b1b1e]">
                  {showPptxThumb ? (
                    <img
                      src={pptxThumb}
                      alt=""
                      className="absolute inset-0 h-full w-full object-contain p-2"
                      onError={() => setPptxThumbFailed(true)}
                    />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center">
                      <FileIcon entry={entry} size={44} />
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-1 text-center text-[10px] text-mac-muted">
                    文件超过 200 MB，仅显示首页
                  </div>
                </div>
              ) : isPptx ? (
                <div className="relative h-[200px] w-full overflow-hidden rounded-md border border-mac-line bg-[#ececef] text-left shadow-sm dark:bg-[#1b1b1e]">
                  <div
                    ref={pptxScrollRef}
                    className="absolute inset-0 flex items-center justify-center overflow-hidden p-2"
                  >
                    <div ref={pptxStageRef} className="pptx-stage" />
                  </div>
                  {showPptxThumb && !pptxReady && (
                    <img
                      src={pptxThumb}
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain p-2"
                      onError={() => setPptxThumbFailed(true)}
                    />
                  )}
                  {pptxFailed ? (
                    showPptxThumb ? (
                      <div className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[10px] text-mac-muted">
                        无法完整渲染，仅显示首页
                      </div>
                    ) : (
                      <div className="absolute inset-0 grid place-items-center bg-[#ececef]/90 px-6 text-center text-[11.5px] leading-5 text-mac-muted dark:bg-[#1b1b1e]/90">
                        无法渲染这个演示文稿
                        <br />
                        双击用默认应用打开
                      </div>
                    )
                  ) : (
                    (pptxLoading || !pptxReady) &&
                    !showPptxThumb && (
                      <div className="absolute inset-0 grid place-items-center bg-[#ececef]/85 text-[11.5px] text-mac-muted dark:bg-[#1b1b1e]/85">
                        正在渲染演示文稿…
                      </div>
                    )
                  )}
                  {pptxReady && pptxCount > 1 && (
                    <div className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-mac-line bg-mac-surface/90 px-1 py-0.5 shadow-sm backdrop-blur-sm">
                      <button
                        type="button"
                        aria-label="上一页幻灯片"
                        disabled={pptxPage <= 0}
                        onClick={() => stepPptx(-1)}
                        className="grid size-5 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] disabled:opacity-30 dark:hover:bg-white/[0.08]"
                      >
                        <SFChevronLeft size={9} />
                      </button>
                      <span className="min-w-[34px] text-center text-[10px] tabular-nums text-mac-muted">
                        {pptxPage + 1} / {pptxCount}
                      </span>
                      <button
                        type="button"
                        aria-label="下一页幻灯片"
                        disabled={pptxPage >= pptxCount - 1}
                        onClick={() => stepPptx(1)}
                        className="grid size-5 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] disabled:opacity-30 dark:hover:bg-white/[0.08]"
                      >
                        <SFChevronRight size={9} />
                      </button>
                    </div>
                  )}
                </div>
              ) : isSpreadsheet && entry ? (
                <div className="h-[200px] w-full overflow-hidden rounded-md border border-mac-line bg-mac-surface shadow-sm">
                  <SpreadsheetPreview
                    path={entry.path}
                    size={entry.size}
                    compact
                  />
                </div>
              ) : textLoading ? (
                <div className="flex h-[160px] w-full items-center justify-center rounded-md border border-mac-line bg-white/60 text-[11.5px] text-mac-muted dark:bg-white/[0.04]">
                  正在读取内容…
                </div>
              ) : previewText ? (
                <div className="max-h-[200px] w-full select-text overflow-auto rounded-md border border-mac-line bg-mac-surface px-3.5 py-3 text-left shadow-sm">
                  {isMarkdown ? (
                    <div className="text-[11.5px] leading-6 text-mac-text">
                      <Markdown text={shownText} />
                    </div>
                  ) : (
                    <pre
                      className={clsx(
                        "info-code whitespace-pre-wrap break-words text-mac-text",
                        textIsCode
                          ? "font-mono text-[11px] leading-5"
                          : "font-sans text-[11.5px] leading-6",
                      )}
                    >
                      {codeTokens ? renderTokens(codeTokens) : displayText}
                    </pre>
                  )}
                </div>
              ) : isDirectory ? (
                <FolderIcon size={96} />
              ) : (
                <FileIcon entry={entry} size={96} shellIcon={previewShellIcon} />
              )}
            </div>

            <div className="mt-2 w-full break-words px-1 text-[13px] font-medium leading-5 text-mac-text">
              {entry.name}
            </div>
            <div className="mt-0.5 flex items-center gap-2 px-1">
              <span className="min-w-0 flex-1 truncate text-[11px] text-mac-muted">
                {subtitle}
              </span>
              <button
                type="button"
                onClick={() => setQuickLookOpen(true)}
                className="shrink-0 rounded-[4px] px-1 py-0.5 text-[11px] text-mac-blue transition-colors hover:bg-mac-blue/10"
              >
                快速预览
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-mac-line px-4 pb-3 pt-2">
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              {info && (
                <InfoRow label="创建" value={formatDate(info.birthtimeMs)} />
              )}
              <InfoRow label="修改" value={formatDate(entry.mtimeMs)} />
              {info?.atimeMs ? (
                <InfoRow label="访问" value={formatDate(info.atimeMs)} />
              ) : null}
              <PathRow
                value={entry.path}
                copyText={entry.path}
                copiedHint="已复制路径"
              />
              <InfoRow
                label="大小"
                value={sizeLabel}
                title={
                  dirSize
                    ? `${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹${dirSize.partial ? "（已达扫描上限）" : ""}`
                    : undefined
                }
              />
              <InfoRow label="种类" value={fileKindLabel(entry)} />
              <TagInfoRow paths={[entry.path]} />
              {isDirectory && dirSize && (
                <InfoRow
                  label="包含"
                  value={`${dirSize.files} 个文件 · ${dirSize.dirs} 个文件夹`}
                />
              )}
              {archiveFile && childCount > 0 && (
                <InfoRow label="归档" value={`${childCount} 个项目`} />
              )}
              {info?.image && (
                <InfoRow
                  label="尺寸"
                  value={`${info.image.width} × ${info.image.height}${
                    info.image.format ? ` · ${info.image.format.toUpperCase()}` : ""
                  }`}
                />
              )}
              {info?.pdf?.pages && (
                <InfoRow label="页数" value={`${info.pdf.pages} 页`} />
              )}
              {duration !== null && Number.isFinite(duration) && (
                <InfoRow label="时长" value={formatDuration(duration)} />
              )}
              {info?.readonly && <InfoRow label="属性" value="只读" />}
              {info?.isLink && <InfoRow label="属性" value="链接" />}
              {info?.cloud === "cloud" && <InfoRow label="属性" value="云端文件" />}
              {info?.cloud === "offline" && <InfoRow label="属性" value="离线文件" />}
            </div>

            {listable && children && (
              children.length > 0 ? (
                <div className="mt-3">
                  <div className="flex items-baseline gap-1">
                    <SectionTitle
                      label={virtualTree ? "归档内容" : "内容"}
                      hint={`共 ${childCount} 项`}
                    />
                    {virtualTree && (
                      <button
                        type="button"
                        onClick={() => void openEntry(entry)}
                        className="ml-auto flex items-center gap-0.5 text-[10.5px] text-mac-blue hover:underline"
                      >
                        浏览
                        <SFChevronRight size={8} />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {children.map((child) => {
                      const action = childAction(child);
                      const content = (
                        <>
                          <FileIcon entry={child} size={14} />
                          <span className="min-w-0 flex-1 truncate">{child.name}</span>
                          {child.kind === "file" && (
                            <span className="shrink-0 text-[10.5px] text-mac-muted">
                              {formatBytes(child.size)}
                            </span>
                          )}
                        </>
                      );
                      return action ? (
                        <button
                          key={child.path}
                          type="button"
                          onClick={action}
                          title={child.name}
                          className={ROW_BUTTON}
                        >
                          {content}
                        </button>
                      ) : (
                        <div
                          key={child.path}
                          title={child.name}
                          className="flex w-full items-center gap-1.5 px-1 py-0.5 text-[11.5px] text-mac-text"
                        >
                          {content}
                        </div>
                      );
                    })}
                  </div>
                  {childCount > children.length && (
                    <p className="mt-1 px-1 text-[10.5px] text-mac-muted">
                      …以及另外 {childCount - children.length} 项
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-3">
                  <SectionTitle
                    label={virtualTree ? "归档内容" : "内容"}
                    hint="空"
                  />
                  <p className="px-1 text-[11px] text-mac-muted">
                    {virtualTree ? "这个归档里没有项目" : "这个文件夹是空的"}
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

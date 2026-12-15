import { useEffect, useMemo, useRef, useState } from "react";
import type { EntryDto } from "@oriel/shared";
import { clsx } from "clsx";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  X,
} from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { api } from "../../lib/api";
import {
  fileKindLabel,
  formatBytes,
  sortEntriesCached,
} from "../../lib/format";
import { FileName } from "./FileName";
import { EntryIcon } from "./EntryIcon";
import { ENTRY_HOVER, ENTRY_SELECTED } from "../styles/entry";

import {
  AUDIO_EXTENSIONS,
  BINARY_EXTENSIONS,
  DOCX_EXTS,
  IMAGE_EXTENSIONS,
  PPTX_EXTS,
  SPREADSHEET_EXTS,
  VIDEO_EXTENSIONS,
} from "../../lib/previewFormats";
import { DocxPreview } from "../preview/DocxPreview";
import { PptxPreview } from "../preview/PptxPreview";
import { SpreadsheetPreview } from "../preview/SpreadsheetPreview";
import { TextPreview } from "../preview/TextPreview";

const STRIP_OVERSCAN = 6;

function isImage(entry: EntryDto): boolean {
  return entry.kind === "file" && IMAGE_EXTENSIONS.has(entry.ext);
}

function FilmstripItem({
  entry,
  selected,
  showExtensions,
  width,
  thumbHeight,
  iconSize,
  onSelect,
  onOpen,
}: {
  entry: EntryDto;
  selected: boolean;
  showExtensions: boolean;
  width: number;
  thumbHeight: number;
  iconSize: number;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const setContextMenu = useExplorer((state) => state.setContextMenu);
  const showThumbnails = useExplorer(state => state.showThumbnails);
  const image = showThumbnails && isImage(entry);

  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onSelect();
        setContextMenu({ x: event.clientX, y: event.clientY, entry });
      }}
      title={entry.name}
      style={{ width }}
      className={clsx(
        "flex shrink-0 flex-col items-center gap-1 rounded-[7px] p-1 outline-none transition-colors",
        selected ? ENTRY_SELECTED : ENTRY_HOVER,
      )}
    >
      <span
        style={{ height: thumbHeight }}
        className="grid w-full place-items-center overflow-hidden rounded-[5px] bg-black/[0.035] dark:bg-white/[0.06]"
      >
        {image ? (
          <img
            src={api.thumbnailUrl(entry.path, entry.mtimeMs, 160)}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <EntryIcon entry={entry} size={iconSize} />
        )}
      </span>
      <FileName
        entry={entry}
        showExtensions={showExtensions}
        multiline
        className="w-full shrink-0 justify-center text-center text-[11px] leading-4 text-mac-text/90"
      />
    </button>
  );
}

export function GalleryView({
  entries,
  preserveOrder = false,
}: {
  entries: EntryDto[];
  preserveOrder?: boolean;
}) {
  const sortKey = useExplorer((state) => state.sortKey);
  const sortDir = useExplorer((state) => state.sortDir);
  const foldersFirst = useExplorer((state) => state.foldersFirst);
  const selected = useExplorer((state) => state.selected);
  const selectOnly = useExplorer((state) => state.selectOnly);
  const openEntry = useExplorer((state) => state.openEntry);
  const showExtensions = useExplorer((state) => state.appearance.showExtensions);
  const galleryItemWidth = useExplorer((state) => state.appearance.galleryItemWidth);
  const stripStep = galleryItemWidth + 6;
  const thumbHeight = Math.round(galleryItemWidth * 0.6);
  const stripHeight = thumbHeight + 60;
  const iconSize = Math.round(galleryItemWidth * 0.52);


  const sorted = useMemo(
    () =>
      preserveOrder
        ? entries
        : sortEntriesCached(entries, sortKey, sortDir, foldersFirst),
    [entries, preserveOrder, sortKey, sortDir, foldersFirst],
  );

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const current =
    sorted.find((entry) => selectedSet.has(entry.path)) ?? sorted[0];

  // Gallery is a preview-first view: opening a folder should land on its first
  // item instead of an empty stage.
  useEffect(() => {
    if (sorted.length === 0) return;
    if (sorted.some((entry) => selectedSet.has(entry.path))) return;
    selectOnly(sorted[0].path);
  }, [sorted, selectedSet, selectOnly]);

  const stripRef = useRef<HTMLDivElement | null>(null);
  const [stripScroll, setStripScroll] = useState(0);
  const [stripWidth, setStripWidth] = useState(0);

  useEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const update = () => setStripWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // A horizontal filmstrip has no use for a vertical wheel; map it to scrollLeft
  // so a mouse wheel can walk through the list without a scrollbar.
  useEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  // Keep the current item in the filmstrip without mounting every thumbnail:
  // a photo folder can hold tens of thousands of entries.
  useEffect(() => {
    const node = stripRef.current;
    if (!node || !current) return;
    const index = sorted.findIndex((entry) => entry.path === current.path);
    if (index < 0) return;
    const left = index * stripStep;
    if (left < node.scrollLeft) {
      node.scrollTo({ left: Math.max(0, left - 8), behavior: "smooth" });
    } else if (left + galleryItemWidth > node.scrollLeft + node.clientWidth) {
      node.scrollTo({
        left: left + galleryItemWidth - node.clientWidth + 8,
        behavior: "smooth",
      });
    }
  }, [current, sorted, stripStep, galleryItemWidth]);

  const stripStart = Math.max(
    0,
    Math.floor(stripScroll / stripStep) - STRIP_OVERSCAN,
  );
  const stripEnd = Math.min(
    sorted.length,
    Math.ceil((stripScroll + Math.max(1, stripWidth)) / stripStep) +
      STRIP_OVERSCAN,
  );
  const stripEntries = sorted.slice(stripStart, stripEnd);

  const images = useMemo(() => sorted.filter(isImage), [sorted]);
  const [slideshow, setSlideshow] = useState<{
    open: boolean;
    index: number;
    playing: boolean;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const slideshowImage = slideshow?.open ? images[slideshow.index] : undefined;

  const openSlideshow = () => {
    if (images.length === 0) return;
    // Fullscreen has to be requested inside the click handler; doing it in the
    // post-render effect loses the browser's transient user activation.
    const request = rootRef.current?.requestFullscreen?.();
    if (request) void request.catch(() => undefined);
    const index = Math.max(
      0,
      images.findIndex((entry) => entry.path === current?.path),
    );
    setSlideshow({ open: true, index, playing: true });
  };

  useEffect(() => {
    if (slideshow?.open) {
      // The slideshow owns the keyboard while it is open; the global file
      // shortcuts must not toggle Quick Look or close the info panel behind it.
      document.body.dataset.slideshow = "1";
      return () => {
        delete document.body.dataset.slideshow;
      };
    }
    if (typeof document !== "undefined" && document.fullscreenElement) {
      const exit = document.exitFullscreen?.();
      if (exit) void exit.catch(() => undefined);
    }
  }, [slideshow?.open]);

  useEffect(() => {
    if (!slideshow?.open || !slideshow.playing || images.length < 2) return;
    const timer = window.setTimeout(() => {
      setSlideshow((value) =>
        value
          ? { ...value, index: (value.index + 1) % images.length }
          : value,
      );
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [slideshow, images.length]);

  useEffect(() => {
    if (!slideshow?.open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSlideshow(null);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setSlideshow((value) =>
          value
            ? {
                ...value,
                index: (value.index - 1 + images.length) % images.length,
              }
            : value,
        );
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setSlideshow((value) =>
          value
            ? { ...value, index: (value.index + 1) % images.length }
            : value,
        );
      } else if (event.key === " ") {
        event.preventDefault();
        setSlideshow((value) =>
          value ? { ...value, playing: !value.playing } : value,
        );
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [slideshow?.open, images.length]);

  // ContentArea owns the empty-folder and empty-tag overlays. Returning null
  // here keeps the gallery from painting a second message underneath them.
  if (sorted.length === 0 || !current) return null;

  const ext = current.ext;
  const isImageEntry = isImage(current);
  const isVideo = current.kind === "file" && VIDEO_EXTENSIONS.has(ext);
  const isAudio = current.kind === "file" && AUDIO_EXTENSIONS.has(ext);
  const isPdf = current.kind === "file" && ext === "pdf";
  const isSvg = current.kind === "file" && ext === "svg";
  const isDocx = current.kind === "file" && DOCX_EXTS.has(ext);
  const isPptx = current.kind === "file" && PPTX_EXTS.has(ext);
  const isSpreadsheet =
    current.kind === "file" && SPREADSHEET_EXTS.has(ext);
  const isText =
    current.kind === "file" &&
    !BINARY_EXTENSIONS.has(ext) &&
    !isSpreadsheet &&
    !isSvg;
  const mediaUrl = api.mediaUrl(current.path);

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-0 flex-col bg-mac-canvas"
    >
      <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden p-4">
        {isImageEntry || isSvg ? (
          <img
            key={current.path}
            src={mediaUrl}
            alt={current.name}
            draggable={false}
            className="max-h-full max-w-full rounded-[6px] object-contain shadow-[0_10px_40px_rgba(0,0,0,0.18)]"
          />
        ) : isVideo ? (
          <video
            key={current.path}
            src={mediaUrl}
            controls
            className="max-h-full max-w-full rounded-[6px] bg-black"
          />
        ) : isAudio ? (
          <div className="flex w-full max-w-[420px] flex-col items-center gap-4 rounded-[10px] border border-mac-line bg-mac-surface p-6 shadow-sm">
            <EntryIcon entry={current} size={72} />
            <span className="max-w-full truncate text-[13px] font-medium text-mac-text">
              {current.name}
            </span>
            <audio src={mediaUrl} controls className="w-full" />
          </div>
        ) : isPdf ? (
          <iframe
            key={current.path}
            src={mediaUrl}
            title={current.name}
            className="h-full w-full rounded-[6px] border border-mac-line bg-white"
          />
        ) : isDocx ? (
          <div className="absolute inset-3 flex justify-center">
            <div className="h-full w-full max-w-[1100px]">
              <DocxPreview path={current.path} />
            </div>
          </div>
        ) : isPptx ? (
          <div className="absolute inset-3 flex justify-center">
            <div className="h-full w-full max-w-[1100px]">
              <PptxPreview path={current.path} size={current.size} />
            </div>
          </div>
        ) : isSpreadsheet ? (
          <div className="absolute inset-3 flex justify-center">
            <div className="h-full w-full max-w-[1100px] overflow-hidden rounded-[8px] border border-mac-line bg-mac-surface shadow-sm">
              <SpreadsheetPreview path={current.path} size={current.size} />
            </div>
          </div>
        ) : isText ? (
          <div className="absolute inset-3 flex justify-center">
            <div className="h-full w-full max-w-[900px]">
              <TextPreview path={current.path} />
            </div>
          </div>
        ) : (
          <div className="flex max-w-[360px] flex-col items-center gap-3 text-center">
            <EntryIcon entry={current} size={92} />
            <div className="text-[13px] font-medium text-mac-text">
              {current.name}
            </div>
            <div className="text-[11.5px] leading-5 text-mac-muted">
              {fileKindLabel(current)}
              {current.kind === "file" ? ` · ${formatBytes(current.size)}` : ""}
              <br />
              {current.kind === "directory"
                ? "双击进入文件夹"
                : "双击用默认应用打开"}
            </div>
          </div>
        )}

        {images.length > 0 && (
          <button
            type="button"
            onClick={openSlideshow}
            className="absolute bottom-3 right-3 rounded-full border border-mac-line bg-mac-surface/90 px-3 py-1 text-[11.5px] text-mac-text shadow-sm backdrop-blur transition-colors hover:bg-mac-surface"
          >
            幻灯片
          </button>
        )}
      </div>

      <div
        ref={stripRef}
        data-gallery-strip
        onScroll={(event) => setStripScroll(event.currentTarget.scrollLeft)}
        style={{ height: stripHeight }}
        className="flex shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-t border-mac-line bg-mac-chrome/50 px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {stripStart > 0 && (
          <div
            aria-hidden="true"
            className="shrink-0"
            style={{ width: Math.max(0, stripStart * stripStep - 6) }}
          />
        )}
        {stripEntries.map((entry) => (
          <FilmstripItem
            key={entry.path}
            entry={entry}
            selected={entry.path === current.path}
            showExtensions={showExtensions}
            width={galleryItemWidth}
            thumbHeight={thumbHeight}
            iconSize={iconSize}
            onSelect={() => selectOnly(entry.path)}
            onOpen={() => void openEntry(entry)}
          />
        ))}
        {stripEnd < sorted.length && (
          <div
            aria-hidden="true"
            className="shrink-0"
            style={{ width: (sorted.length - stripEnd) * stripStep }}
          />
        )}
      </div>

      {slideshow?.open && slideshowImage && (
        <div
          ref={overlayRef}
          className="fixed inset-0 z-[400] flex flex-col bg-black text-white"
        >
          <div className="flex h-11 items-center justify-between px-4 text-[12px] text-white/70">
            <span className="tabular-nums">
              {slideshow.index + 1} / {images.length} · {slideshowImage.name}
            </span>
            <button
              type="button"
              onClick={() => setSlideshow(null)}
              aria-label="退出幻灯片"
              className="grid size-8 place-items-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X size={17} />
            </button>
          </div>
          <div className="relative grid min-h-0 flex-1 place-items-center px-4 pb-4">
            <img
              key={slideshowImage.path}
              src={api.mediaUrl(slideshowImage.path)}
              alt={slideshowImage.name}
              draggable={false}
              className="max-h-full max-w-full object-contain"
            />
            <button
              type="button"
              aria-label="上一张"
              onClick={() =>
                setSlideshow((value) =>
                  value
                    ? {
                        ...value,
                        index:
                          (value.index - 1 + images.length) % images.length,
                      }
                    : value,
                )
              }
              className="absolute left-4 grid size-10 place-items-center rounded-full bg-black/35 text-white/80 backdrop-blur transition-colors hover:bg-black/55 hover:text-white"
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              aria-label="下一张"
              onClick={() =>
                setSlideshow((value) =>
                  value
                    ? {
                        ...value,
                        index: (value.index + 1) % images.length,
                      }
                    : value,
                )
              }
              className="absolute right-4 grid size-10 place-items-center rounded-full bg-black/35 text-white/80 backdrop-blur transition-colors hover:bg-black/55 hover:text-white"
            >
              <ChevronRight size={22} />
            </button>
          </div>
          <div className="flex h-14 items-center justify-center gap-3 text-white/75">
            <button
              type="button"
              onClick={() =>
                setSlideshow((value) =>
                  value ? { ...value, playing: !value.playing } : value,
                )
              }
              aria-label={slideshow.playing ? "暂停" : "播放"}
              className="grid size-9 place-items-center rounded-full bg-white/10 transition-colors hover:bg-white/20 hover:text-white"
            >
              {slideshow.playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

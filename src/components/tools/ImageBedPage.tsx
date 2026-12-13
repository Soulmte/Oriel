import { useEffect, useRef, useState } from "react";
import { Spinner } from "@heroui/react";
import {
  Check,
  Clipboard,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Settings2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { api, errorMessage } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import {
  imageBedProviderLabel,
  isImageBedConfigured,
  readImageBedConfig,
  readImageBedHistory,
  writeImageBedHistory,
} from "../../lib/imageBed";
import type { ImageBedRecord } from "../../lib/imageBed";
import { useExplorer } from "../../store/explorer";

const BUTTON_BASE =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[6px] px-3 text-[12.5px] font-medium outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-mac-blue/60 disabled:pointer-events-none disabled:opacity-50";
const BUTTON_SECONDARY = `${BUTTON_BASE} border border-black/[0.12] bg-[#f7f7f9] text-mac-text/90 shadow-[0_0.5px_1.5px_rgba(0,0,0,0.06)] hover:bg-[#f0f0f3] active:bg-[#e6e6ea] dark:border-white/[0.12] dark:bg-white/[0.09] dark:hover:bg-white/[0.15] dark:active:bg-white/[0.06]`;
const BUTTON_PRIMARY = `${BUTTON_BASE} border border-transparent bg-mac-blue text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] hover:bg-mac-blue/90 active:bg-mac-blue/80`;

type UploadState = "staged" | "uploading" | "done" | "error";

interface StagedImage {
  id: number;
  file: File;
  url: string;
  state: UploadState;
  record?: ImageBedRecord;
  error?: string;
}

let imageSequence = 0;

function isImage(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name)
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const comma = value.indexOf(",");
      resolve(comma >= 0 ? value.slice(comma + 1) : value);
    };
    reader.readAsDataURL(file);
  });
}

export function ImageBedPage() {
  const close = useExplorer((state) => state.closeImageBed);
  const openSettings = useExplorer((state) => state.openSettings);
  const notify = useExplorer((state) => state.notify);
  const [config] = useState(readImageBedConfig);
  const [images, setImages] = useState<StagedImage[]>([]);
  const [history, setHistory] = useState<ImageBedRecord[]>(readImageBedHistory);
  const [uploading, setUploading] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const imagesRef = useRef(images);
  const dragDepth = useRef(0);
  const configured = isImageBedConfigured(config);

  imagesRef.current = images;

  useEffect(() => {
    return () => {
      for (const image of imagesRef.current) URL.revokeObjectURL(image.url);
    };
  }, []);

  const addFiles = (files: Iterable<File>) => {
    const next: StagedImage[] = [];
    for (const file of files) {
      if (!isImage(file)) continue;
      next.push({
        id: ++imageSequence,
        file,
        url: URL.createObjectURL(file),
        state: "staged",
      });
    }
    if (next.length === 0) {
      notify("请选择图片文件");
      return;
    }
    setImages((previous) => [...next, ...previous]);
  };

  const remove = (id: number) => {
    setImages((previous) => {
      const target = previous.find((image) => image.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return previous.filter((image) => image.id !== id);
    });
  };

  const clear = () => {
    for (const image of images) URL.revokeObjectURL(image.url);
    setImages([]);
  };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const totalBytes = images.reduce((sum, image) => sum + image.file.size, 0);
  const pending = images.filter(
    (image) => image.state === "staged" || image.state === "error",
  );

  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((value) => value.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        const extension = type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        files.push(
          new File([blob], `clipboard-${Date.now()}.${extension}`, { type }),
        );
      }
      if (files.length === 0) {
        notify("剪贴板里没有图片");
        return;
      }
      addFiles(files);
    } catch {
      notify("无法读取剪贴板，请直接按 Ctrl+V 粘贴");
    }
  };

  const openHostSettings = () => {
    try {
      localStorage.setItem("oriel:pref-settings-section", "imagebed");
    } catch {
      // Settings still opens on its default page.
    }
    openSettings();
  };

  const updateImage = (id: number, patch: Partial<StagedImage>) => {
    setImages((previous) =>
      previous.map((image) =>
        image.id === id ? { ...image, ...patch } : image,
      ),
    );
  };

  const uploadAll = async () => {
    if (uploading) return;
    if (!configured) {
      openHostSettings();
      return;
    }
    const queue = images.filter(
      (image) => image.state === "staged" || image.state === "error",
    );
    if (queue.length === 0) {
      notify("没有待上传的图片");
      return;
    }
    setUploading(true);
    let added = 0;
    let failed = 0;
    for (const image of queue) {
      updateImage(image.id, { state: "uploading", error: undefined });
      try {
        const contentBase64 = await fileToBase64(image.file);
        const result = await api.uploadImage({
          provider: config.provider,
          token: config.token,
          owner: config.owner,
          repo: config.repo,
          branch: config.branch,
          pathPrefix: config.pathPrefix,
          cdnBase: config.cdnBase,
          filename: image.file.name,
          mime: image.file.type,
          contentBase64,
        });
        const record: ImageBedRecord = {
          id: `${Date.now()}-${image.id}`,
          url: result.url,
          path: result.path,
          name: image.file.name,
          provider: config.provider,
          uploadedAt: Date.now(),
        };
        updateImage(image.id, { state: "done", record });
        setHistory((previous) => {
          const next = [record, ...previous].slice(0, 100);
          writeImageBedHistory(next);
          return next;
        });
        added += 1;
      } catch (reason) {
        updateImage(image.id, {
          state: "error",
          error: errorMessage(reason),
        });
        failed += 1;
      }
    }
    setUploading(false);
    if (failed === 0) notify(`已上传 ${added} 张图片`);
    else notify(`已上传 ${added} 张，${failed} 张失败`);
  };

  const copy = (value: string, label: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => notify(`已复制${label}`))
      .catch(() => notify("复制失败"));
  };

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto bg-mac-canvas"
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDraggingOver(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDraggingOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDraggingOver(false);
        addFiles(event.dataTransfer.files);
      }}
    >
      <div className="mx-auto w-full max-w-[1080px] px-8 pb-16 pt-7">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-mac-text">
              图床
            </h1>
            <p className="mt-1 text-[11.5px] leading-5 text-mac-muted">
              拖入、粘贴或选择图片，上传到仓库后复制链接。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={openHostSettings}
              className="flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              <Settings2 className="size-3.5" />
              图床设置
            </button>
            <button
              type="button"
              onClick={close}
              className="h-7 rounded-[6px] px-2.5 text-[12px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              返回文件
            </button>
          </div>
        </header>

        <div
          className={clsx(
            "mb-4 flex items-center gap-2 rounded-[8px] border px-3.5 py-2.5 text-[11.5px] leading-5 text-mac-text",
            configured
              ? "border-[#30d158]/25 bg-[#30d158]/10"
              : "border-[#ff9f0a]/25 bg-[#ff9f0a]/10",
          )}
        >
          {configured ? (
            <Check className="size-4 shrink-0 text-[#1f9d47] dark:text-[#30d158]" />
          ) : (
            <UploadCloud className="size-4 shrink-0 text-[#ff9f0a]" />
          )}
          {configured ? (
            <span>
              已连接 {imageBedProviderLabel(config.provider)} ·{" "}
              {config.owner}/{config.repo} · {config.branch}
            </span>
          ) : (
            <span>
              还没有配置图床。先把图片放进队列，再到「图床设置」填写
              GitHub / Gitee 仓库和 Token。
            </span>
          )}
          {!configured && (
            <button
              type="button"
              onClick={openHostSettings}
              className="ml-auto shrink-0 rounded-[5px] px-2 py-0.5 text-[11px] font-medium text-mac-blue hover:bg-mac-blue/10"
            >
              去配置
            </button>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />

        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus className="size-3.5" />
            选择图片
          </button>
          <button
            type="button"
            onClick={() => void pasteFromClipboard()}
            className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
          >
            <Clipboard className="size-3.5" />
            从剪贴板粘贴
          </button>
          <span className="ml-auto text-[11px] tabular-nums text-mac-muted">
            {images.length > 0
              ? `${images.length} 张 · ${formatBytes(totalBytes)}`
              : "还没有图片"}
          </span>
        </div>

        {images.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={clsx(
              "flex min-h-[300px] w-full flex-col items-center justify-center rounded-[8px] border border-dashed text-center outline-none transition-colors",
              draggingOver
                ? "border-mac-blue bg-mac-blue/[0.06]"
                : "border-mac-line bg-mac-chrome hover:border-mac-muted/40 hover:bg-black/[0.02] dark:hover:bg-white/[0.04]",
            )}
          >
            <span className="grid size-12 place-items-center rounded-[8px] bg-mac-surface text-mac-muted shadow-[0_0_0_1px_var(--color-mac-line)] dark:bg-white/[0.08]">
              <ImageIcon className="size-5" />
            </span>
            <span className="mt-3 text-[13px] font-medium text-mac-text">
              把图片拖到这里
            </span>
            <span className="mt-1 text-[11.5px] text-mac-muted">
              也可以点击选择文件，或直接按 Ctrl+V 粘贴
            </span>
          </button>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
            {images.map((image) => (
              <figure
                key={image.id}
                className="group overflow-hidden rounded-[8px] border border-mac-line bg-mac-chrome"
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-black/[0.04] dark:bg-white/[0.05]">
                  <img
                    src={image.url}
                    alt={image.file.name}
                    className="size-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => remove(image.id)}
                    aria-label="移除图片"
                    title="移除图片"
                    className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/70 group-hover:opacity-100"
                  >
                    <X className="size-3.5" />
                  </button>
                  <span
                    className={clsx(
                      "absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] text-white backdrop-blur",
                      image.state === "error"
                        ? "bg-[#ff453a]/85"
                        : image.state === "done"
                          ? "bg-[#30d158]/85"
                          : "bg-black/55",
                    )}
                    title={image.error}
                  >
                    {image.state === "uploading" && (
                      <Spinner size="sm" className="size-2.5" />
                    )}
                    {image.state === "staged" && "待上传"}
                    {image.state === "uploading" && "上传中"}
                    {image.state === "done" && "已上传"}
                    {image.state === "error" && "失败"}
                  </span>
                  {image.record && (
                    <div className="absolute bottom-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => copy(image.record!.url, "链接")}
                        aria-label="复制链接"
                        title="复制链接"
                        className="grid size-6 place-items-center rounded bg-black/55 text-white backdrop-blur hover:bg-black/70"
                      >
                        <Link2 className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copy(
                            `![${image.record!.name}](${image.record!.url})`,
                            "Markdown",
                          )
                        }
                        aria-label="复制 Markdown"
                        title="复制 Markdown"
                        className="grid size-6 place-items-center rounded bg-black/55 text-white backdrop-blur hover:bg-black/70"
                      >
                        <Copy className="size-3" />
                      </button>
                    </div>
                  )}
                </div>
                <figcaption className="px-2.5 py-2">
                  <div
                    className="truncate text-[11.5px] text-mac-text"
                    title={image.file.name}
                  >
                    {image.file.name}
                  </div>
                  <div className="mt-0.5 text-[10px] tabular-nums text-mac-muted">
                    {formatBytes(image.file.size)}
                  </div>
                  {image.state === "error" && image.error && (
                    <div
                      className="mt-1 line-clamp-2 text-[10px] leading-4 text-[#ff453a]"
                      title={image.error}
                    >
                      {image.error}
                    </div>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        )}

        {images.length > 0 && (
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              className={BUTTON_PRIMARY}
              disabled={uploading}
              onClick={() => void uploadAll()}
            >
              {uploading ? (
                <Spinner size="sm" className="size-3.5" />
              ) : (
                <UploadCloud className="size-3.5" />
              )}
              {uploading
                ? "上传中…"
                : configured
                  ? `上传 ${pending.length} 张`
                  : "先配置图床"}
            </button>
            <button
              type="button"
              onClick={clear}
              disabled={uploading}
              className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] text-[#ff453a] transition-colors hover:bg-[#ff453a]/10 disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
              清空列表
            </button>
            <span className="text-[11px] text-mac-muted">
              图片队列只在当前会话中保留
            </span>
          </div>
        )}

        <section className="mt-8">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-[13px] font-semibold text-mac-text">
              上传记录
            </h2>
            <span className="text-[11px] text-mac-muted">
              {history.length > 0 ? `${history.length} 条` : "链接会显示在这里"}
            </span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                  writeImageBedHistory([]);
                }}
                className="ml-auto rounded-[5px] px-1.5 py-0.5 text-[11px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                清空记录
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <div className="grid place-items-center rounded-[8px] border border-mac-line bg-mac-chrome py-12 text-center">
              <Link2 className="mb-2.5 size-7 text-mac-muted/40" />
              <p className="text-[12px] text-mac-text/80">还没有上传记录</p>
              <p className="mt-1 text-[11px] text-mac-muted">
                上传成功后会在这里提供 URL 和 Markdown 复制
              </p>
            </div>
          ) : (
            <div className="divide-y divide-mac-line overflow-hidden rounded-[8px] border border-mac-line bg-mac-chrome">
              {history.map((record) => (
                <div
                  key={record.id}
                  className="flex items-center gap-3 px-3.5 py-2 text-[11.5px]"
                >
                  <button
                    type="button"
                    onClick={() => void api.openPath(record.url).catch(() => undefined)}
                    title="打开图片"
                    className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-[6px] bg-black/[0.05] text-mac-muted shadow-[0_0_0_1px_var(--color-mac-line)] outline-none transition-colors hover:bg-black/[0.08] focus-visible:ring-2 focus-visible:ring-mac-blue/60 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                  >
                    <ImageIcon className="size-4" />
                    <img
                      src={record.url}
                      alt={record.name || "图片"}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                      className="absolute inset-0 size-full object-cover"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-mac-text" title={record.name}>
                      {record.name || record.path || "图片"}
                    </div>
                    <div
                      className="truncate text-[10px] text-mac-muted"
                      title={record.url}
                    >
                      {record.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(record.url, "链接")}
                    className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                    aria-label="复制链接"
                    title="复制链接"
                  >
                    <Link2 className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copy(
                        `![${record.name || "image"}](${record.url})`,
                        "Markdown",
                      )
                    }
                    className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
                    aria-label="复制 Markdown"
                    title="复制 Markdown"
                  >
                    <Copy className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {draggingOver && (
        <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-mac-blue/10 backdrop-blur-[2px]">
          <div className="rounded-[8px] border border-mac-blue/40 bg-mac-surface px-6 py-4 text-[13px] font-medium text-mac-text shadow-[0_16px_40px_rgba(0,0,0,0.18)]">
            松开以加入图片队列
          </div>
        </div>
      )}
    </div>
  );
}

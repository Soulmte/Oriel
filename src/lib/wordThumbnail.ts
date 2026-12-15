import { api } from "./api";

// Only used for visible OOXML documents without a native preview. Keep the
// rendered page detached; an SVG image cannot execute document scripts.
async function renderPage(path: string): Promise<string> {
  const response = await fetch(api.mediaUrl(path), { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("Document unavailable");
  const bytes = await response.arrayBuffer();
  const { renderAsync } = await import("docx-preview");
  const holder = document.createElement("div");
  const styles = document.createElement("div");
  await renderAsync(bytes, holder, styles, {
    className: "word-thumb", inWrapper: true, breakPages: true,
    useBase64URL: true, renderAltChunks: false, ignoreFonts: true,
    renderComments: false, renderEndnotes: false, renderFootnotes: false,
  });
  const wrapper = holder.querySelector<HTMLElement>(".word-thumb-wrapper");
  const page = wrapper?.querySelector<HTMLElement>("section");
  if (!wrapper || !page) throw new Error("No page");
  wrapper.replaceChildren(page);
  page.querySelectorAll("iframe,object,embed,script").forEach(node => node.remove());
  if (!page.textContent?.trim() && !page.querySelector("img,svg,table")) throw new Error("Empty page");
  const points = (value: string, fallback: number) => {
    const n = parseFloat(value);
    return n > 0 ? n * (value.endsWith("pt") ? 4 / 3 : 1) : fallback;
  };
  const width = Math.round(points(page.style.width, 794));
  const height = Math.round(points(page.style.minHeight || page.style.height, 1123));
  wrapper.style.cssText = "padding:0;background:white;display:block";
  page.style.margin = "0";
  page.style.boxShadow = "none";
  holder.replaceChildren(styles, wrapper);
  holder.style.cssText = `width:${width}px;height:${height}px;background:white;overflow:hidden`;
  const scale = 256 / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(holder)}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

// One document at a time; don't start parsing files scrolled out of view.
let queue = Promise.resolve();
const pending = new Map<string, Promise<string>>();
const cache = new Map<string, string>();

export function cachedPage(key: string) {
  return cache.get(key);
}

export function wordThumbnail(key: string, path: string, active: () => boolean) {
  const existing = pending.get(key);
  if (existing) return existing;
  const job = queue.then(async () => {
    if (!active()) throw new DOMException("No longer visible", "AbortError");
    const url = await renderPage(path);
    if (cache.size >= 96) cache.delete(cache.keys().next().value!);
    cache.set(key, url);
    return url;
  }).finally(() => pending.delete(key));
  pending.set(key, job);
  queue = job.then(() => undefined, () => undefined);
  return job;
}

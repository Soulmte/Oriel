import { useRef, useState, type ReactNode } from "react";
import { cachedPage, wordThumbnail } from "../../lib/wordThumbnail";

const failures = new Map<string, number>();

export function Thumbnail({ url, size, fallback, wordPath }: {
  url: string;
  size: number;
  fallback: ReactNode;
  wordPath?: string;
}) {
  const [src, setSrc] = useState(() => cachedPage(url) ?? ((failures.get(url) ?? 0) > Date.now() ? null : url));
  const img = useRef<HTMLImageElement>(null);
  const edge = size < 32 ? size : size - 2 * Math.round(size * 0.035);
  if (!src) return fallback;

  function fail() {
    if (failures.size >= 256) failures.delete(failures.keys().next().value!);
    failures.set(url, Date.now() + 30_000);
    setSrc(null);
  }

  function onError() {
    if (!wordPath || src !== url) return fail();
    wordThumbnail(url, wordPath, () => Boolean(img.current?.isConnected)).then(setSrc, error => {
      if (!img.current) return;
      if (error?.name === "AbortError") {
        wordThumbnail(url, wordPath, () => Boolean(img.current?.isConnected)).then(setSrc, fail);
      } else fail();
    });
  }

  return (
    <span className="grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <img ref={img} data-large={size >= 32} src={src} alt="" draggable={false}
        loading="lazy" onError={onError} className="object-contain thumb-frame"
        style={{ maxWidth: edge, maxHeight: edge, borderRadius: size < 24 ? 1 : Math.min(5, Math.round(size * 0.06)) }} />
    </span>
  );
}

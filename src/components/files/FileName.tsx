import { useLayoutEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import type { EntryDto } from "@oriel/shared";

type Fitted = { first: string; second: string };

let measureContext: CanvasRenderingContext2D | null = null;

function measurer(font: string): CanvasRenderingContext2D | null {
  if (!measureContext) {
    measureContext = document.createElement("canvas").getContext("2d");
  }
  if (measureContext) measureContext.font = font;
  return measureContext;
}

/**
 * Break opportunities matching the browser's default word wrapping: a CJK or
 * full-width glyph is its own token, an ASCII word stays together, and `-` /
 * `_` end a word.
 */
function tokensOf(text: string): string[] {
  const tokens: string[] = [];
  let word = "";
  for (const char of text) {
    const wide = (char.codePointAt(0) ?? 0) >= 0x2e80;
    if (wide) {
      if (word) {
        tokens.push(word);
        word = "";
      }
      tokens.push(char);
    } else if (/\s/.test(char)) {
      if (word) {
        tokens.push(word);
        word = "";
      }
      tokens.push(" ");
    } else if (char === "-" || char === "_") {
      word += char;
      tokens.push(word);
      word = "";
    } else {
      word += char;
    }
  }
  if (word) tokens.push(word);
  return tokens;
}

function widthOf(context: CanvasRenderingContext2D, token: string): number {
  return context.measureText(token).width;
}

/** Whether `tokens` wrap into at most `maxLines` lines at `width`. */
function fitsLines(
  context: CanvasRenderingContext2D,
  tokens: string[],
  width: number,
  maxLines: number,
): boolean {
  let lines = 1;
  let used = 0;
  for (const token of tokens) {
    if (token === " " && used === 0) continue;
    const tokenWidth = widthOf(context, token);
    if (used + tokenWidth <= width || used === 0 || token === " ") {
      used += tokenWidth;
      // A single token wider than a line is split by `break-words`.
      if (tokenWidth > width) lines += Math.ceil(tokenWidth / width) - 1;
    } else {
      lines += 1;
      used = tokenWidth;
    }
    if (lines > maxLines) return false;
  }
  return true;
}

/**
 * Middle truncation: line one keeps a full-width prefix plus an ellipsis, line
 * two keeps the trailing text and therefore the extension. Only used when the
 * full name cannot fit into two lines.
 */
function middleTruncate(
  text: string,
  width: number,
  context: CanvasRenderingContext2D,
): Fitted | null {
  const tokens = tokensOf(text);
  const limit = width * 0.97;
  if (fitsLines(context, tokens, limit, 2)) return null;

  const ellipsis = widthOf(context, "…");

  let prefix = "";
  let used = 0;
  let start = 0;
  for (; start < tokens.length; start += 1) {
    const token = tokens[start];
    if (token === " " && prefix === "") continue;
    const tokenWidth = widthOf(context, token);
    if (prefix !== "" && used + tokenWidth + ellipsis > limit) break;
    if (prefix === "" && tokenWidth + ellipsis > limit) {
      // A single token is already wider than a line, so take whole glyphs.
      for (const char of token) {
        const charWidth = widthOf(context, char);
        if (used + charWidth + ellipsis > limit) break;
        prefix += char;
        used += charWidth;
      }
      start += 1;
      break;
    }
    prefix += token;
    used += tokenWidth;
    if (used + ellipsis >= limit) {
      start += 1;
      break;
    }
  }

  let second = "";
  let tailWidth = 0;
  let end = tokens.length;
  for (; end > start; end -= 1) {
    const token = tokens[end - 1];
    if (token === " " && second === "") continue;
    const tokenWidth = widthOf(context, token);
    if (second !== "" && tailWidth + tokenWidth > limit) break;
    if (second === "" && tokenWidth > limit) {
      // Keep the tail of an oversized token; it ends with the extension.
      for (let index = token.length - 1; index >= 0; index -= 1) {
        const charWidth = widthOf(context, token[index]);
        if (tailWidth + charWidth > limit) break;
        second = token[index] + second;
        tailWidth += charWidth;
      }
      end -= 1;
      break;
    }
    second = token + second;
    tailWidth += tokenWidth;
  }

  second = second.trimStart();
  if (!second) return null;

  return {
    first: `${prefix.trimEnd()}…`,
    second,
  };
}

function fontOf(element: Element): string {
  const style = window.getComputedStyle(element);
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

/**
 * A file name whose extension survives truncation.
 *
 * One-line labels keep the base truncating while the suffix sits after it.
 * Two-line labels wrap naturally when the whole name fits; when it does not,
 * the middle is replaced by an ellipsis so both the beginning and the
 * extension stay readable instead of the suffix being clipped away.
 */
export function FileName({
  entry,
  showExtensions,
  className,
  extClassName,
  multiline = false,
}: {
  entry: EntryDto;
  showExtensions: boolean;
  className?: string;
  extClassName?: string;
  /** Allow the label to wrap onto a second line (grid tiles, filmstrip). */
  multiline?: boolean;
}) {
  const title = entry.name;
  const suffix = entry.ext ? `.${entry.ext}` : "";
  const hasSuffix =
    showExtensions &&
    entry.kind === "file" &&
    suffix.length > 1 &&
    entry.name.toLowerCase().endsWith(suffix.toLowerCase());
  const base = hasSuffix ? entry.name.slice(0, -suffix.length) : entry.name;
  const ext = hasSuffix ? entry.name.slice(-suffix.length) : "";

  const ref = useRef<HTMLSpanElement | null>(null);
  const cache = useRef<{ key: string; fitted: Fitted | null }>({ key: "", fitted: null });
  const [fitted, setFitted] = useState<Fitted | null>(null);

  useLayoutEffect(() => {
    if (!multiline || !hasSuffix) {
      if (cache.current.key !== "") {
        cache.current = { key: "", fitted: null };
        setFitted(null);
      }
      return;
    }
    const element = ref.current;
    if (!element) return;
    const width = element.clientWidth;
    if (width <= 0) return;

    const font = fontOf(element);
    const key = `${entry.name}|${width}|${font}`;
    if (cache.current.key === key) return;

    const context = measurer(font);
    if (!context) return;
    const next = middleTruncate(entry.name, width, context);
    const previous = cache.current.fitted;
    cache.current = { key, fitted: next };
    // Guard against a re-render loop if the computed font string ever jitters.
    if (previous?.first !== next?.first || previous?.second !== next?.second) {
      setFitted(next);
    }
  });

  if (!hasSuffix) {
    return (
      <span
        ref={ref}
        title={title}
        className={clsx(
          multiline ? "line-clamp-2 break-words" : "truncate",
          className,
        )}
      >
        {entry.name}
      </span>
    );
  }

  if (!multiline) {
    return (
      <span
        ref={ref}
        title={title}
        className={clsx("flex min-w-0 items-baseline overflow-hidden", className)}
      >
        <span className="min-w-0 truncate">{base}</span>
        <span className={clsx("shrink-0", extClassName)}>{ext}</span>
      </span>
    );
  }

  if (fitted) {
    return (
      <span ref={ref} title={title} className={clsx("block", className)}>
        <span className="block w-full truncate">{fitted.first}</span>
        <span className="block w-full truncate">{fitted.second}</span>
      </span>
    );
  }

  return (
    <span
      ref={ref}
      title={title}
      className={clsx("line-clamp-2 break-words", className)}
    >
      {base}
      <span className={extClassName}>{ext}</span>
    </span>
  );
}

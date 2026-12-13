import type { EntryDto, SortDirection, SortKey } from "@oriel/shared";
import { archiveParent } from "./archivePath";
import { isTransportStream } from "./fileTypes";

const collator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** index;
  const digits = index === 0 ? 0 : value >= 100 ? 0 : decimals;
  return `${value.toFixed(digits)} ${units[index]}`;
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

/**
 * Coarse "how long ago" label for the list column. Chinese has no plural
 * forms, so plain numbers are fine; anything under a minute reads“刚刚”.
 */
export function formatAgo(ms: number, now = Date.now()): string {
  if (!ms) return "—";
  const diff = Math.max(0, now - ms);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return "刚刚";
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`;
  if (diff < 365 * day) return `${Math.floor(diff / (30 * day))} 个月前`;
  return `${Math.floor(diff / (365 * day))} 年前`;
}

export function formatDate(ms: number): string {
  if (!ms) return "—";
  const date = new Date(ms);
  const now = new Date();

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `今天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const wasYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (wasYesterday) return `昨天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;

  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

const KIND_LABELS: Record<string, string> = {
  txt: "文本文稿",
  md: "Markdown 文稿",
  pdf: "PDF 文稿",
  doc: "Word 文稿",
  docx: "Word 文稿",
  xls: "Excel 表格",
  xlsx: "Excel 表格",
  csv: "CSV 表格",
  ppt: "PowerPoint 演示文稿",
  pptx: "PowerPoint 演示文稿",
  epub: "EPUB 电子书",
  mobi: "MOBI 电子书",
  azw: "Kindle 电子书",
  azw3: "Kindle 电子书",
  fb2: "FictionBook 电子书",
  djvu: "DjVu 文档",
  chm: "CHM 帮助文档",
  log: "日志文件",
  ttf: "TrueType 字体",
  otf: "OpenType 字体",
  woff: "Web 字体",
  woff2: "Web 字体",
  png: "PNG 图像",
  jpg: "JPEG 图像",
  jpeg: "JPEG 图像",
  gif: "GIF 图像",
  webp: "WebP 图像",
  svg: "SVG 图像",
  bmp: "BMP 图像",
  avif: "AVIF 图像",
  tif: "TIFF 图像",
  tiff: "TIFF 图像",
  psd: "Photoshop 文稿",
  mp3: "MP3 音频",
  wav: "WAV 音频",
  flac: "FLAC 音频",
  mp4: "MP4 影片",
  mkv: "MKV 影片",
  mov: "QuickTime 影片",
  webm: "WebM 影片",
  avi: "AVI 影片",
  m4a: "M4A 音频",
  ogg: "Ogg 音频",
  opus: "Opus 音频",
  zip: "ZIP 归档",
  rar: "RAR 归档",
  "7z": "7-Zip 归档",
  tar: "TAR 归档",
  gz: "Gzip 归档",
  iso: "光盘镜像",
  vhd: "虚拟磁盘",
  vhdx: "虚拟磁盘",
  lnk: "快捷方式",
  url: "Internet 快捷方式",
  exe: "Windows 应用程序",
  msi: "Windows 安装程序",
  ts: "TypeScript 文件",
  tsx: "TypeScript React 文件",
  mts: "TypeScript 模块",
  cts: "TypeScript 模块",
  js: "JavaScript 文件",
  jsx: "JavaScript React 文件",
  mjs: "JavaScript 模块",
  cjs: "JavaScript 模块",
  json: "JSON 文件",
  jsonc: "JSON with Comments 文件",
  json5: "JSON5 文件",
  html: "HTML 文稿",
  css: "CSS 样式表",

  // Programming languages and source files
  py: "Python 脚本",
  pyw: "Python 脚本",
  pyi: "Python 类型存根",
  rs: "Rust 源文件",
  go: "Go 源文件",
  vue: "Vue 组件",
  svelte: "Svelte 组件",
  astro: "Astro 组件",
  c: "C 源文件",
  h: "C 头文件",
  cpp: "C++ 源文件",
  cc: "C++ 源文件",
  cxx: "C++ 源文件",
  hpp: "C++ 头文件",
  hh: "C++ 头文件",
  m: "Objective-C / MATLAB 文件",
  mm: "Objective-C++ 源文件",
  cs: "C# 源文件",
  fs: "F# 源文件",
  fsx: "F# 脚本",
  vb: "Visual Basic 源文件",
  java: "Java 源文件",
  kt: "Kotlin 源文件",
  kts: "Kotlin 脚本",
  swift: "Swift 源文件",
  php: "PHP 脚本",
  rb: "Ruby 脚本",
  lua: "Lua 脚本",
  pl: "Perl 脚本",
  pm: "Perl 模块",
  r: "R 脚本",
  dart: "Dart 源文件",
  hs: "Haskell 源文件",
  elm: "Elm 源文件",
  ex: "Elixir 脚本",
  exs: "Elixir 脚本",
  erl: "Erlang 源文件",
  clj: "Clojure 源文件",
  cljs: "ClojureScript 源文件",
  cljc: "Clojure 源文件",
  scala: "Scala 源文件",
  jl: "Julia 源文件",
  nim: "Nim 源文件",
  zig: "Zig 源文件",
  odin: "Odin 源文件",
  sol: "Solidity 合约",
  move: "Move 源文件",
  cairo: "Cairo 源文件",
  purs: "PureScript 源文件",
  gleam: "Gleam 源文件",
  applescript: "AppleScript 脚本",
  coffee: "CoffeeScript 源文件",
  cr: "Crystal 源文件",
  sql: "SQL 脚本",
  ps1: "PowerShell 脚本",
  psm1: "PowerShell 模块",
  bat: "批处理文件",
  cmd: "命令脚本",
  sh: "Shell 脚本",
  bash: "Bash 脚本",
  zsh: "Zsh 脚本",
  fish: "Fish 脚本",
  asm: "汇编源文件",
  s: "汇编源文件",
  v: "Verilog 源文件",
  sv: "SystemVerilog 源文件",
  svh: "SystemVerilog 头文件",
  vhdl: "VHDL 源文件",
  f90: "Fortran 源文件",
  f95: "Fortran 源文件",
  for: "Fortran 源文件",
  cob: "COBOL 源文件",
  cbl: "COBOL 源文件",
  pas: "Pascal 源文件",
  dpr: "Delphi 项目",
  proto: "Protocol Buffers 定义",
  graphql: "GraphQL 定义",
  gql: "GraphQL 定义",
  thrift: "Thrift 定义",
  capnp: "Cap'n Proto 定义",
  ipynb: "Jupyter Notebook",
  wasm: "WebAssembly 模块",
  wat: "WebAssembly 文本",
  tex: "LaTeX 文档",
  typ: "Typst 文档",
  qmd: "Quarto 文档",
  yaml: "YAML 配置",
  yml: "YAML 配置",
  toml: "TOML 配置",
  ini: "配置文件",
  cfg: "配置文件",
  conf: "配置文件",
  properties: "属性文件",
  env: "环境变量文件",
  scss: "Sass 样式表",
  sass: "Sass 样式表",
  less: "Less 样式表",
  xml: "XML 文稿",
  tf: "Terraform 配置",
  tfvars: "Terraform 变量",
  hcl: "HCL 配置",
  nix: "Nix 表达式",
  gradle: "Gradle 脚本",
  groovy: "Groovy 脚本",
  cmake: "CMake 脚本",
  mk: "Makefile",
  cu: "CUDA 源文件",
  cuh: "CUDA 头文件",
  metal: "Metal 着色器",
  glsl: "GLSL 着色器",
  vert: "顶点着色器",
  frag: "片元着色器",
  geom: "几何着色器",
  comp: "计算着色器",
  hlsl: "HLSL 着色器",
  wgsl: "WGSL 着色器",
  gd: "Godot 脚本",
  tscn: "Godot 场景",
  tres: "Godot 资源",
  ino: "Arduino 草图",
  pde: "Processing 草图",
  ml: "OCaml 源文件",
  mli: "OCaml 接口",
  re: "Reason 源文件",
  rkt: "Racket 源文件",
  scm: "Scheme 源文件",
  lisp: "Lisp 源文件",
  el: "Emacs Lisp 源文件",
  au3: "AutoIt 脚本",
};

/** Exact project files whose name is more specific than their extension. */
const NAME_KINDS: Record<string, string> = {
  dockerfile: "Dockerfile",
  makefile: "Makefile",
  "cmakelists.txt": "CMake 脚本",
  "package.json": "npm 清单",
  "tsconfig.json": "TypeScript 配置",
  "cargo.toml": "Cargo 清单",
  "go.mod": "Go 模块",
  "go.sum": "Go 校验文件",
  ".gitignore": "Git 配置",
  ".gitattributes": "Git 配置",
  ".editorconfig": "编辑器配置",
};

/**
 * Name shown in the grid/list. Hiding extensions is a display preference — the
 * real name (and renames) always keep it.
 */
export function displayName(entry: EntryDto, showExtensions: boolean): string {
  if (showExtensions || entry.kind === "directory" || !entry.ext) return entry.name;
  const suffix = `.${entry.ext}`;
  return entry.name.toLowerCase().endsWith(suffix)
    ? entry.name.slice(0, -suffix.length)
    : entry.name;
}

export function fileKindLabel(entry: EntryDto): string {
  if (entry.kind === "directory") return "文件夹";
  const named = NAME_KINDS[entry.name.toLowerCase()];
  if (named) return named;
  // `.ts` / `.mts` are TypeScript in source trees and MPEG transport streams in
  // recording folders; the size/name check keeps the Kind row honest.
  if (isTransportStream(entry)) return "MPEG-TS 视频";
  if (!entry.ext) return "文件";
  return KIND_LABELS[entry.ext] ?? `${entry.ext.toUpperCase()} 文件`;
}

export function basename(target: string): string {
  const normalized = target.replace(/[\\/]+$/, "");
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] || normalized;
}

export function parentPath(target: string, platform: string): string | null {
  if (!target) return null;
  if (target.startsWith("archive://")) {
    return archiveParent(target);
  }
  if (platform === "win32") {
    const normalized = target.replace(/\\+$/, "");
    if (/^[a-zA-Z]:$/.test(normalized)) return null;
    if (/^\\\\[^\\]+\\[^\\]+$/.test(normalized)) return null;
    const index = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
    if (index < 0) return null;
    const parent = normalized.slice(0, index);
    if (/^[a-zA-Z]:$/.test(parent)) return `${parent}\\`;
    return parent || null;
  }
  if (target === "/") return null;
  const normalized = target.replace(/\/+$/, "");
  const index = normalized.lastIndexOf("/");
  return index <= 0 ? "/" : normalized.slice(0, index);
}

export interface PathSegment {
  label: string;
  path: string;
}

export function splitPath(target: string, platform: string): PathSegment[] {
  if (!target) return [];

  if (platform === "win32") {
    if (/^\\\\[^\\]+\\[^\\]+/.test(target)) {
      const [server, share, ...rest] = target.replace(/\\+$/, "").split("\\").filter(Boolean);
      const segments: PathSegment[] = [];
      let acc = `\\\\${server}\\${share}`;
      segments.push({ label: `${server}\\${share}`, path: acc });
      for (const part of rest) {
        acc = `${acc}\\${part}`;
        segments.push({ label: part, path: acc });
      }
      return segments;
    }

    const match = /^([a-zA-Z]:)[\\/]/.exec(target);
    if (!match) return [{ label: target, path: target }];

    const drive = match[1] as string;
    const root = `${drive}\\`;
    const rest = target.slice(root.length).split(/[\\/]/).filter(Boolean);
    const segments: PathSegment[] = [{ label: drive, path: root }];
    let acc = root;
    for (const part of rest) {
      acc = acc.endsWith("\\") ? acc + part : `${acc}\\${part}`;
      segments.push({ label: part, path: acc });
    }
    return segments;
  }

  const segments: PathSegment[] = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of target.split("/").filter(Boolean)) {
    acc = `${acc}/${part}`;
    segments.push({ label: part, path: acc });
  }
  return segments;
}

export function samePath(
  a: string,
  b: string,
  platform: string,
): boolean {
  if (platform === "win32") return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

export function startsWithPath(
  target: string,
  parent: string,
  platform: string,
): boolean {
  const left = platform === "win32" ? target.toLowerCase() : target;
  const right = platform === "win32" ? parent.toLowerCase() : parent;
  return left === right || left.startsWith(right.endsWith("\\") || right.endsWith("/") ? right : `${right}${platform === "win32" ? "\\" : "/"}`);
}

export function compareEntriesForSort(
  a: EntryDto,
  b: EntryDto,
  key: SortKey,
  direction: SortDirection,
  foldersFirst = true,
): number {
  if (foldersFirst && a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
  const factor = direction === "asc" ? 1 : -1;

  switch (key) {
    case "date":
      return (a.mtimeMs - b.mtimeMs) * factor;
    case "size":
      return (a.size - b.size) * factor;
    case "kind": {
      const left = a.kind === "directory" ? "" : a.ext;
      const right = b.kind === "directory" ? "" : b.ext;
      return collator.compare(left, right) * factor;
    }
    case "name":
    default:
      return collator.compare(a.name, b.name) * factor;
  }
}

export function sortEntries(
  entries: EntryDto[],
  key: SortKey,
  direction: SortDirection,
  foldersFirst = true,
): EntryDto[] {
  return [...entries].sort((a, b) =>
    compareEntriesForSort(a, b, key, direction, foldersFirst),
  );
}

/**
 * The grid, the list and the store's selection math all sort the same array.
 * Caching by array identity + sort field means 87k entries are ordered once per
 * change instead of once per view.
 */
const sortCache = new WeakMap<EntryDto[], Map<string, EntryDto[]>>();

export function sortEntriesCached(
  entries: EntryDto[],
  key: SortKey,
  direction: SortDirection,
  foldersFirst = true,
): EntryDto[] {
  let byKey = sortCache.get(entries);
  if (!byKey) {
    byKey = new Map();
    sortCache.set(entries, byKey);
  }

  const cacheKey = `${key}:${direction}:${foldersFirst ? "dirs" : "mixed"}`;
  const hit = byKey.get(cacheKey);
  if (hit) return hit;

  const sorted = sortEntries(entries, key, direction, foldersFirst);
  byKey.set(cacheKey, sorted);
  return sorted;
}

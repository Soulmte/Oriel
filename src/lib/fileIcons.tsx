import type { ComponentType } from "react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import type { EntryDto } from "@oriel/shared";
import type { SFIconProps } from "sf-symbols-lib/dualtone";
import {
  SFAppFill,
  SFArchiveboxFill,
  SFArrowDownCircleFill,
  SFCubeFill,
  SFChevronLeftForwardslashChevronRight,
  SFCupAndHeatWavesFill,
  SFCurlybraces,
  SFEllipsisCurlybraces,
  SFCylinderFill,
  SFCylinderSplit1x2Fill,
  SFDocumentFill,
  SFExternaldriveFill,
  SFFilmFill,
  SFGearshapeFill,
  SFKeyFill,
  SFLink,
  SFMusicNote,
  SFPhotoFill,
  SFPhotoStackFill,
  SFTablecellsFill,
  SFTextformat,
} from "sf-symbols-lib/dualtone";
import {
  siAstro,
  siC,
  siClojure,
  siCmake,
  siCplusplus,
  siCss,
  siDart,
  siDocker,
  siDotnet,
  siElixir,
  siElm,
  siBlender,
  siErlang,
  siFishshell,
  siGit,
  siGnubash,
  siGradle,
  siFortran,
  siGo,
  siHaskell,
  siHtml5,
  siJavascript,
  siJson,
  siJulia,
  siJupyter,
  siKotlin,
  siLess,
  siLua,
  siMake,
  siNim,
  siNixos,
  siMysql,
  siPhp,
  siPython,
  siR,
  siRuby,
  siRust,
  siSass,
  siScala,
  siShell,
  siSolidity,
  siTerraform,
  siSqlite,
  siSvelte,
  siSwift,
  siTailwindcss,
  siToml,
  siTypescript,
  siWebassembly,
  siZig,
  siVite,
  siVuedotjs,
  siXml,
  siYaml,
} from "simple-icons";
import { Thumbnail } from "../components/files/Thumbnail";
import { FolderIcon } from "../components/files/FolderIcon";
import { useLocationIcon } from "../hooks/useLocationIcon";
import { useFolderHasContent } from "../hooks/useFolderState";
import { isTransportStream } from "./fileTypes";

type SFIcon = ComponentType<SFIconProps>;

/**
 * Two icon languages, the same restraint Finder uses:
 *
 * - Documents and source files share one Office-style page; source files add a
 *   language-coloured badge/monogram instead of a wall of brand logos.
 * - A few project files (package.json, Dockerfile, .gitignore…) keep their real
 *   brand logo, because the name is the identity there.
 */
type BadgeContent =
  | { kind: "label"; text: string }
  | { kind: "symbol"; Icon: SFIcon };

type FileVisual =
  | { kind: "page"; background: string; content: BadgeContent }
  | { kind: "brand"; path: string; color: string }
  | { kind: "glyph"; Icon: SFIcon; color: string }
  /** A page with a stitched zipper, for archives. */
  | { kind: "archive"; label: string }
  /** A page with a drawn motif for a common, distinctive format family. */
  | { kind: "emblem"; design: "font" | "disc" | "database" | "key"; color: string };

function doc(text: string, background: string): FileVisual {
  return { kind: "page", background, content: { kind: "label", text } };
}

function media(Icon: SFIcon, background: string): FileVisual {
  return { kind: "page", background, content: { kind: "symbol", Icon } };
}

/**
 * Several brands (Next.js, GitHub, Unity…) are nearly black. On a dark window
 * that logo disappears, so very dark colours are lifted towards grey while
 * keeping the hue.
 */
function readable(color: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.replace("#", "#"));
  if (!match) return color;
  const value = Number.parseInt(match[1] as string, 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luminance >= 56) return `#${match[1]}`;

  const lift = (channel: number) =>
    Math.round(channel + (255 - channel) * 0.45)
      .toString(16)
      .padStart(2, "0");
  return `#${lift(r)}${lift(g)}${lift(b)}`;
}

function brand(
  icon: { path: string; hex: string },
  color?: string,
): FileVisual {
  return { kind: "brand", path: icon.path, color: readable(color ?? `#${icon.hex}`) };
}

/** A plain coloured symbol — used where no single brand fits (e.g. "SQL"). */
function glyph(Icon: SFIcon, color: string): FileVisual {
  return { kind: "glyph", Icon, color };
}

/** Archives get their own zippered page so they never read as another document. */
function archive(ext: string): FileVisual {
  return { kind: "archive", label: ext.toUpperCase().slice(0, 3) };
}

/** The dominant colour of a visual, used for badges and menu icons. */
function accentOf(visual: FileVisual): string {
  switch (visual.kind) {
    case "page":
      return visual.background;
    case "brand":
    case "glyph":
      return visual.color;
    case "archive":
      return "#c9942f";
    case "emblem":
      return visual.color;
  }
}

const documentVisual = media(SFDocumentFill, "#6f7278");

const nameVisuals: Record<string, FileVisual> = {
  "package.json": brand(siJson, "#cfcf4a"),
  "package-lock.json": doc("N", "#cb3837"),
  "pnpm-lock.yaml": brand(siYaml),
  "yarn.lock": doc("Y", "#2c8ebb"),
  "bun.lockb": doc("B", "#8a8d93"),
  "cargo.lock": doc("C", "#a14b2a"),
  "cargo.toml": brand(siToml, "#c4682f"),
  "go.mod": brand(siGo),
  "go.sum": brand(siGo),
  "tsconfig.json": brand(siTypescript),
  "vite.config.ts": brand(siVite),
  "vite.config.js": brand(siVite),
  "tailwind.config.ts": brand(siTailwindcss),
  "tailwind.config.js": brand(siTailwindcss),
  "tauri.conf.json": brand(siJson, "#cfcf4a"),
  "dockerfile": brand(siDocker),
  "makefile": brand(siMake),
  "cmakelists.txt": brand(siCmake, "#2b6cb0"),
  ".gitignore": brand(siGit),
  ".gitattributes": brand(siGit),
  ".editorconfig": media(SFGearshapeFill, "#6f7278"),
  ".npmrc": doc("N", "#cb3837"),
  ".dockerignore": brand(siDocker),
  "readme.md": doc("M", "#8a8d93"),
  license: doc("L", "#8a8d93"),
};

const extVisuals: Record<string, FileVisual> = {
  // Plain text and notes
  txt: doc("TXT", "#8a8d93"),
  log: doc("L", "#6f7278"),
  tex: doc("T", "#3d8f6d"),
  srt: doc("S", "#6f7278"),
  vtt: doc("V", "#6f7278"),
  ass: doc("A", "#6f7278"),

  // Markdown family — Word-style page with a grey "M"
  md: doc("MD", "#8a8d93"),
  mdx: doc("MDX", "#8a8d93"),
  rst: doc("R", "#8a8d93"),
  adoc: doc("A", "#8a8d93"),

  // Office documents (the shell icon normally wins; these are the fallback)
  pdf: doc("P", "#d9382c"),
  doc: doc("W", "#2b579a"),
  docx: doc("W", "#2b579a"),
  docm: doc("W", "#2b579a"),
  dot: doc("W", "#2b579a"),
  dotx: doc("W", "#2b579a"),
  rtf: doc("W", "#2b579a"),
  odt: doc("W", "#2b579a"),
  pages: doc("P", "#2b579a"),
  xls: doc("X", "#217346"),
  xlsx: doc("X", "#217346"),
  xlsm: doc("X", "#217346"),
  xlsb: doc("X", "#217346"),
  csv: doc("X", "#217346"),
  ods: doc("X", "#217346"),
  numbers: doc("N", "#217346"),
  ppt: doc("P", "#d04423"),
  pptx: doc("P", "#d04423"),
  pptm: doc("P", "#d04423"),
  pps: doc("P", "#d04423"),
  ppsx: doc("P", "#d04423"),
  odp: doc("P", "#d04423"),
  key: doc("K", "#d04423"),

  // Ebooks
  epub: doc("E", "#1a9e94"),
  mobi: doc("E", "#1a9e94"),
  azw: doc("E", "#1a9e94"),
  azw3: doc("E", "#1a9e94"),
  fb2: doc("E", "#1a9e94"),
  djvu: doc("D", "#1a9e94"),
  chm: doc("C", "#1a9e94"),

  // Images
  png: media(SFPhotoFill, "#e0556b"),
  jpg: media(SFPhotoFill, "#e0556b"),
  jpeg: media(SFPhotoFill, "#e0556b"),
  jfif: media(SFPhotoFill, "#e0556b"),
  gif: media(SFPhotoFill, "#e0556b"),
  webp: media(SFPhotoFill, "#e0556b"),
  avif: media(SFPhotoFill, "#e0556b"),
  bmp: media(SFPhotoFill, "#e0556b"),
  ico: media(SFPhotoFill, "#e0556b"),
  heic: media(SFPhotoFill, "#e0556b"),
  tif: media(SFPhotoFill, "#e0556b"),
  tiff: media(SFPhotoFill, "#e0556b"),
  svg: media(SFPhotoFill, "#e08a4a"),
  psd: media(SFPhotoStackFill, "#3f7bd6"),
  ai: media(SFPhotoStackFill, "#d97706"),
  eps: media(SFPhotoStackFill, "#d97706"),
  fig: media(SFPhotoStackFill, "#8b5cf6"),
  sketch: media(SFPhotoStackFill, "#d4a017"),
  xd: media(SFPhotoStackFill, "#b1479e"),

  // Video
  mp4: media(SFFilmFill, "#7c5cff"),
  mkv: media(SFFilmFill, "#7c5cff"),
  mov: media(SFFilmFill, "#7c5cff"),
  avi: media(SFFilmFill, "#7c5cff"),
  webm: media(SFFilmFill, "#7c5cff"),
  flv: media(SFFilmFill, "#7c5cff"),
  wmv: media(SFFilmFill, "#7c5cff"),
  m4v: media(SFFilmFill, "#7c5cff"),
  mpg: media(SFFilmFill, "#7c5cff"),
  mpeg: media(SFFilmFill, "#7c5cff"),

  // Audio
  mp3: media(SFMusicNote, "#e0447f"),
  wav: media(SFMusicNote, "#e0447f"),
  flac: media(SFMusicNote, "#e0447f"),
  m4a: media(SFMusicNote, "#e0447f"),
  ogg: media(SFMusicNote, "#e0447f"),
  opus: media(SFMusicNote, "#e0447f"),
  aac: media(SFMusicNote, "#e0447f"),
  wma: media(SFMusicNote, "#e0447f"),
  aiff: media(SFMusicNote, "#e0447f"),

  // Archives
  zip: archive("zip"),
  rar: archive("rar"),
  "7z": archive("7z"),
  tar: archive("tar"),
  gz: archive("gz"),
  bz2: archive("bz2"),
  xz: archive("xz"),
  zst: archive("zst"),
  cab: archive("cab"),
  deb: archive("deb"),
  rpm: archive("rpm"),

  // Executables, shortcuts, disk images
  exe: media(SFAppFill, "#2f7bff"),
  msi: media(SFAppFill, "#2f7bff"),
  msix: media(SFAppFill, "#2f7bff"),
  msixbundle: media(SFAppFill, "#2f7bff"),
  appx: media(SFAppFill, "#2f7bff"),
  apk: media(SFAppFill, "#2e9d4f"),
  ipa: media(SFAppFill, "#2e9d4f"),
  dll: media(SFGearshapeFill, "#6f7278"),
  sys: media(SFGearshapeFill, "#6f7278"),
  lnk: media(SFLink, "#2a9d9a"),
  url: media(SFLink, "#2a9d9a"),
  webloc: media(SFLink, "#2a9d9a"),
  torrent: media(SFArrowDownCircleFill, "#2a9d9a"),
  iso: media(SFExternaldriveFill, "#6f7278"),
  img: media(SFExternaldriveFill, "#6f7278"),
  vhd: media(SFExternaldriveFill, "#6f7278"),
  vhdx: media(SFExternaldriveFill, "#6f7278"),
  dmg: media(SFExternaldriveFill, "#6f7278"),

  // Markup
  html: brand(siHtml5),
  htm: brand(siHtml5),
  xhtml: brand(siHtml5),
  vue: brand(siVuedotjs),
  svelte: brand(siSvelte),
  astro: brand(siAstro),
  xml: brand(siXml),
  xsl: brand(siXml),
  xslt: brand(siXml),

  // Stylesheets
  css: brand(siCss),
  scss: brand(siSass),
  sass: brand(siSass),
  less: brand(siLess, "#5b7fc7"),
  styl: doc("S", "#b8b04a"),

  // Shell scripts
  sh: brand(siGnubash),
  bash: brand(siGnubash),
  zsh: brand(siShell, "#c9a227"),
  fish: brand(siFishshell),
  ps1: doc("PS", "#1f4f8b"),
  psm1: doc("PS", "#1f4f8b"),
  bat: doc("B", "#5a5f66"),
  cmd: doc("C", "#5a5f66"),
  vbs: doc("V", "#5a5f66"),

  // Programming languages — brand logos, no page behind them
  ts: brand(siTypescript),
  tsx: brand(siTypescript),
  mts: brand(siTypescript),
  cts: brand(siTypescript),
  js: brand(siJavascript),
  jsx: brand(siJavascript),
  mjs: brand(siJavascript),
  cjs: brand(siJavascript),
  json: brand(siJson, "#cfcf4a"),
  jsonc: brand(siJson, "#cfcf4a"),
  json5: brand(siJson, "#cfcf4a"),
  py: brand(siPython),
  pyw: brand(siPython),
  pyi: brand(siPython),
  rs: brand(siRust, "#dea584"),
  go: brand(siGo),
  java: doc("JAV", "#e76f00"),
  jar: doc("JAR", "#e76f00"),
  kt: brand(siKotlin),
  kts: brand(siKotlin),
  swift: brand(siSwift),
  cs: brand(siDotnet),
  c: brand(siC, "#8fa9c9"),
  h: brand(siC, "#8fa9c9"),
  cpp: brand(siCplusplus, "#2f7bbf"),
  cc: brand(siCplusplus, "#2f7bbf"),
  cxx: brand(siCplusplus, "#2f7bbf"),
  hpp: brand(siCplusplus, "#2f7bbf"),
  hh: brand(siCplusplus, "#2f7bbf"),
  php: brand(siPhp),
  rb: brand(siRuby),
  lua: brand(siLua, "#4a76c4"),
  dart: brand(siDart),
  r: brand(siR),
  hs: brand(siHaskell, "#8f7cc0"),
  elm: brand(siElm),
  ex: brand(siElixir),
  exs: brand(siElixir),
  erl: brand(siErlang, "#c62828"),
  clj: brand(siClojure),
  scala: brand(siScala, "#d94a3d"),
  asm: doc("ASM", "#4a4f57"),
  s: doc("ASM", "#4a4f57"),
  ipynb: brand(siJupyter),

  // Data and databases
  sql: glyph(SFCylinderSplit1x2Fill, "#5aa9c9"),
  sqlite: brand(siSqlite, "#4a9fc1"),
  sqlite3: brand(siSqlite, "#4a9fc1"),
  db: brand(siSqlite, "#4a9fc1"),
  db3: brand(siSqlite, "#4a9fc1"),
  mdb: brand(siMysql),
  parquet: doc("PQ", "#1f7a8c"),
  avro: doc("AV", "#1f7a8c"),

  // Configuration
  yaml: brand(siYaml),
  yml: brand(siYaml),
  toml: brand(siToml, "#c4682f"),
  ini: media(SFGearshapeFill, "#6d8086"),
  cfg: media(SFGearshapeFill, "#6d8086"),
  conf: media(SFGearshapeFill, "#6d8086"),
  properties: media(SFGearshapeFill, "#6d8086"),
  prefs: media(SFGearshapeFill, "#6d8086"),
  lock: media(SFGearshapeFill, "#6f7278"),

  // Fonts
  ttf: media(SFTextformat, "#6f7278"),
  otf: media(SFTextformat, "#6f7278"),
  woff: media(SFTextformat, "#6f7278"),
  woff2: media(SFTextformat, "#6f7278"),
  eot: media(SFTextformat, "#6f7278"),
};

/**
 * Extra formats on top of the table above. Kept separate so the common
 * extensions stay easy to scan, and so unknown ones can fall back to their own
 * label instead of a blank page.
 */
const moreExtVisuals: Record<string, FileVisual> = {
  // Documents
  xps: doc("XPS", "#8a5cf6"),
  oxps: doc("XPS", "#8a5cf6"),
  ofd: doc("OFD", "#8a5cf6"),
  hwp: doc("H", "#2b7cd3"),
  hwpx: doc("H", "#2b7cd3"),
  wps: doc("W", "#2b7cd3"),
  et: doc("X", "#217346"),
  dps: doc("P", "#d04423"),
  mht: brand(siHtml5),
  mhtml: brand(siHtml5),
  eml: doc("M", "#4a76c4"),
  msg: doc("M", "#4a76c4"),
  one: doc("N", "#7a3fd4"),
  vsd: doc("V", "#3955a3"),
  vsdx: doc("V", "#3955a3"),
  vsdxm: doc("V", "#3955a3"),
  drawio: doc("D", "#f08705"),
  odg: doc("D", "#3955a3"),
  indd: doc("ID", "#ff3366"),
  cbz: doc("CBZ", "#c9942f"),
  cbr: doc("CBR", "#c9942f"),

  // Images and 3D
  jxl: media(SFPhotoFill, "#e0556b"),
  heif: media(SFPhotoFill, "#e0556b"),
  svgz: media(SFPhotoFill, "#e08a4a"),
  icns: media(SFPhotoFill, "#e0556b"),
  tga: media(SFPhotoFill, "#e0556b"),
  exr: media(SFPhotoFill, "#e0556b"),
  hdr: media(SFPhotoFill, "#e0556b"),
  raw: media(SFPhotoStackFill, "#8a7f6f"),
  cr2: media(SFPhotoStackFill, "#8a7f6f"),
  cr3: media(SFPhotoStackFill, "#8a7f6f"),
  nef: media(SFPhotoStackFill, "#8a7f6f"),
  arw: media(SFPhotoStackFill, "#8a7f6f"),
  dng: media(SFPhotoStackFill, "#8a7f6f"),
  orf: media(SFPhotoStackFill, "#8a7f6f"),
  rw2: media(SFPhotoStackFill, "#8a7f6f"),
  kra: media(SFPhotoStackFill, "#7fbf5f"),
  xcf: media(SFPhotoStackFill, "#6f9a87"),
  blend: glyph(SFCubeFill, "#e87d0d"),
  obj: glyph(SFCubeFill, "#7f8ad0"),
  fbx: glyph(SFCubeFill, "#7f8ad0"),
  stl: glyph(SFCubeFill, "#7f8ad0"),
  glb: glyph(SFCubeFill, "#7f8ad0"),
  gltf: glyph(SFCubeFill, "#7f8ad0"),
  "3ds": glyph(SFCubeFill, "#7f8ad0"),
  dae: glyph(SFCubeFill, "#7f8ad0"),
  ma: glyph(SFCubeFill, "#59b7a8"),
  mb: glyph(SFCubeFill, "#59b7a8"),

  // Video / audio
  m2ts: media(SFFilmFill, "#7c5cff"),
  vob: media(SFFilmFill, "#7c5cff"),
  rmvb: media(SFFilmFill, "#7c5cff"),
  "3gp": media(SFFilmFill, "#7c5cff"),
  ogv: media(SFFilmFill, "#7c5cff"),
  m3u8: media(SFFilmFill, "#7c5cff"),
  mid: media(SFMusicNote, "#e0447f"),
  midi: media(SFMusicNote, "#e0447f"),
  amr: media(SFMusicNote, "#e0447f"),
  ape: media(SFMusicNote, "#e0447f"),
  wv: media(SFMusicNote, "#e0447f"),
  m4b: media(SFMusicNote, "#e0447f"),
  aif: media(SFMusicNote, "#e0447f"),
  aifc: media(SFMusicNote, "#e0447f"),
  dsf: media(SFMusicNote, "#e0447f"),
  dff: media(SFMusicNote, "#e0447f"),
  cda: media(SFMusicNote, "#e0447f"),

  // Archives and disk images
  zipx: archive("zipx"),
  lz: archive("lz"),
  lz4: archive("lz4"),
  lzma: archive("lzma"),
  arj: archive("arj"),
  zpaq: archive("zpaq"),
  xar: archive("xar"),
  pkg: archive("pkg"),
  xapk: archive("xapk"),
  apks: media(SFArchiveboxFill, "#2e9d4f"),
  vmdk: media(SFExternaldriveFill, "#6f7278"),
  vdi: media(SFExternaldriveFill, "#6f7278"),
  qcow2: media(SFExternaldriveFill, "#6f7278"),
  wim: media(SFExternaldriveFill, "#6f7278"),
  esd: media(SFExternaldriveFill, "#6f7278"),
  swm: media(SFExternaldriveFill, "#6f7278"),

  // Shells and shortcuts
  appref: media(SFLink, "#2a9d9a"),
  "appref-ms": media(SFLink, "#2a9d9a"),
  desktop: media(SFLink, "#2a9d9a"),
  website: media(SFLink, "#2a9d9a"),
  webloc2: media(SFLink, "#2a9d9a"),

  // Keys and certificates
  pem: glyph(SFKeyFill, "#c9a227"),
  crt: glyph(SFKeyFill, "#c9a227"),
  cer: glyph(SFKeyFill, "#c9a227"),
  der: glyph(SFKeyFill, "#c9a227"),
  key: glyph(SFKeyFill, "#c9a227"),
  pub: glyph(SFKeyFill, "#c9a227"),
  ppk: glyph(SFKeyFill, "#c9a227"),
  p12: glyph(SFKeyFill, "#c9a227"),
  pfx: glyph(SFKeyFill, "#c9a227"),
  gpg: glyph(SFKeyFill, "#c9a227"),
  asc: glyph(SFKeyFill, "#c9a227"),
  sig: glyph(SFKeyFill, "#c9a227"),
  csr: glyph(SFKeyFill, "#c9a227"),

  // Project and build files
  plist: media(SFGearshapeFill, "#6d8086"),
  reg: media(SFGearshapeFill, "#6d8086"),
  inf: media(SFGearshapeFill, "#6d8086"),
  manifest: media(SFGearshapeFill, "#6d8086"),
  sln: doc("SLN", "#7a3fd4"),
  csproj: brand(siDotnet),
  vbproj: brand(siDotnet),
  fsproj: brand(siDotnet),
  vcxproj: brand(siCplusplus, "#2f7bbf"),
  props: media(SFGearshapeFill, "#6d8086"),
  targets: media(SFGearshapeFill, "#6d8086"),
  nuspec: media(SFGearshapeFill, "#6d8086"),
  resx: media(SFGearshapeFill, "#6d8086"),
  xaml: doc("X", "#2f7bbf"),
  qml: doc("Q", "#41cd52"),
  kv: doc("KV", "#41cd52"),
  env: doc("ENV", "#d4b93c"),
  editorconfig: media(SFGearshapeFill, "#6d8086"),
  tf: brand(siTerraform),
  tfvars: brand(siTerraform),
  hcl: brand(siTerraform),
  nix: brand(siNixos),
  dhall: doc("DH", "#8a5cf6"),
  gradle: brand(siGradle),
  groovy: doc("GRV", "#4298b8"),
  sbt: doc("SBT", "#e74f4f"),
  bzl: doc("BZL", "#43a047"),
  bazel: doc("BZL", "#43a047"),
  mk: brand(siMake),
  ninja: doc("NJ", "#6f7278"),
  cmake: brand(siCmake, "#2b6cb0"),

  // Languages without a bundled logo
  cshtml: doc("CS", "#68217a"),
  razor: doc("RZ", "#68217a"),
  vb: doc("VB", "#68217a"),
  fs: brand(siDotnet),
  fsx: brand(siDotnet),
  jl: brand(siJulia),
  nim: brand(siNim),
  zig: brand(siZig),
  odin: doc("ODN", "#5b8fd6"),
  sol: brand(siSolidity, "#8b8b8b"),
  move: doc("MV", "#8a5cf6"),
  cairo: doc("CZ", "#8a5cf6"),
  v: doc("V", "#4a7dd6"),
  sv: doc("SV", "#4a7dd6"),
  svh: doc("SV", "#4a7dd6"),
  tcl: doc("TCL", "#4a7dd6"),
  awk: doc("AWK", "#5c8f5c"),
  sed: doc("SED", "#5c8f5c"),
  graphql: doc("GQL", "#e535ab"),
  gql: doc("GQL", "#e535ab"),
  proto: doc("PB", "#5a8fd0"),
  thrift: doc("TH", "#e8581c"),
  capnp: doc("CNP", "#c9a227"),
  wasm: brand(siWebassembly, "#654ff0"),
  wat: brand(siWebassembly, "#654ff0"),
  m: doc("M", "#8a8d93"),
  mm: doc("MM", "#8a8d93"),
  pas: doc("PAS", "#3f7ec4"),
  dpr: doc("DPR", "#3f7ec4"),
  f90: brand(siFortran, "#734f96"),
  f95: brand(siFortran, "#734f96"),
  for: brand(siFortran, "#734f96"),
  cob: doc("COB", "#005ca5"),
  cbl: doc("CBL", "#005ca5"),
  pl: doc("PL", "#3a6ea5"),
  pm: doc("PM", "#3a6ea5"),
  coffee: doc("CF", "#6f4e37"),
  cr: doc("CR", "#4a8f5c"),
  purs: doc("PS", "#1c1c1c"),
  gleam: doc("GL", "#ffaff3"),
  applescript: doc("AS", "#8a8d93"),
  scpt: doc("AS", "#8a8d93"),
  ahk: doc("AHK", "#334455"),
  nsi: doc("NSI", "#2f6f9a"),
  nsh: doc("NSH", "#2f6f9a"),
  astro2: doc("A", "#ff5d01"),

  // GPU, shader and game-engine sources
  cu: doc("CU", "#76b900"),
  cuh: doc("CU", "#76b900"),
  metal: doc("MTL", "#8e8e93"),
  glsl: doc("GL", "#5b8fd6"),
  vert: doc("VS", "#5b8fd6"),
  frag: doc("FS", "#5b8fd6"),
  geom: doc("GS", "#5b8fd6"),
  comp: doc("CS", "#5b8fd6"),
  hlsl: doc("HL", "#2f7bbf"),
  wgsl: doc("WG", "#2f6f8f"),
  gd: doc("GD", "#478cbf"),
  tscn: doc("GD", "#478cbf"),
  tres: doc("GD", "#478cbf"),
  ino: doc("INO", "#00979d"),
  pde: doc("PDE", "#006699"),
  typ: doc("TYP", "#239dad"),
  ml: doc("ML", "#ec6a00"),
  mli: doc("ML", "#ec6a00"),
  re: doc("RE", "#d33a31"),
  rkt: doc("RKT", "#9e1b32"),
  scm: doc("SCM", "#7a5aa6"),
  lisp: doc("LSP", "#8a5cf6"),
  el: doc("EL", "#8a5cf6"),
  au3: doc("AU3", "#0d6efd"),
  vhdl: doc("VHD", "#8a5cf6"),

  // Data and notebooks
  rmd: brand(siR),
  qmd: doc("QMD", "#4a7dd6"),
  feather: doc("FT", "#e08a4a"),
  orc: doc("ORC", "#217346"),
  h5: doc("H5", "#5aa9c9"),
  hdf5: doc("H5", "#5aa9c9"),
  nc: doc("NC", "#5aa9c9"),
  mat: glyph(SFTablecellsFill, "#c9803a"),
  sav: glyph(SFTablecellsFill, "#c9803a"),
  dta: glyph(SFTablecellsFill, "#c9803a"),
  tsv: glyph(SFTablecellsFill, "#217346"),
  arrow: doc("AR", "#5aa9c9"),
  sas7bdat: doc("SAS", "#1f6fb2"),

  // Fonts, subtitles, geo
  ttc: media(SFTextformat, "#6f7278"),
  pfb: media(SFTextformat, "#6f7278"),
  pfm: media(SFTextformat, "#6f7278"),
  fon: media(SFTextformat, "#6f7278"),
  sub: doc("SUB", "#6f7278"),
  ssa: doc("SSA", "#6f7278"),
  ttml: doc("TTL", "#6f7278"),
  sbv: doc("SBV", "#6f7278"),
  ics: doc("ICS", "#c94f4f"),
  vcf: doc("VCF", "#4a7dd6"),
  gpx: doc("GPX", "#4a8f5c"),
  kml: doc("KML", "#4a8f5c"),
  kmz: doc("KMZ", "#4a8f5c"),
};

// Long-tail formats from the icon corpus: files that still deserve a
// deliberate glyph instead of a hash-coloured monogram.
Object.assign(moreExtVisuals, {
  lockb: media(SFCurlybraces, "#cbcb41"),
  mod: media(SFMusicNote, "#e0447f"),
  sum: doc("SUM", "#6b7280"),
  "custom-ext": documentVisual,
  unknownformat: documentVisual,
  "файл": documentVisual,
  "数据": documentVisual,
});

/**
 * Families common enough to deserve their own drawn motif instead of a letter
 * badge: fonts, disc images, databases and keys/certificates. They keep the
 * document page shape so they still belong to the same family.
 */
const EMBLEM_FAMILIES: Array<{
  design: "font" | "disc" | "database" | "key";
  color: string;
  extensions: string[];
}> = [
  {
    design: "font",
    color: "#3a3a3c",
    extensions: ["ttf", "otf", "ttc", "woff", "woff2", "eot", "fon", "pfb", "pfm"],
  },
  {
    design: "disc",
    color: "#7c8aa5",
    extensions: ["iso", "img", "dmg", "vhd", "vhdx", "vdi", "vmdk", "qcow2", "wim", "esd", "swm"],
  },
  {
    design: "database",
    color: "#2aa198",
    extensions: [
      "db", "sqlite", "sqlite3", "db3", "mdb", "parquet", "sas7bdat", "hdf5", "h5",
      "avro", "orc", "arrow", "dta", "sav", "mat",
    ],
  },
  {
    design: "key",
    color: "#c9a227",
    extensions: [
      "pem", "key", "pfx", "p12", "crt", "cer", "csr", "der", "ppk", "gpg", "sig", "asc",
    ],
  },
];

for (const family of EMBLEM_FAMILIES) {
  for (const extension of family.extensions) {
    extVisuals[extension] = {
      kind: "emblem",
      design: family.design,
      color: family.color,
    };
  }
}

/**
 * Formats whose name is too long for a badge use their own symbol instead:
 * `{}` for the JSON family, `</>` for markup, the cup for Java archives.
 */
const SYMBOL_BADGES: Record<string, SFIcon> = {
  json: SFCurlybraces,
  json5: SFCurlybraces,
  jsonc: SFEllipsisCurlybraces,
  html: SFChevronLeftForwardslashChevronRight,
  htm: SFChevronLeftForwardslashChevronRight,
  xhtml: SFChevronLeftForwardslashChevronRight,
  java: SFCupAndHeatWavesFill,
  jar: SFCupAndHeatWavesFill,
};

/** Compact badge text for extension-based icons (uppercase, <=3 chars). */
const BADGE_LABELS: Record<string, string> = {
  txt: "TXT",
  md: "MD",
  mdx: "MDX",
  ts: "TS",
  tsx: "TSX",
  js: "JS",
  jsx: "JSX",
  // Long names read better as their language's own punctuation.
  json: "{}",
  json5: "{}",
  jsonc: "{}",
  html: "<>",
  htm: "<>",
  css: "CSS",
  scss: "SCS",
  py: "PY",
  rs: "RS",
  go: "GO",
  java: "JAV",
  sh: "SH",
  ps1: "PS1",
  yml: "YML",
  yaml: "YML",
  toml: "TML",
  xml: "XML",
  csv: "CSV",
  sql: "SQL",
  bat: "BAT",
  ini: "INI",
  jar: "JAR",
  kt: "KT",
  kts: "KTS",
  jl: "JL",
  rb: "RB",
  php: "PHP",
  cs: "CS",
  fs: "FS",
  fsx: "FSX",
  c: "C",
  h: "H",
  cpp: "CPP",
  cc: "CPP",
  cxx: "CPP",
  hpp: "HPP",
  hh: "HH",
  m: "M",
  mm: "MM",
  swift: "SWI",
  dart: "DRT",
  lua: "LUA",
  r: "R",
  hs: "HS",
  elm: "ELM",
  ex: "EX",
  exs: "EXS",
  erl: "ERL",
  clj: "CLJ",
  scala: "SCL",
  asm: "ASM",
  s: "ASM",
  vue: "VUE",
  svelte: "SVL",
  astro: "AST",
  less: "LES",
  sass: "SAS",
  styl: "STY",
  bash: "BSH",
  zsh: "ZSH",
  fish: "FSH",
  wasm: "WAS",
  wat: "WAT",
  nim: "NIM",
  zig: "ZIG",
  sol: "SOL",
  nix: "NIX",
  tf: "TF",
  gradle: "GRD",
  ipynb: "IPY",
  sqlite: "SQL",
  sqlite3: "SQL",
  db: "DB",
  db3: "DB",
  mdb: "MDB",
  parquet: "PRQ",
  arrow: "ARO",
  cairo: "CRO",
  coffee: "CF",
  graphql: "GQL",
  gql: "GQL",
  avro: "AVR",
  xsl: "XSL",
  xslt: "XSL",
  xhtml: "<>",
  psm1: "PS1",
  vbs: "VBS",
  dot: "DOT",
  dotx: "W",
  docm: "W",
  xlsm: "X",
  xlsb: "X",
};

const FALLBACK_BADGES = [
  "#6f7278",
  "#5d7f9e",
  "#7b6f9e",
  "#9e7a6f",
  "#5f8f7d",
  "#9e6f7a",
];

/** Every format gets a badge: unknown extensions show their own letters. */
function fallbackVisual(ext: string): FileVisual {
  if (!ext) return documentVisual;
  const label = ext.slice(0, 3).toUpperCase();
  let hash = 0;
  for (const char of ext) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return doc(label, FALLBACK_BADGES[hash % FALLBACK_BADGES.length] as string);
}

function visualFor(entry: EntryDto): FileVisual {
  // Resolution order mirrors what Finder does with UTIs: an exact project name
  // wins, then a file-level ambiguity the suffix cannot answer, then the
  // extension table, then a monogram. `isTransportStream` is the only
  // ambiguity we can settle from a listing (size/release name), so a large
  // `.ts` is a video while a source module stays TypeScript.
  const lower = entry.name.toLowerCase();
  const named = nameVisuals[lower];
  if (named) return named;

  if (lower === ".env" || lower.startsWith(".env.")) return doc("E", "#d4b93c");
  if (lower.startsWith("tsconfig.")) return nameVisuals["tsconfig.json"] ?? documentVisual;
  if (lower.startsWith("vite.config.")) return nameVisuals["vite.config.ts"] ?? documentVisual;
  if (lower.startsWith("tailwind.config.")) {
    return nameVisuals["tailwind.config.ts"] ?? documentVisual;
  }
  if (lower.startsWith("tauri.conf.")) return nameVisuals["tauri.conf.json"] ?? documentVisual;

  if (isTransportStream(entry)) return media(SFFilmFill, "#7c5cff");

  if (!entry.ext) return documentVisual;
  const visual = extVisuals[entry.ext] ?? moreExtVisuals[entry.ext];
  if (!visual) return fallbackVisual(entry.ext);

  const symbol = SYMBOL_BADGES[entry.ext];
  if (symbol) {
    return {
      kind: "page",
      background: accentOf(visual),
      content: { kind: "symbol", Icon: symbol },
    };
  }

  return toBadgePage(visual, entry.ext);
}

/**
 * Whether an extension has an explicit visual instead of the hash-coloured
 * monogram. Used by the icon coverage check over a sample corpus.
 */
export function hasExplicitVisual(ext: string): boolean {
  const key = ext.toLowerCase();
  return key in extVisuals || key in moreExtVisuals;
}

/**
 * Page + letter badge for *any* extension, even the ones that normally use a
 * brand logo. The toolbar's "新建" menu uses this so a new .ts/.json file looks
 * like the file it creates instead of a generic document.
 */
function badgeLabel(ext: string): string {
  const key = ext.toLowerCase();
  const known = BADGE_LABELS[key] ?? key.toUpperCase();
  // A fourth character makes the badge wider than the page; symbols or three
  // letters keep every icon the same footprint.
  return known.slice(0, 3);
}

/**
 * Turns a brand-logo / symbol visual into the same white page + letter badge
 * the rest of the listing uses (the brand colour becomes the badge colour).
 * A folder of mixed code files then reads as one family instead of a wall of
 * distinct logos.
 */
function toBadgePage(visual: FileVisual, ext: string): FileVisual {
  // Category symbols (key, cube, drive, table…) carry meaning, so they stay.
  if (visual.kind !== "brand") return visual;
  return {
    kind: "page",
    background: visual.color,
    content: { kind: "label", text: badgeLabel(ext) },
  };
}

export function formatBadgeVisual(ext: string): FileVisual {
  const key = ext.toLowerCase();
  const known = extVisuals[key] ?? moreExtVisuals[key];

  const background = known
    ? accentOf(known)
    : (FALLBACK_BADGES[key.length % FALLBACK_BADGES.length] as string);

  const symbol = SYMBOL_BADGES[key];
  if (symbol) {
    return { kind: "page", background, content: { kind: "symbol", Icon: symbol } };
  }

  return {
    kind: "page",
    background,
    content: { kind: "label", text: badgeLabel(key) },
  };
}

/** Menu-sized icon for a file type, matching the listing's design. */
export function FormatIcon({ ext, size = 18 }: { ext: string; size?: number }) {
  const visual = formatBadgeVisual(ext);
  if (visual.kind !== "page") return null;
  return <PageIcon visual={visual} size={size} />;
}

/**
 * Badge label colour: white on dark badges (Word blue), near-black on light
 * ones (JavaScript yellow) — otherwise the letters wash out.
 */
function contrastText(background: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(background);
  if (!match) return "#ffffff";
  const value = Number.parseInt(match[1] as string, 16);
  const luminance =
    (0.2126 * ((value >> 16) & 0xff) +
      0.7152 * ((value >> 8) & 0xff) +
      0.0722 * (value & 0xff)) /
    255;
  return luminance > 0.62 ? "#1b1b1d" : "#ffffff";
}

/** White page + folded corner + faint content lines + coloured badge. */
function PageIcon({
  visual,
  size,
  className,
}: {
  visual: Extract<FileVisual, { kind: "page" }>;
  size: number;
  className?: string;
}) {
  // Shell icons are drawn at 0.86 of the box (they arrive pre-trimmed), so the
  // generated page uses the same visual size — otherwise .md/.txt looked bigger.
  const art = size * 0.86;
  /** Keeps the page + badge composite the same footprint as a Shell icon. */
  const inset = (size - art) / 2;
  // Proportions copied from the Windows file icon family so a generated page
  // lines up with the Office/PDF icons the Shell hands back.
  const pageWidth = art * 0.82;
  const pageHeight = art * 0.94;
  const pageTop = inset + (art - pageHeight) / 2;
  const fold = Math.max(3, Math.round(art * 0.2));
  const badge = Math.round(art * 0.51);
  const badgeLeft = inset + art * 0.06;
  const radius = Math.max(2, Math.round(art * 0.06));
  const line = Math.max(2, Math.round(art * 0.055));
  const lineRight = art * 0.08;

  const fullLabel = visual.content.kind === "label" ? visual.content.text : "";
  /**
   * Badge text degrades gracefully with icon size: the list shows an Office-like
   * single letter (a 4-letter label at 18px is a smudge), the grid shows two,
   * and only large tiles spell the whole thing out.
   */
  const punctuation =
    fullLabel.length > 0 && !/[A-Za-z0-9]/.test(fullLabel);
  // `{}` / `<>` are already short: keep both halves even at list sizes.
  const label = punctuation
    ? fullLabel
    : size < 24
      ? fullLabel.slice(0, 1)
      : size < 32
        ? fullLabel.slice(0, 2)
        : fullLabel;
  const labelLength = label.length;
  /** Punctuation badges ({}, <>) need a little more size and breathing room. */
  const punctuationOnly = punctuation;

  /** Single letters keep the Office look; longer labels share one size. */
  const labelSize =
    labelLength === 0
      ? 0
      : punctuationOnly
        ? badge * 0.52
        : labelLength === 1
          ? badge * 0.58
          : labelLength === 2
            ? badge * 0.44
            : badge * 0.42;
  /**
   * Rough advance width of an uppercase glyph (0.58em) plus even padding, capped
   * so a 4-letter badge never turns into a banner.
   */
  const labelWidth =
    labelLength <= 2
      ? badge
      : Math.min(
          badge * 1.42,
          Math.max(badge, Math.round(labelLength * labelSize * 0.58 + badge * 0.3)),
        );

  return (
    <span
      className={clsx("relative shrink-0", className)}
      style={{
        width: size,
        height: size,
        filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.16))",
      }}
    >
      {/* Page */}
      <span
        className="absolute"
        style={{
          top: pageTop,
          right: inset,
          height: pageHeight,
          width: pageWidth,
          background: "#ffffff",
          borderRadius: radius,
          boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.22)",
          clipPath: `polygon(0 0, calc(100% - ${fold}px) 0, 100% ${fold}px, 100% 100%, 0 100%)`,
        }}
      />

      {/* Content hints, tinted with the badge colour */}
      {[0.5, 0.62, 0.74].map((top, index) => (
        <span
          key={top}
          className="absolute"
          style={{
            right: inset + lineRight,
            top: pageTop + pageHeight * top,
            width: pageWidth * [0.5, 0.4, 0.56][index],
            height: line,
            borderRadius: 999,
            background: visual.background,
            opacity: 0.16,
          }}
        />
      ))}

      {/* Folded corner */}
      <span
        className="absolute"
        style={{
          top: pageTop,
          right: inset,
          width: fold,
          height: fold,
          background: "#e9ebf0",
          clipPath: "polygon(0 0, 100% 0, 100% 100%)",
          borderTopRightRadius: radius,
        }}
      />

      {/* Badge — Office places it vertically centred on the left edge.
          Letter height stays constant across formats; the badge only grows
          sideways by the width the text actually needs, so TS / JS / JSON /
          JAVA read as one family instead of four different styles. */}
      <span
        className="absolute grid place-items-center"
        style={{
          left: badgeLeft,
          /* Office parks the badge a hair above the page centre. */
          top: Math.round(pageTop + (pageHeight - badge) / 2 - badge * 0.05),
          width: visual.content.kind === "label" ? labelWidth : badge,
          height: badge,
          borderRadius: Math.max(3, Math.round(size * 0.13)),
          background: visual.background,
          boxShadow: "0 1px 2px rgba(0,0,0,0.22)",
        }}
      >
        {visual.content.kind === "symbol" ? (
          <visual.content.Icon
            size={Math.round(badge * 0.6)}
            aria-hidden="true"
            style={{ color: contrastText(visual.background) }}
          />
        ) : (
          <span
            className="font-semibold leading-none"
            style={{
              color: contrastText(visual.background),
              fontSize: labelSize,
              letterSpacing: punctuationOnly
                ? "0.14em"
                : labelLength >= 3
                  ? "-0.02em"
                  : undefined,
            }}
          >
            {label}
          </span>
        )}
      </span>
    </span>
  );
}

/** Language logo in its brand colour, no page behind it. */
function BrandIcon({
  visual,
  size,
  className,
}: {
  visual: Extract<FileVisual, { kind: "brand" }>;
  size: number;
  className?: string;
}) {
  return (
    <span
      className={clsx("grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.82}
        height={size * 0.82}
        aria-hidden="true"
      >
        <path d={visual.path} fill={visual.color} />
      </svg>
    </span>
  );
}

/** Plain symbol in a single colour, for formats without one canonical logo. */
function GlyphIcon({
  visual,
  size,
  className,
}: {
  visual: Extract<FileVisual, { kind: "glyph" }>;
  size: number;
  className?: string;
}) {
  const { Icon } = visual;
  return (
    <span
      className={clsx("grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <Icon
        size={Math.round(size * 0.84)}
        aria-hidden="true"
        style={{ color: visual.color }}
      />
    </span>
  );
}

/**
 * White page with a stitched zipper instead of another letter badge: an
 * archive reads as "container" at a glance, and the zipper stays legible at
 * list size where a big coloured tile just looked heavy.
 */
function ArchiveIcon({
  visual,
  size,
  className,
}: {
  visual: Extract<FileVisual, { kind: "archive" }>;
  size: number;
  className?: string;
}) {
  const art = size * 0.86;
  const inset = (size - art) / 2;
  const pageWidth = art * 0.8;
  const pageHeight = art * 0.94;
  const pageLeft = inset + (art - pageWidth) / 2;
  const pageTop = inset + (art - pageHeight) / 2;
  const fold = Math.max(3, Math.round(art * 0.2));
  const radius = Math.max(2, Math.round(art * 0.06));
  const zipperX = pageLeft + pageWidth * 0.7;
  const zipperTop = pageTop + pageHeight * 0.12;
  const zipperHeight = pageHeight * 0.76;
  const tooth = Math.max(1.2, art * 0.045);
  const teeth = Math.max(3, Math.round(zipperHeight / (tooth * 2.1)));
  const pull = Math.max(3, art * 0.14);
  return (
    <span
      className={clsx("relative shrink-0", className)}
      style={{
        width: size,
        height: size,
        filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.16))",
      }}
    >
      {/* Page */}
      <span
        className="absolute bg-white"
        style={{
          left: pageLeft,
          top: pageTop,
          width: pageWidth,
          height: pageHeight,
          borderRadius: radius,
          boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.22)",
          clipPath: `polygon(0 0, calc(100% - ${fold}px) 0, 100% ${fold}px, 100% 100%, 0 100%)`,
        }}
      />
      {/* Folded corner */}
      <span
        className="absolute bg-[#e8e8ec]"
        style={{
          left: pageLeft + pageWidth - fold,
          top: pageTop,
          width: fold,
          height: fold,
          clipPath: "polygon(0 0, 100% 100%, 0 100%)",
          borderTopRightRadius: radius,
        }}
      />
      {/* Zipper teeth, alternating either side of the stitch line */}
      {Array.from({ length: teeth }, (_, index) => (
        <span
          key={index}
          className="absolute rounded-[1px] bg-[#9a9aa0]"
          style={{
            left: zipperX + (index % 2 === 0 ? -tooth * 1.6 : 0),
            top: zipperTop + index * (zipperHeight / teeth),
            width: tooth * 1.6,
            height: tooth,
          }}
        />
      ))}
      {/* Pull tab */}
      <span
        className="absolute rounded-[2px] bg-[#b9b9c0] shadow-[0_0.5px_1px_rgba(0,0,0,0.3)]"
        style={{
          left: zipperX - tooth * 0.8,
          top: zipperTop - pull,
          width: pull * 0.9,
          height: pull,
        }}
      >
        <span
          className="absolute rounded-full bg-white"
          style={{ inset: pull * 0.28 }}
        />
      </span>
      {/* Type label */}
      <span
        className="absolute font-semibold leading-none text-[#8e8e93]"
        style={{
          left: pageLeft + pageWidth * 0.12,
          top: pageTop + pageHeight * 0.8,
          fontSize: Math.max(4.5, art * 0.13),
          letterSpacing: "-0.02em",
        }}
      >
        {visual.label}
      </span>
    </span>
  );
}
/**
 * Page with a drawn motif for a format family that is common enough to be
 * recognized at a glance: a typographic Aa, a disc, a database drum or a key.
 */
function EmblemIcon({
  visual,
  size,
  className,
}: {
  visual: Extract<FileVisual, { kind: "emblem" }>;
  size: number;
  className?: string;
}) {
  const art = size * 0.86;
  const inset = (size - art) / 2;
  const pageWidth = art * 0.82;
  const pageHeight = art * 0.94;
  const pageTop = inset + (art - pageHeight) / 2;
  const pageLeft = inset + art - pageWidth;
  const fold = Math.max(3, Math.round(art * 0.2));
  const radius = Math.max(2, Math.round(art * 0.06));
  const centerX = pageLeft + pageWidth * 0.44;
  const centerY = pageTop + pageHeight * 0.5;
  const motif = art * 0.44;

  return (
    <span
      className={clsx("relative shrink-0", className)}
      style={{
        width: size,
        height: size,
        filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.16))",
      }}
    >
      {/* Page */}
      <span
        className="absolute bg-white"
        style={{
          left: pageLeft,
          top: pageTop,
          width: pageWidth,
          height: pageHeight,
          borderRadius: radius,
          boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.22)",
          clipPath: `polygon(0 0, calc(100% - ${fold}px) 0, 100% ${fold}px, 100% 100%, 0 100%)`,
        }}
      />
      {/* Folded corner */}
      <span
        className="absolute bg-[#e8e8ec]"
        style={{
          left: pageLeft + pageWidth - fold,
          top: pageTop,
          width: fold,
          height: fold,
          clipPath: "polygon(0 0, 100% 100%, 0 100%)",
          borderTopRightRadius: radius,
        }}
      />

      {visual.design === "font" && (
        <span
          className="absolute leading-none"
          style={{
            left: pageLeft,
            width: pageWidth - fold * 0.4,
            textAlign: "center",
            top: centerY - motif * 0.55,
            color: visual.color,
            fontSize: motif * 1.02,
            fontFamily: 'Georgia, "Times New Roman", serif',
          }}
        >
          Aa
        </span>
      )}

      {visual.design === "disc" && (
        <>
          <span
            className="absolute rounded-full"
            style={{
              left: centerX - motif / 2,
              top: centerY - motif / 2,
              width: motif,
              height: motif,
              background:
                "conic-gradient(from 210deg, #c7d2fe, #a5f3fc, #fde68a, #fecdd3, #c7d2fe)",
              boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.18)",
            }}
          />
          <span
            className="absolute rounded-full bg-white"
            style={{
              left: centerX - motif * 0.14,
              top: centerY - motif * 0.14,
              width: motif * 0.28,
              height: motif * 0.28,
              boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.15)",
            }}
          />
        </>
      )}

      {visual.design === "database" && (
        <>
          {/* Drum body: horizontal shade reads as a cylinder */}
          <span
            className="absolute"
            style={{
              left: centerX - motif / 2,
              top: centerY - motif * 0.5 + motif * 0.17,
              width: motif,
              height: motif * 0.62,
              background: `linear-gradient(90deg, color-mix(in srgb, ${visual.color} 72%, black), color-mix(in srgb, ${visual.color} 52%, white) 42%, color-mix(in srgb, ${visual.color} 72%, black))`,
            }}
          />
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="absolute rounded-[50%]"
              style={{
                left: centerX - motif / 2,
                top: centerY - motif * 0.5 + index * motif * 0.31,
                width: motif,
                height: motif * 0.34,
                background:
                  index === 0
                    ? `linear-gradient(180deg, color-mix(in srgb, ${visual.color} 38%, white), ${visual.color})`
                    : `linear-gradient(180deg, ${visual.color}, color-mix(in srgb, ${visual.color} 74%, black))`,
                boxShadow:
                  index === 0
                    ? "inset 0 -1px 0 rgba(0,0,0,0.2), inset 0 1px 1px rgba(255,255,255,0.5)"
                    : "inset 0 1px 0 rgba(255,255,255,0.45)",
              }}
            />
          ))}
        </>
      )}

      {visual.design === "key" && (
        <>
          <span
            className="absolute rounded-full"
            style={{
              left: centerX - motif * 0.26,
              top: centerY - motif * 0.6,
              width: motif * 0.52,
              height: motif * 0.52,
              background: visual.color,
            }}
          />
          <span
            className="absolute rounded-full bg-white"
            style={{
              left: centerX - motif * 0.12,
              top: centerY - motif * 0.46,
              width: motif * 0.24,
              height: motif * 0.24,
            }}
          />
          <span
            className="absolute"
            style={{
              left: centerX - motif * 0.06,
              top: centerY - motif * 0.2,
              width: motif * 0.12,
              height: motif * 0.72,
              background: visual.color,
            }}
          />
          <span
            className="absolute"
            style={{
              left: centerX + motif * 0.06,
              top: centerY + motif * 0.14,
              width: motif * 0.22,
              height: motif * 0.11,
              background: visual.color,
            }}
          />
          <span
            className="absolute"
            style={{
              left: centerX + motif * 0.06,
              top: centerY + motif * 0.36,
              width: motif * 0.16,
              height: motif * 0.11,
              background: visual.color,
            }}
          />
        </>
      )}
    </span>
  );
}

/**
 * Documents the shell has an icon for still use the app's own page family:
 * Word, PDF, WinRAR and friends each draw a different shape, and a folder
 * mixing them looks assembled from three design systems. Executables and
 * shortcuts keep their real icon - that is the app's identity, like macOS.
 */
const FORCE_GENERATED_ICON = new Set([
  // 7-Zip's shell icon is a low-res bitmap; the SF archive box reads better.
  "7z",
  ...([
    "doc", "docx", "docm", "dotx", "rtf", "odt",
    "xls", "xlsx", "xlsm", "csv", "ods",
    "ppt", "pptx", "pptm", "ppsx", "odp",
    "pdf", "epub", "mobi", "azw", "azw3", "fb2", "djvu",
    "zip", "rar",
  ] as string[]).filter((ext) => ext in extVisuals || ext in moreExtVisuals),
]);

/**
 * Shell icons arrive after navigation, so the generated icon crossfades out
 * instead of being swapped in one frame. Cached data URLs are complete on
 * mount, which keeps that transition invisible on repeat visits.
 */
function ShellIcon({
  src,
  size,
  fallback,
  className,
}: {
  src: string;
  size: number;
  fallback: ReactNode;
  className?: string;
}) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  useLayoutEffect(() => {
    if (loaded) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) setLoaded(true);
  });

  return (
    <span
      className={clsx("relative grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <span
        aria-hidden="true"
        className={clsx(
          "absolute inset-0 grid place-items-center transition-opacity duration-150",
          loaded ? "opacity-0" : "opacity-100",
        )}
      >
        {fallback}
      </span>
      {/* Shell icons come trimmed to their own bounds, so drawing them at the
          full box makes Office/PDF look a size larger than the generated pages.
          Scaling to the page width keeps every icon the same visual weight. */}
      <img
        ref={imgRef}
        src={src}
        width={Math.round(size * 0.86)}
        height={Math.round(size * 0.86)}
        alt=""
        draggable={false}
        onLoad={() => setLoaded(true)}
        className={clsx(
          "relative object-contain transition-opacity duration-150",
          loaded ? "opacity-100" : "opacity-0",
        )}
        style={{ width: Math.round(size * 0.86), height: Math.round(size * 0.86) }}
      />
    </span>
  );
}

export function FileIcon({
  entry,
  size = 52,
  shellIcon,
  thumbnailUrl,
  className,
  selected = false,
}: {
  entry: EntryDto;
  size?: number;
  /** Data URL extracted from the Windows shell for shortcuts and executables. */
  shellIcon?: string;
  /** Server-rendered preview for image entries. */
  thumbnailUrl?: string;
  className?: string;
  /** Selected entries sit on an accent fill, so the folder goes white. */
  selected?: boolean;
}) {
  const locationIcon = useLocationIcon(
    entry.path,
    entry.kind === "directory",
  );
  const folderContent = useFolderHasContent(
    entry.path,
    entry.kind === "directory",
  );

  if (entry.kind === "directory") {
    if (locationIcon) {
      return (
        <locationIcon.Icon
          size={size}
          aria-hidden="true"
          className={clsx(
            "shrink-0",
            selected ? "text-white" : locationIcon.tint,
            className,
          )}
        />
      );
    }
    return (
      <FolderIcon
        size={size}
        selected={selected}
        hasContent={folderContent !== false}
        className={className}
      />
    );
  }

  const visual = visualFor(entry);
  const base =
    visual.kind === "brand" ? (
      <BrandIcon visual={visual} size={size} className={className} />
    ) : visual.kind === "glyph" ? (
      <GlyphIcon visual={visual} size={size} className={className} />
    ) : visual.kind === "archive" ? (
      <ArchiveIcon visual={visual} size={size} className={className} />
    ) : visual.kind === "emblem" ? (
      <EmblemIcon visual={visual} size={size} className={className} />
    ) : (
      <PageIcon visual={visual} size={size} className={className} />
    );

  const shell =
    shellIcon && !FORCE_GENERATED_ICON.has(entry.ext)
      ? <ShellIcon src={shellIcon} size={size} fallback={base} />
      : null;

  // A real preview beats the shell's type icon, which is only the fallback:
  // PDF, EPUB and Office documents are in both lists.
  if (thumbnailUrl) {
    return <Thumbnail url={thumbnailUrl} size={size} fallback={shell ?? base} />;
  }

  return shell ?? base;
}

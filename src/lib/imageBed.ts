export type ImageBedProvider = "github" | "gitee";

export interface ImageBedConfig {
  provider: ImageBedProvider;
  token: string;
  owner: string;
  repo: string;
  branch: string;
  pathPrefix: string;
  cdnBase: string;
}

export interface ImageBedRecord {
  id: string;
  url: string;
  path: string;
  name: string;
  provider: ImageBedProvider;
  uploadedAt: number;
}

const CONFIG_KEY = "oriel:imagebed-config";
const HISTORY_KEY = "oriel:imagebed-history";

const IMAGE_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "avif",
  "heic", "heif", "ico", "tif", "tiff",
]);

export function isImagePath(path: string): boolean {
  const clean = path.split(/[/\\]/).pop() ?? path;
  const dot = clean.lastIndexOf(".");
  if (dot <= 0) return false;
  return IMAGE_EXTENSIONS.has(clean.slice(dot + 1).toLowerCase());
}

export function imageMimeForPath(path: string): string {
  const clean = path.split(/[/\\]/).pop() ?? path;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "bmp":
      return "image/bmp";
    case "svg":
      return "image/svg+xml";
    case "avif":
      return "image/avif";
    case "heic":
    case "heif":
      return "image/heic";
    case "ico":
      return "image/x-icon";
    case "tif":
    case "tiff":
      return "image/tiff";
    default:
      return "image/png";
  }
}

export interface ParsedRepository {
  provider: ImageBedProvider;
  owner: string;
  repo: string;
  branch?: string;
  pathPrefix?: string;
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, "");
}

/**
 * Accepts GitHub/Gitee repository URLs, clone URLs, tree/blob/raw URLs and
 * jsDelivr links. Only owner/repo are mandatory; branch and path prefix are
 * filled when the URL points inside the repository.
 */
export function parseRepositoryUrl(input: string): ParsedRepository | null {
  const value = input.trim();
  if (!value) return null;

  let host = "";
  let path = "";
  const scp = value.match(/^git@([^:]+):(.+)$/i);
  if (scp) {
    host = scp[1];
    path = scp[2];
  } else {
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const url = new URL(withScheme);
      host = url.hostname;
      path = url.pathname;
    } catch {
      return null;
    }
  }

  host = host.toLowerCase().replace(/^www\./, "");
  const segments = path
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean)
    .map(decodeSegment);
  if (segments.length < 2) return null;

  if (host === "cdn.jsdelivr.net") {
    if (segments[0] !== "gh" || segments.length < 3) return null;
    const owner = segments[1];
    let repo = segments[2];
    let branch: string | undefined;
    const at = repo.lastIndexOf("@");
    if (at > 0) {
      branch = repo.slice(at + 1);
      repo = repo.slice(0, at);
    }
    repo = stripGitSuffix(repo);
    if (!owner || !repo) return null;
    return {
      provider: "github",
      owner,
      repo,
      branch,
      pathPrefix: segments.slice(3).join("/") || undefined,
    };
  }

  if (host === "raw.githubusercontent.com") {
    if (segments.length < 3) return null;
    return {
      provider: "github",
      owner: segments[0],
      repo: stripGitSuffix(segments[1]),
      branch: segments[2],
      pathPrefix: segments.slice(3).join("/") || undefined,
    };
  }

  let provider: ImageBedProvider;
  if (host === "github.com") provider = "github";
  else if (host === "gitee.com") provider = "gitee";
  else return null;

  const owner = segments[0];
  const repo = stripGitSuffix(segments[1]);
  if (!owner || !repo) return null;

  let branch: string | undefined;
  let pathPrefix: string | undefined;
  const kind = segments[2];
  if (
    (kind === "tree" || kind === "blob" || kind === "raw") &&
    segments.length >= 4
  ) {
    branch = segments[3];
    pathPrefix = segments.slice(4).join("/") || undefined;
  }

  return { provider, owner, repo, branch, pathPrefix };
}

export const DEFAULT_IMAGE_BED_CONFIG: ImageBedConfig = {
  provider: "github",
  token: "",
  owner: "",
  repo: "",
  branch: "main",
  pathPrefix: "images",
  cdnBase: "",
};

export function imageBedProviderLabel(provider: ImageBedProvider): string {
  return provider === "gitee" ? "Gitee" : "GitHub";
}

export function isImageBedConfigured(config: ImageBedConfig): boolean {
  return Boolean(config.token.trim() && config.owner.trim() && config.repo.trim());
}

export function readImageBedConfig(): ImageBedConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_IMAGE_BED_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ImageBedConfig> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_IMAGE_BED_CONFIG };
    }
    const provider = parsed.provider === "gitee" ? "gitee" : "github";
    return {
      provider,
      token: typeof parsed.token === "string" ? parsed.token : "",
      owner: typeof parsed.owner === "string" ? parsed.owner : "",
      repo: typeof parsed.repo === "string" ? parsed.repo : "",
      branch:
        typeof parsed.branch === "string" && parsed.branch.trim()
          ? parsed.branch.trim()
          : provider === "gitee"
            ? "master"
            : "main",
      pathPrefix:
        typeof parsed.pathPrefix === "string"
          ? parsed.pathPrefix
          : "images",
      cdnBase: typeof parsed.cdnBase === "string" ? parsed.cdnBase : "",
    };
  } catch {
    return { ...DEFAULT_IMAGE_BED_CONFIG };
  }
}

export function writeImageBedConfig(config: ImageBedConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // The UI keeps the in-memory copy if storage is unavailable.
  }
}

export function readImageBedHistory(): ImageBedRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const records: ImageBedRecord[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const value = item as Partial<ImageBedRecord>;
      if (typeof value.url !== "string" || !value.url.trim()) continue;
      records.push({
        id:
          typeof value.id === "string" && value.id
            ? value.id
            : `${value.url}-${records.length}`,
        url: value.url,
        path: typeof value.path === "string" ? value.path : "",
        name: typeof value.name === "string" ? value.name : "",
        provider: value.provider === "gitee" ? "gitee" : "github",
        uploadedAt:
          typeof value.uploadedAt === "number" ? value.uploadedAt : 0,
      });
      if (records.length >= 100) break;
    }
    return records;
  } catch {
    return [];
  }
}

export function writeImageBedHistory(records: ImageBedRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, 100)));
  } catch {
    // History is nice to have; the current session still shows it.
  }
}

import type {
  ApiErrorBody,
  ConflictDto,
  ConflictPolicy,
  CleanupReportDto,
  CleanupResultDto,
  DirectorySizeDto,
  DriveDetailsDto,
  DriveDto,
  EntryDto,
  FileInfoDto,
  HealthResponse,
  InstalledAppListDto,
  AppSizeInfoDto,
  LeftoverCleanResultDto,
  LeftoverReportDto,
  ListResponse,
  LockListResponse,
  NetworkBrowseDto,
  NetworkConnectionDto,
  PortableDeviceDto,
  PreviewResponse,
  RecycleListResponse,
  PortListResponse,
  ProcessListResponse,
  UpdateInfoDto,
  SearchResponse,
  SpecialFolderDto,
  SystemInfoDto,
  TaskProgressDto,
  TransferKind,
} from "@oriel/shared";
import { DEFAULT_API_BASE_URL } from "@oriel/shared";
import { SEARCH_RESULT_LIMIT } from "./searchQuery";

const BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? DEFAULT_API_BASE_URL
).replace(/\/+$/, "");

/** Only needed when the server was started with `ORIEL_TOKEN`. */
const API_TOKEN = ((import.meta.env.VITE_API_TOKEN as string | undefined) ?? "").trim();

export const API_BASE_URL = BASE_URL;

/** File/folder access control, as shown by the properties sheet. */
export interface DuplicateFileDto {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
}

export interface DuplicateGroupDto {
  hash: string;
  size: number;
  files: DuplicateFileDto[];
}

export interface DuplicateReportDto {
  groups: DuplicateGroupDto[];
  scanned: number;
  candidates: number;
  truncated: boolean;
}

/** One application returned by the Windows per-extension handler list. */
export interface OpenWithAppDto {
  /** Handler identity; passed back verbatim when invoking it. */
  id: string;
  name: string;
  /** Icon source path (usually an executable), if the shell reported one. */
  icon: string | null;
  recommended: boolean;
}

/** One volume in the persistent name-search index. */
export interface SearchIndexVolumeDto {
  root: string;
  state: "missing" | "building" | "ready" | "error";
  scanned: number;
  indexed: number;
  updatedMs: number;
  error: string | null;
  watching?: boolean;
}

export interface SearchIndexReportDto {
  volumes: SearchIndexVolumeDto[];
}

export interface ImageBedUploadPayload {
  provider: "github" | "gitee";
  token: string;
  owner: string;
  repo: string;
  branch: string;
  pathPrefix: string;
  cdnBase: string;
  filename: string;
  mime: string;
  contentBase64: string;
}

export interface AclEntryDto {
  trustee: string;
  allow: boolean;
  /** Human readable rights (`完全控制`, `修改`, …) or a hex mask. */
  rights: string;
  mask: number;
  inherited: boolean;
  inheritOnly: boolean;
}

export interface AclInfoDto {
  owner: string;
  group: string;
  elevated: boolean;
  currentUser: string;
  directory: boolean;
  entries: AclEntryDto[];
}

export type AclRights = "read" | "write" | "modify" | "full";

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(API_TOKEN ? { "X-Api-Token": API_TOKEN } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if ((error as Error | undefined)?.name === "AbortError") throw error;
    throw new ApiRequestError(
      "无法连接本地文件服务，请确认 REST 服务已启动",
      "NETWORK_ERROR",
      0,
    );
  }

  const raw = await response.text();
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = raw;
  }

  if (!response.ok) {
    const detail = (body as ApiErrorBody | null)?.error;
    throw new ApiRequestError(
      detail?.message ?? `请求失败（HTTP ${response.status}）`,
      detail?.code ?? "HTTP_ERROR",
      response.status,
    );
  }

  return body as T;
}

function post<T>(path: string, payload: unknown): Promise<T> {
  return request<T>(path, { method: "POST", body: JSON.stringify(payload) });
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    search.set(key, String(value));
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : "";
}

export const api = {
  health: () => request<HealthResponse>("/health"),

  systemInfo: () => request<SystemInfoDto>("/system/info"),

  /** Logical drives; `refresh` bypasses the server-side 30 s cache. */
  drives: (refresh = false) =>
    request<DriveDto[]>(`/drives${refresh ? "?refresh=1" : ""}`),

  /** Volume identity + physical-disk facts for the details sheet. */
  driveDetails: (path: string) =>
    request<DriveDetailsDto>(`/drives/details${query({ path })}`),

  /** Renames a fixed or removable volume label. */
  renameDrive: (path: string, label: string) =>
    post<{ ok: true }>("/drives/label", { path, label }),

  /** Ejects removable media (locks and dismounts the volume first). */
  ejectDrive: (path: string) =>
    post<{ ok: true }>("/drives/eject", { path }),

  /** Active mapped network drives. */
  network: () => request<NetworkConnectionDto[]>("/network"),

  /** The network neighbourhood tree, bounded server-side. */
  networkBrowse: () => request<NetworkBrowseDto>("/network/browse"),

  /** Maps an SMB share; the password is only forwarded to Windows. */
  networkConnect: (payload: {
    remote: string;
    local?: string;
    username?: string;
    password?: string;
    persist?: boolean;
  }) => post<NetworkConnectionDto>("/network/connect", payload),

  networkDisconnect: (local: string, force = false) =>
    post<{ ok: true }>("/network/disconnect", { local, force }),

  /** Phones and cameras attached over MTP. */
  devices: () => request<PortableDeviceDto[]>("/system/devices"),

  /** Opens This PC in Explorer, where the device contents are browsable. */
  openDeviceLocation: () =>
    post<{ ok: true }>("/system/devices/open", {}),

  special: () => request<SpecialFolderDto[]>("/special"),

  /** Installed font families, for the appearance settings. */
  fonts: () => request<{ fonts: string[] }>("/system/fonts"),

  /** Listening TCP/UDP endpoints with their owning processes. */
  ports: (refresh = false) =>
    request<PortListResponse>(`/system/ports${refresh ? "?refresh=1" : ""}`),

  /** Ends the process that owns a port. */
  killPortProcess: (pid: number) =>
    post<{ ok: true; pid: number }>("/system/ports/kill", { pid }),

  /** Every running process with memory, threads and CPU time. */
  processes: () => request<ProcessListResponse>("/system/processes"),

  /** Ends a process and its children. */
  killProcess: (pid: number) =>
    post<{ ok: true; pid: number }>("/system/processes/kill", { pid }),

  /** Processes holding a handle on a file (Windows Restart Manager). */
  locks: (path: string) =>
    request<LockListResponse>(`/system/locks${query({ path })}`),

  /** Duplicate files under one or more roots, grouped by content hash. */
  findDuplicates: (roots: string[]) =>
    post<DuplicateReportDto>("/system/duplicates", { roots }),

  /** Persistent name-index state for whole-volume searches. */
  indexStatus: () => request<SearchIndexReportDto>("/search/index/status"),

  /** Starts a background build for one root, or for every fixed drive. */
  buildIndex: (root?: string) =>
    post<SearchIndexReportDto>(
      "/search/index/build",
      root ? { root } : { all: true },
    ),

  /** Detailed cleanup analysis for one drive (categories, folders, big files). */
  cleanup: (drive = "C") =>
    request<CleanupReportDto>(`/system/cleanup${query({ drive })}`),

  /** Deletes the selected cleanup categories; only ids are sent. */
  cleanupRun: (ids: string[]) =>
    post<CleanupResultDto>("/system/cleanup/clean", { ids }),

  /** Progressive heatmap of one folder (SSE: meta, scan, node, done). */
  cleanupStreamUrl: (path: string) =>
    `${BASE_URL}/api/system/cleanup/stream${query({ path, token: API_TOKEN || undefined })}`,

  /** Cleanup categories measured in the background (SSE: category, done). */
  cleanupCategoriesUrl: () =>
    `${BASE_URL}/api/system/cleanup/categories${query({ token: API_TOKEN || undefined })}`,

  /** Installed programs from the uninstall registry. */
  apps: () => request<InstalledAppListDto>("/system/apps"),

  /** Measures the install folders of the given apps (cached on the server). */
  appSizes: (ids: string[]) =>
    post<{ sizes: Record<string, AppSizeInfoDto> }>("/system/apps/sizes", { ids }),

  /** Launches the program's own uninstaller (`quiet` uses QuietUninstallString). */
  uninstallApp: (id: string, quiet = false) =>
    post<{ ok: true; pid: number | null }>("/system/apps/uninstall", { id, quiet }),

  /** Whether the launched uninstaller is still running (`null`: not queryable). */
  appUninstallStatus: (pid: number) =>
    post<{ running: boolean | null }>("/system/apps/status", { pid }),

  /** Scans the registry keys and folders an uninstall may have left behind. */
  appLeftovers: (id: string) =>
    post<LeftoverReportDto>("/system/apps/leftovers", { id }),

  /**
   * Deletes leftover candidates by id. The server rescans first, so a caller
   * cannot pass an arbitrary key or path.
   */
  cleanAppLeftovers: (id: string, registry: string[], paths: string[]) =>
    post<LeftoverCleanResultDto>("/system/apps/clean", { id, registry, paths }),

  list: (path: string, showHidden = false) =>
    request<ListResponse>(`/fs/list${query({ path, showHidden })}`),

  stat: (path: string) => request<EntryDto>(`/fs/stat${query({ path })}`),

  /** Stats just the named children of a folder; used for watcher patches. */
  entries: (path: string, names: string[]) =>
    post<{ entries: EntryDto[] }>("/fs/entries", { path, names }),

  info: (path: string) => request<FileInfoDto>(`/fs/info${query({ path })}`),

  /** Owner and DACL entries for the permissions sheet. */
  acl: (path: string) => request<AclInfoDto>(`/fs/acl${query({ path })}`),

  grantAcl: (
    path: string,
    trustee: string,
    rights: AclRights,
    recursive: boolean,
  ) => post<AclInfoDto>("/fs/acl/grant", { path, trustee, rights, recursive }),

  revokeAcl: (path: string, trustee: string, recursive: boolean) =>
    post<AclInfoDto>("/fs/acl/revoke", { path, trustee, recursive }),

  takeAclOwner: (path: string, recursive: boolean) =>
    post<AclInfoDto>("/fs/acl/owner", { path, recursive }),

  directorySize: (path: string) =>
    request<DirectorySizeDto>(`/fs/size${query({ path })}`),

  directorySizes: (paths: string[]) =>
    post<{ sizes: Record<string, DirectorySizeDto> }>("/fs/sizes", { paths }),

  preview: (path: string) =>
    request<PreviewResponse>(`/fs/preview${query({ path })}`),

  icons: (paths: string[], size?: number) =>
    post<{ icons: Record<string, string | null> }>("/fs/icons", {
      paths,
      ...(size ? { size } : {}),
    }),

  /** Whether each folder holds anything, for the empty-folder icon. */
  folderStates: (paths: string[]) =>
    post<{
      folders: Record<string, boolean>;
      access?: Record<string, "denied" | "custom">;
    }>("/fs/folder-state", { paths }),

  search: (
    path: string,
    searchText: string,
    options: { signal?: AbortSignal; limit?: number } = {},
  ) =>
    request<SearchResponse>(
      `/fs/search${query({
        path,
        q: searchText,
        limit: options.limit,
        token: API_TOKEN || undefined,
      })}`,
      { signal: options.signal },
    ),

  /**
   * Streaming search. Matches arrive while the walk is still running, and
   * closing the EventSource aborts the server-side walk immediately.
   */
  searchStreamUrl: (
    path: string,
    searchText: string,
    showHidden: boolean,
    scope: "folder" | "disk" | "all" = "folder",
  ) =>
    `${BASE_URL}/api/fs/search/stream${query({
      path,
      q: searchText,
      showHidden,
      scope,
      limit: SEARCH_RESULT_LIMIT,
      token: API_TOKEN || undefined,
    })}`,

  mkdir: (path: string, name: string) =>
    post<{ path: string }>("/fs/mkdir", { path, name }),

  newFile: (path: string, name: string, content = "") =>
    post<{ path: string }>("/fs/new-file", { path, name, content }),

  /** Creates a real OOXML package (docx/xlsx/pptx), not an empty file. */
  newOfficeFile: (path: string, name: string, template: "docx" | "xlsx" | "pptx") =>
    post<{ path: string }>("/fs/new-office-file", { path, name, template }),

  openTerminal: (path: string, shell: string) =>
    post<{ ok: true }>("/fs/terminal", { path, shell }),

  rename: (path: string, newName: string) =>
    post<{ path: string }>("/fs/rename", { path, newName }),

  /** Renames many entries at once; the server runs them through temp names. */
  batchRename: (items: Array<{ path: string; name: string }>) =>
    post<{ renamed: Array<{ from: string; to: string }> }>("/fs/batch-rename", {
      items,
    }),

  copy: (sources: string[], target: string) =>
    post<{ paths: string[] }>("/fs/copy", { sources, target }),

  move: (sources: string[], target: string) =>
    post<{ paths: string[] }>("/fs/move", { sources, target }),

  remove: (paths: string[], permanent = false) =>
    post<{ deleted: number; permanent: boolean }>("/fs/delete", {
      paths,
      permanent,
    }),

  /** Writes the paths to the system clipboard as a file list (CF_HDROP). */
  clipboard: (paths: string[], cut = false) =>
    post<{ ok: true; count: number }>("/fs/clipboard", { paths, cut }),

  /** Reads the file list currently on the system clipboard. */
  readClipboard: () =>
    request<{ paths: string[]; cut: boolean }>("/fs/clipboard"),

  recycle: () => request<RecycleListResponse>("/recycle"),

  restoreRecycle: (ids: string[]) =>
    post<{ restored: string[]; skipped: Array<{ id: string; reason: string }> }>(
      "/recycle/restore",
      { ids },
    ),

  purgeRecycle: (ids: string[]) =>
    post<{ purged: number; skipped: Array<{ id: string; reason: string }> }>(
      "/recycle/purge",
      { ids },
    ),

  emptyRecycle: () => post<{ purged: number; skipped: number }>("/recycle/empty", {}),

  extractArchive: (
    path: string,
    target: string,
    policy: ConflictPolicy = "skip",
  ) => post<{ extracted: string[] }>("/archive/extract", { path, target, policy }),

  createArchive: (
    sources: string[],
    target: string,
    name: string,
    options: {
      format?: "zip" | "7z" | "tar" | "rar";
      password?: string;
      encryptNames?: boolean;
    } = {},
  ) =>
    post<{ path: string }>("/archive/create", {
      sources,
      target,
      name,
      format: options.format ?? "zip",
      password: options.password ?? "",
      encryptNames: options.encryptNames ?? false,
    }),

  archiveDelete: (paths: string[], password = "") =>
    post<{ removed: number }>("/archive/delete", { paths, password }),

  archiveAdd: (target: string, sources: string[], password = "") =>
    post<{ added: number }>("/archive/add", { target, sources, password }),

  openPath: (path: string) => post<{ ok: true }>("/fs/open", { path }),

  reveal: (path: string) => post<{ ok: true }>("/fs/reveal", { path }),

  createShortcut: (path: string) =>
    post<{ path: string }>("/fs/shortcut", { path }),

  setReadonly: (paths: string[], readonly: boolean) =>
    post<{ changed: number }>("/fs/readonly", { paths, readonly }),

  /** Uploads one image to the configured GitHub/Gitee repository. */
  uploadImage: (payload: ImageBedUploadPayload) =>
    post<{ url: string; path: string; provider: "github" | "gitee" }>(
      "/imagebed/upload",
      payload,
    ),

  /** Applications registered for the file's extension. */
  openWithApps: (path: string) =>
    request<OpenWithAppDto[]>(`/fs/open-with/apps${query({ path })}`),

  /** `handler` opens a specific app; omit it for the system picker. */
  openWith: (path: string, handler?: string) =>
    post<{ ok: true }>("/fs/open-with", {
      path,
      ...(handler ? { handler } : {}),
    }),

  share: (path: string) =>
    post<{ ok: true; verb: "share" | "properties" }>("/fs/share", { path }),

  sendToItems: () =>
    request<Array<{ name: string; path: string }>>("/fs/send-to"),

  sendTo: (target: string, paths: string[]) =>
    post<{ ok: true }>("/fs/send-to", { target, paths }),

  downloadUrl: (path: string) => `${BASE_URL}/api/fs/download${query({ path })}`,

  /** Inline stream for <video>/<audio>; supports HTTP range requests. */
  mediaUrl: (path: string) => `${BASE_URL}/api/fs/media${query({ path })}`,

  /** Expands ~, %VAR% and $VAR to an absolute path. */
  resolvePath: (path: string) =>
    request<{ path: string; exists: boolean }>(`/fs/resolve${query({ path })}`),

  conflicts: (sources: string[], target: string) =>
    post<{ conflicts: ConflictDto[] }>("/fs/conflicts", { sources, target }),

  transfer: (
    kind: TransferKind,
    sources: string[],
    target: string,
    policy: ConflictPolicy,
  ) => post<TaskProgressDto>("/fs/transfer", { kind, sources, target, policy }),

  cancelTask: (id: string) =>
    post<{ cancelled: boolean }>(`/fs/tasks/${id}/cancel`, {}),

  pauseTask: (id: string) => post<{ paused: boolean }>(`/fs/tasks/${id}/pause`, {}),

  resumeTask: (id: string) =>
    post<{ resumed: boolean }>(`/fs/tasks/${id}/resume`, {}),

  retryTask: (id: string) => post<TaskProgressDto>(`/fs/tasks/${id}/retry`, {}),

  /** Latest GitHub release (unconfigured when the repo is not set). */
  updateCheck: (refresh = false) =>
    request<UpdateInfoDto>(`/app/update${refresh ? "?refresh=1" : ""}`),

  /** Downloads a release asset into the temp folder as a tracked task. */
  downloadUpdate: (urls: string | string[], name: string, size = 0) =>
    post<TaskProgressDto>("/app/update/download", {
      urls: Array.isArray(urls) ? urls : [urls],
      name,
      size,
    }),

  /** Single-shot progress read; used as a fallback when SSE drops an update. */
  task: (id: string) => request<TaskProgressDto>(`/fs/tasks/${id}`),

  eventsUrl: (watch: string) =>
    `${BASE_URL}/api/events${query({ watch, token: API_TOKEN || undefined })}`,

  /** Cached, resized preview for image entries. `version` busts the URL when the file changes. */
  thumbnailUrl: (path: string, version: number, size = 256) =>
    `${BASE_URL}/api/fs/thumbnail${query({ path, size, v: Math.round(version), revision: 10 })}`,
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    // A protected folder or a system-owned file: tell the user how to get past
    // it instead of repeating the raw “access denied”.
    if (error.code === "PERMISSION_DENIED") {
      return `${error.message}。可以到「设置 → 系统 → 以管理员身份重启」后再试`;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Waits until the bundled service answers. The installer starts Node from Rust
 * while the webview paints immediately, so the first health probe can arrive a
 * few seconds early; a single probe used to leave the app stuck on
 * “服务未连接” for the rest of the session.
 */
export async function waitForService(timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    try {
      await api.health();
      return true;
    } catch {
      // Back off gently: 250 ms, 500 ms, 1 s, then every second.
      const delay = Math.min(1000, 250 * 2 ** attempt);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return false;
}

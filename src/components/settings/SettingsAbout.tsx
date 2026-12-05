import { useEffect, useMemo, useState } from "react";
import {
  SFArrowCounterclockwise,
  SFArrowUpRightSquare,
  SFChevronRight,
} from "sf-symbols-lib/dualtone";
import { APP_VERSION, GITHUB_URL, GITEE_URL } from "@oriel/shared";
import type { UpdateInfoDto } from "@oriel/shared";
import { useExplorer } from "../../store/explorer";
import { useAppTheme } from "../ThemeProvider";
import { api, errorMessage } from "../../lib/api";
import { installUpdate } from "../../lib/system";
import { formatBytes } from "../../lib/format";
import { Markdown } from "../../lib/markdown";
import { assetUrls, pickPrimaryAsset } from "../../lib/update";
import { SettingsPageHeader, SettingsRow, SettingsSection } from "./shared";

const ACTION =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] " +
  "outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-mac-blue/50 " +
  "disabled:pointer-events-none disabled:opacity-40";
const PRIMARY = `${ACTION} bg-mac-blue text-white hover:bg-mac-blue/90`;
const SECONDARY = `${ACTION} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08]`;

/**
 * GitHub appends `**Full Changelog**: <url>` to every generated release. That
 * line reads as raw text inside a note card, so pull it out and let the UI
 * render it as a proper “查看完整变更” action.
 */
function splitReleaseNotes(raw: string): {
  body: string;
  compareUrl: string | null;
} {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let compareUrl: string | null = null;

  for (const line of lines) {
    const match = /^\s*(?:\*\*)?Full Changelog(?:\*\*)?\s*:\s*(\S+)\s*$/i.exec(line);
    if (match) {
      compareUrl = match[1].replace(/[.,;]+$/, "");
      continue;
    }
    kept.push(line);
  }

  return { body: kept.join("\n").trim(), compareUrl };
}

export function SettingsAbout() {
  const resetPreferences = useExplorer((state) => state.resetPreferences);
  const resetContextMenuPrefs = useExplorer((state) => state.resetContextMenuPrefs);
  const notify = useExplorer((state) => state.notify);
  const { setTheme } = useAppTheme();

  const [update, setUpdate] = useState<UpdateInfoDto | null>(null);
  const [checking, setChecking] = useState(false);
  const [downloadId, setDownloadId] = useState<string | null>(null);
  const [showLatestNotes, setShowLatestNotes] = useState(false);

  const tasks = useExplorer((state) => state.tasks);
  const taskSpeeds = useExplorer((state) => state.taskSpeeds);
  const downloadUpdate = useExplorer((state) => state.downloadUpdate);

  const download = downloadId ? tasks[downloadId] : undefined;
  const percent =
    download && (download.bytesTotal ?? 0) > 0
      ? Math.min(100, ((download.bytesDone ?? 0) / (download.bytesTotal ?? 1)) * 100)
      : download?.status === "done"
        ? 100
        : 0;

  const primaryAsset = useMemo(
    () => pickPrimaryAsset(update?.assets ?? []),
    [update],
  );

  const check = async (refresh = false) => {
    setChecking(true);
    try {
      setUpdate(await api.updateCheck(refresh));
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void check();
  }, []);

  const notes = useMemo(
    () => splitReleaseNotes(update?.notes ?? ""),
    [update?.notes],
  );
  const notesBody = notes.body;
  const compareUrl = update?.compareUrl ?? notes.compareUrl;

  // GitHub titles look like “Oriel 0.1.2”; skip it when the tag already says that.
  const releaseLabel = useMemo(() => {
    const name = update?.releaseName?.trim();
    if (!name || !update?.latest) return null;
    return name.toLowerCase().includes(update.latest.toLowerCase()) ? null : name;
  }, [update?.releaseName, update?.latest]);

  // A fresh check can land on another release; keep the old notes collapsed.
  useEffect(() => {
    setShowLatestNotes(false);
  }, [update?.latest]);

  const compareAction = compareUrl ? (
    <button
      type="button"
      onClick={() => void api.openPath(compareUrl)}
      className="shrink-0 text-[11px] text-mac-blue hover:underline"
    >
      查看完整变更
    </button>
  ) : null;

  const notesContent = notesBody ? (
    <div className="max-h-[260px] overflow-y-auto overflow-x-hidden rounded-[8px] border border-mac-line bg-black/[0.02] px-3 py-2 text-[12px] text-mac-text [overflow-wrap:anywhere] dark:bg-white/[0.03]">
      <Markdown text={notesBody} />
    </div>
  ) : (
    <div className="rounded-[8px] border border-mac-line bg-black/[0.02] px-3 py-2.5 text-[11.5px] leading-5 text-mac-muted dark:bg-white/[0.03]">
      这个版本没有填写更新说明。
      {update?.url && (
        <button
          type="button"
          onClick={() => void api.openPath(update.url as string)}
          className="ml-1 text-mac-blue hover:underline"
        >
          到发布页查看
        </button>
      )}
    </div>
  );

  const downloaded = download?.status === "done" ? download.created[0] : undefined;
  const installable = Boolean(downloaded && /\.(exe|msi)$/i.test(downloaded));
  const downloading =
    download?.status === "running" || download?.status === "queued";
  const published = update?.publishedAt
    ? new Date(update.publishedAt).toLocaleDateString()
    : "";

  const statusDetail = (() => {
    if (!update) return "正在检查…";
    if (!update.configured) return "未配置更新源";
    if (update.error) return `检查失败：${update.error}`;
    if (update.newer && update.latest) {
      return `发现新版本 v${update.latest} · 当前 v${update.current}`;
    }
    return `已是最新版本 · 当前 v${update.current}`;
  })();

  const startDownload = async () => {
    if (!primaryAsset) return;
    const id = await downloadUpdate(
      assetUrls(primaryAsset),
      primaryAsset.name,
      primaryAsset.size,
    );
    if (id) setDownloadId(id);
  };

  const install = async () => {
    if (!downloaded) return;
    try {
      await installUpdate(downloaded);
    } catch (error) {
      notify(errorMessage(error));
    }
  };

  return (
    <>
      <SettingsPageHeader title="关于" detail="版本、更新与恢复默认设置" />

      <SettingsSection title="版本">
        <SettingsRow
          title="Oriel"
          detail="把 Finder 的清爽带到 Windows：找文件更快，整理更顺手，少一点打断。"
        >
          <span className="rounded-[5px] bg-black/[0.06] px-2 py-0.5 text-[11.5px] tabular-nums text-mac-text dark:bg-white/10">
            v{APP_VERSION}
          </span>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="链接">
        <SettingsRow title="GitHub" detail="源码、Issue 与完整更新日志">
          <button
            type="button"
            onClick={() => void api.openPath(GITHUB_URL)}
            className={SECONDARY}
          >
            github.com/Soulmte/Oriel
            <SFArrowUpRightSquare size={11} className="text-mac-muted" />
          </button>
        </SettingsRow>

        <SettingsRow title="Gitee" detail="国内镜像，下载安装包更快">
          <button
            type="button"
            onClick={() => void api.openPath(GITEE_URL)}
            className={SECONDARY}
          >
            gitee.com/rain-drops/oriel
            <SFArrowUpRightSquare size={11} className="text-mac-muted" />
          </button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="更新">
        <SettingsRow title="检查更新" detail={statusDetail}>
          <div className="flex items-center gap-2">
            {update?.newer && update.latest &&
              (downloaded ? (
                installable ? (
                  <button type="button" className={PRIMARY} onClick={() => void install()}>
                    立即安装并退出
                  </button>
                ) : (
                  <button
                    type="button"
                    className={PRIMARY}
                    onClick={() => void api.openPath(downloaded)}
                  >
                    打开安装包
                  </button>
                )
              ) : primaryAsset ? (
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={downloading}
                  onClick={() => void startDownload()}
                >
                  {downloading ? "正在下载…" : `更新到 v${update.latest}`}
                </button>
              ) : update.url ? (
                <button
                  type="button"
                  className={SECONDARY}
                  onClick={() => void api.openPath(update.url as string)}
                >
                  打开发布页
                </button>
              ) : null)}

            <button
              type="button"
              className={SECONDARY}
              disabled={checking}
              onClick={() => void check(true)}
            >
              <SFArrowCounterclockwise
                size={13}
                className={checking ? "animate-spin" : undefined}
              />
              重新检查
            </button>
          </div>
        </SettingsRow>

        {download && (
          <div className="border-t border-mac-line px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-black/[0.09] dark:bg-white/12">
                <div
                  className={
                    download.status === "failed"
                      ? "h-full rounded-full bg-[#ff453a] transition-[width] duration-200"
                      : "h-full rounded-full bg-mac-blue transition-[width] duration-200"
                  }
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-mac-muted">
                {Math.round(percent)}%
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-mac-muted">
              {(download.bytesTotal ?? 0) > 0 && (
                <span>
                  {formatBytes(download.bytesDone ?? 0)} /{" "}
                  {formatBytes(download.bytesTotal ?? 0)}
                </span>
              )}
              {(taskSpeeds[download.id] ?? 0) > 0 && (
                <span>{formatBytes(taskSpeeds[download.id] ?? 0)}/s</span>
              )}
              {download.status === "done" && <span>下载完成</span>}
              {download.status === "cancelled" && <span>已取消</span>}
              {download.status === "failed" && (
                <span className="text-[#ff453a]">
                  {download.error ?? "下载失败"}
                </span>
              )}
            </div>
          </div>
        )}

        {update && !update.configured && (
          <div className="border-t border-mac-line px-3.5 py-2.5 text-[12px] leading-5 text-mac-muted">
            尚未配置更新源。启动服务时设置环境变量
            <code className="mx-1 rounded bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/[0.07]">
              ORIEL_UPDATE_REPO=owner/repo
            </code>
            即可从该仓库的 GitHub Releases 检查新版本。
          </div>
        )}

        {update?.configured && update.error && (
          <div className="border-t border-mac-line px-3.5 py-2.5 text-[12px] leading-5 text-[#ff9f0a]">
            检查失败：{update.error}
          </div>
        )}

        {update?.configured && !update.error && update.latest && (
          <div className="border-t border-mac-line px-3.5 py-3">
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              {update.newer ? (
                <span className="text-[11.5px] font-medium text-mac-muted">
                  {releaseLabel ?? `v${update.latest}`} 更新内容
                  {published ? ` · ${published}` : ""}
                </span>
              ) : (
                <button
                  type="button"
                  aria-expanded={showLatestNotes}
                  onClick={() => setShowLatestNotes((value) => !value)}
                  className="flex items-center gap-1 text-[11.5px] text-mac-muted transition-colors hover:text-mac-text"
                >
                  <SFChevronRight
                    size={11}
                    className={
                      showLatestNotes
                        ? "rotate-90 transition-transform"
                        : "transition-transform"
                    }
                  />
                  最近版本 {releaseLabel ?? `v${update.latest}`} 的更新说明
                </button>
              )}
              <div className="flex items-center gap-3">
                {update.url && (
                  <button
                    type="button"
                    onClick={() => void api.openPath(update.url as string)}
                    className="text-[11px] text-mac-blue hover:underline"
                  >
                    打开发布页
                  </button>
                )}
                {compareAction}
              </div>
            </div>

            {update.newer || showLatestNotes ? notesContent : null}

            {update.newer && downloaded && installable && !downloading && (
              <p className="mt-2 text-[11px] leading-4 text-mac-muted">
                「立即安装并退出」会在后台静默安装，不会弹出安装向导；装完重新打开即可。
              </p>
            )}
          </div>
        )}
      </SettingsSection>

      <SettingsSection title="重置">
        <SettingsRow
          title="恢复默认设置"
          detail="视图、排序、外观、右键菜单全部回到初始状态"
        >
          <button
            type="button"
            className={SECONDARY}
            onClick={() => {
              resetPreferences();
              resetContextMenuPrefs();
              setTheme("system");
            }}
          >
            <SFArrowCounterclockwise size={13} />
            恢复默认
          </button>
        </SettingsRow>
      </SettingsSection>

      <p className="mt-6 text-[11.5px] leading-6 text-mac-muted/80">
        仅借鉴 macOS Finder 的视觉语言，不包含 Apple 的任何素材。
      </p>
    </>
  );
}

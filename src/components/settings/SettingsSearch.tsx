import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import type { SearchIndexVolumeDto } from "../../lib/api";
import { useExplorer } from "../../store/explorer";
import {
  SETTINGS_BUTTON,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
} from "./shared";

function indexStateLabel(volume: SearchIndexVolumeDto): string {
  if (volume.state === "building") {
    return `建立中 ${volume.indexed.toLocaleString()} 项`;
  }
  if (volume.state === "ready") {
    return `已建立 ${volume.indexed.toLocaleString()} 项${volume.watching ? " · 监听中" : ""}`;
  }
  if (volume.state === "error") return "建立失败";
  return "未建立";
}

function rootKey(root: string): string {
  return root.replace(/\\$/, "").toLowerCase();
}

export function SettingsSearch() {
  const drives = useExplorer((state) => state.drives);
  const [volumes, setVolumes] = useState<SearchIndexVolumeDto[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const report = await api.indexStatus();
      setVolumes(report.volumes);
    } catch {
      // The settings page stays usable when the service is offline.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  const statusByRoot = useMemo(
    () => new Map(volumes.map((volume) => [rootKey(volume.root), volume])),
    [volumes],
  );

  const roots = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ root: string; label: string }> = [];
    for (const drive of drives) {
      if (drive.kind !== "fixed") continue;
      const key = rootKey(drive.path);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ root: drive.path, label: drive.name });
    }
    for (const volume of volumes) {
      const key = rootKey(volume.root);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ root: volume.root, label: volume.root.replace(/\\$/, "") });
    }
    return list.sort((left, right) => left.root.localeCompare(right.root));
  }, [drives, volumes]);

  const missing = roots.filter(
    (item) => statusByRoot.get(rootKey(item.root))?.state !== "ready",
  );

  const buildMissing = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const report = await api.buildIndex();
      setVolumes(report.volumes);
    } catch {
      // Errors surface through the per-volume state after the next poll.
    } finally {
      setBusy(false);
    }
  };

  const rebuildAll = async () => {
    if (busy || volumes.length === 0) return;
    setBusy(true);
    try {
      const reports = await Promise.all(
        volumes.map((volume) => api.buildIndex(volume.root)),
      );
      setVolumes(reports[reports.length - 1]?.volumes ?? volumes);
    } catch {
      // Errors surface through the per-volume state after the next poll.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsPageHeader
        title="搜索"
        detail="整盘搜索与本地名称索引"
      />

      <SettingsSection title="名称索引">
        <SettingsRow
          title="全盘名称索引"
          detail="首次整盘搜索后自动建立，也可以在这里给其他磁盘预先建好。索引只保存在本机。"
        >
          <div className="flex max-w-[360px] flex-col items-end gap-1.5">
            <div className="flex flex-col items-end gap-0.5 text-[11px] text-mac-muted">
              {roots.length === 0 ? (
                <span>未发现固定磁盘</span>
              ) : (
                roots.map((item) => {
                  const status = statusByRoot.get(rootKey(item.root));
                  return (
                    <span
                      key={item.root}
                      title={status?.error ?? undefined}
                      className={
                        status?.state === "error"
                          ? "text-[#ff453a]"
                          : undefined
                      }
                    >
                      {item.label} ·{" "}
                      {status ? indexStateLabel(status) : "未建立"}
                    </span>
                  );
                })
              )}
            </div>
            <div className="flex items-center gap-2">
              {missing.length > 0 && (
                <button
                  type="button"
                  onClick={() => void buildMissing()}
                  disabled={busy}
                  className={`${SETTINGS_BUTTON} disabled:opacity-50`}
                >
                  建立其他磁盘索引
                </button>
              )}
              {volumes.length > 0 && (
                <button
                  type="button"
                  onClick={() => void rebuildAll()}
                  disabled={busy}
                  className="rounded-[6px] px-1.5 py-1 text-[11px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text disabled:opacity-50 dark:hover:bg-white/[0.08]"
                >
                  重建全部索引
                </button>
              )}
            </div>
          </div>
        </SettingsRow>

        <SettingsRow
          title="索引范围"
          detail="只有固定磁盘会建立索引；移动盘、网络盘和隐藏路径继续实时遍历"
        >
          <span className="text-[11.5px] text-mac-muted">
            单关键词、3 个字符以上
          </span>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { Button, Modal, Spinner } from "@heroui/react";
import type { DriveDetailsDto, DriveDto, DriveKind } from "@oriel/shared";
import { Eject, ExternalLink, FolderOpen, Info, Pencil, Unplug } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { api, errorMessage } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import { DRIVE_ICONS, FALLBACK_DRIVE_ICON } from "../../lib/locationIcons";
import { PopupMenu } from "../shared/PopupMenu";
import type { MenuItem } from "../shared/PopupMenu";

/** macOS sheet shape shared by the drive dialogs. */
const DIALOG = "w-[420px] max-w-[420px] gap-0! rounded-[12px] p-0!";
const HEADER = "justify-center px-5 pb-0 pt-4";
const HEADING = "text-center text-[13px] font-semibold text-mac-text";
const BODY = "px-5 pb-0 pt-3";
/** The rename field's focus ring needs room below it inside the scrolling body. */
const BODY_FORM = "px-5 pb-2.5 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-4";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const INPUT =
  "h-7 w-full rounded-[6px] bg-mac-surface px-2 text-[12.5px] text-mac-text " +
  "shadow-[0_0_0_1px_var(--color-mac-line)] outline-none transition-[box-shadow] duration-100 " +
  "placeholder:text-mac-muted/70 " +
  "focus:shadow-[0_0_0_1px_var(--color-mac-blue),0_0_0_3px_var(--color-mac-blue-soft)]";

const KIND_LABEL: Record<DriveKind, string> = {
  fixed: "本地磁盘",
  removable: "可移动磁盘",
  network: "网络驱动器",
  wsl: "WSL 发行版",
  unknown: "磁盘",
};

function mediaLabel(value?: string | null): string {
  switch ((value ?? "").toLowerCase()) {
    case "ssd":
      return "固态硬盘（SSD）";
    case "hdd":
      return "机械硬盘（HDD）";
    case "unspecified":
      return "未知";
    default:
      return value?.trim() || "—";
  }
}

function healthLabel(value?: string | null): string {
  switch ((value ?? "").toLowerCase()) {
    case "healthy":
      return "良好";
    case "warning":
      return "警告";
    case "unhealthy":
      return "异常";
    default:
      return value?.trim() || "—";
  }
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-[5px]">
      <span className="w-[92px] shrink-0 text-[11.5px] text-mac-muted">{label}</span>
      <span className="min-w-0 flex-1 select-text break-words text-[12px] text-mac-text">
        {value}
      </span>
    </div>
  );
}

/**
 * The Finder “Get Info” sheet for a volume: capacity, file-system identity and
 * the physical disk behind the letter.
 */
export function DriveDetailsDialog({
  drive,
  onClose,
  onRename,
}: {
  drive: DriveDto | null;
  onClose: () => void;
  onRename?: (drive: DriveDto) => void;
}) {
  const [details, setDetails] = useState<DriveDetailsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!drive) return;
    let alive = true;
    setDetails(null);
    setError(null);
    setLoading(true);
    api
      .driveDetails(drive.path)
      .then((value) => {
        if (alive) setDetails(value);
      })
      .catch((reason) => {
        if (alive) setError(errorMessage(reason));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [drive]);

  const info = details && drive && details.path === drive.path ? details : drive;
  const matched = details && drive && details.path === drive.path ? details : null;
  const icon = info ? DRIVE_ICONS[info.kind] ?? FALLBACK_DRIVE_ICON : FALLBACK_DRIVE_ICON;
  const hardware = matched?.hardware;
  const percent =
    info && info.total > 0 ? Math.round((info.used / info.total) * 100) : 0;
  const local = drive?.kind === "fixed" || drive?.kind === "removable";

  return (
    <Modal.Backdrop
      isOpen={!!drive}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container placement="center">
        <Modal.Dialog className={DIALOG}>
          <Modal.Header className={HEADER}>
            <Modal.Heading className={HEADING}>磁盘详情</Modal.Heading>
          </Modal.Header>
          <Modal.Body className={BODY}>
            {info && (
              <>
                <div className="flex items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-mac-surface shadow-[0_0_0_1px_var(--color-mac-line)] dark:bg-white/[0.07]">
                    <icon.Icon size={22} className={icon.tint} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold text-mac-text">
                      {info.label || info.name}
                    </p>
                    <p className="mt-px truncate text-[11px] text-mac-muted">
                      {info.name} · {KIND_LABEL[info.kind]}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] tabular-nums text-mac-muted">
                  <span>已用 {formatBytes(info.used)}</span>
                  <span>可用 {formatBytes(info.free)}</span>
                </div>
                <div className="relative mt-1.5 h-[18px] overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-mac-blue transition-[width] duration-300"
                    style={{ width: `${Math.min(100, percent)}%` }}
                  />
                  <span
                    className={clsx(
                      "absolute inset-0 grid place-items-center text-[10px] font-semibold tabular-nums",
                      percent >= 50 ? "text-white" : "text-mac-text",
                    )}
                  >
                    {percent}%
                  </span>
                </div>

                <div className="mt-3 rounded-[8px] bg-black/[0.03] px-3 py-1.5 dark:bg-white/[0.04]">
                  <InfoRow label="总容量" value={formatBytes(info.total)} />
                  <InfoRow
                    label="文件系统"
                    value={matched?.filesystem?.trim() || "—"}
                  />
                  <InfoRow
                    label="卷序列号"
                    value={matched?.volumeSerial?.trim() || "—"}
                  />
                  <InfoRow label="卷标" value={info.label || "（无）"} />
                </div>

                <p className="mb-1 mt-3 text-[10.5px] font-semibold text-mac-muted">
                  硬件信息
                </p>
                <div className="rounded-[8px] bg-black/[0.03] px-3 py-1.5 dark:bg-white/[0.04]">
                  {loading ? (
                    <div className="flex items-center gap-2 py-2 text-[11.5px] text-mac-muted">
                      <Spinner size="sm" />
                      正在读取硬盘信息…
                    </div>
                  ) : error ? (
                    <p className="py-2 text-[11px] text-mac-muted">{error}</p>
                  ) : hardware ? (
                    <>
                      <InfoRow label="品牌" value={hardware.vendor?.trim() || "—"} />
                      <InfoRow label="型号" value={hardware.model?.trim() || "—"} />
                      <InfoRow label="介质类型" value={mediaLabel(hardware.mediaType)} />
                      <InfoRow label="接口" value={hardware.busType?.trim() || "—"} />
                      <InfoRow
                        label="分区样式"
                        value={hardware.partitionStyle?.trim() || "—"}
                      />
                      <InfoRow
                        label="磁盘序列号"
                        value={hardware.diskSerial?.trim() || "—"}
                      />
                      <InfoRow
                        label="健康状态"
                        value={healthLabel(hardware.health)}
                      />
                      <InfoRow
                        label="磁盘容量"
                        value={
                          hardware.diskSize
                            ? formatBytes(hardware.diskSize)
                            : "—"
                        }
                      />
                    </>
                  ) : (
                    <p className="py-2 text-[11px] text-mac-muted">
                      {drive?.kind === "network" || drive?.kind === "wsl"
                        ? "该类型的磁盘不提供硬件信息"
                        : "未能读取这块磁盘的硬件信息"}
                    </p>
                  )}
                </div>
              </>
            )}
          </Modal.Body>
          <Modal.Footer className={FOOTER}>
            <Button className={SECONDARY} onPress={onClose}>
              关闭
            </Button>
            {local && onRename && info && (
              <Button
                className={PRIMARY}
                onPress={() => {
                  onClose();
                  onRename(drive as DriveDto);
                }}
              >
                重命名…
              </Button>
            )}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** Renames a volume label; the API reports permission problems inline. */
export function DriveRenameDialog({
  drive,
  onClose,
  onRenamed,
}: {
  drive: DriveDto | null;
  onClose: () => void;
  onRenamed: (label: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!drive) return;
    setLabel(drive.label ?? "");
    setError(null);
    setBusy(false);
  }, [drive]);

  const submit = async () => {
    if (!drive || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.renameDrive(drive.path, label.trim());
      onRenamed(label.trim());
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal.Backdrop
      isOpen={!!drive}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container placement="center">
        <Modal.Dialog className={DIALOG}>
          <Modal.Header className={HEADER}>
            <Modal.Heading className={HEADING}>重命名磁盘</Modal.Heading>
          </Modal.Header>
          <Modal.Body className={BODY_FORM}>
            {drive && (
              <>
                <p className="mb-3 text-center text-[11.5px] leading-4 text-mac-muted">
                  为 {drive.name} 设置新的卷标，显示在侧边栏、首页和资源管理器中。
                </p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  <div className="flex items-center gap-4">
                    <span className="w-[52px] shrink-0 text-right text-[11.5px] text-mac-muted">
                      卷标
                    </span>
                    <input
                      value={label}
                      onChange={(event) => setLabel(event.target.value)}
                      maxLength={32}
                      autoFocus
                      onFocus={(event) => event.currentTarget.select()}
                      spellCheck={false}
                      className={INPUT}
                      aria-label="磁盘卷标"
                    />
                  </div>
                  {error && (
                    <p className="mt-2 pl-[68px] text-[11px] leading-4 text-red-600 dark:text-red-400">
                      {error}
                    </p>
                  )}
                  <button type="submit" className="hidden" tabIndex={-1} aria-hidden="true" />
                </form>
              </>
            )}
          </Modal.Body>
          <Modal.Footer className={FOOTER}>
            <Button className={SECONDARY} onPress={onClose}>
              取消
            </Button>
            <Button
              className={PRIMARY}
              isPending={busy}
              isDisabled={!drive}
              onPress={() => void submit()}
            >
              应用
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** Right-click menu for a volume card: open, reveal, rename, details, eject. */
export function DriveContextMenu({
  drive,
  x,
  y,
  onClose,
  onDetails,
  onRename,
}: {
  drive: DriveDto;
  x: number;
  y: number;
  onClose: () => void;
  onDetails: (drive: DriveDto) => void;
  onRename: (drive: DriveDto) => void;
}) {
  const navigate = useExplorer((state) => state.navigate);
  const reveal = useExplorer((state) => state.reveal);
  const ejectDrive = useExplorer((state) => state.ejectDrive);
  const disconnectDrive = useExplorer((state) => state.disconnectDrive);

  const local = drive.kind === "fixed" || drive.kind === "removable";
  const items: MenuItem[] = [
    {
      id: "drive-open",
      label: "打开",
      icon: <FolderOpen className="size-3.5" />,
      onSelect: () => void navigate(drive.path),
    },
    {
      id: "drive-reveal",
      label: "在资源管理器中显示",
      icon: <ExternalLink className="size-3.5" />,
      onSelect: () => void reveal(drive.path),
    },
    { id: "drive-sep-1", separator: true },
    {
      id: "drive-rename",
      label: "重命名…",
      icon: <Pencil className="size-3.5" />,
      disabled: !local,
      title: local ? undefined : "网络磁盘和 WSL 发行版没有可修改的卷标",
      onSelect: () => onRename(drive),
    },
    {
      id: "drive-details",
      label: "查看详情…",
      icon: <Info className="size-3.5" />,
      onSelect: () => onDetails(drive),
    },
  ];

  if (drive.kind === "removable") {
    items.push(
      { id: "drive-sep-2", separator: true },
      {
        id: "drive-eject",
        label: "弹出",
        icon: <Eject className="size-3.5" />,
        onSelect: () => void ejectDrive(drive.path),
      },
    );
  } else if (drive.kind === "network") {
    items.push(
      { id: "drive-sep-2", separator: true },
      {
        id: "drive-disconnect",
        label: `断开 ${drive.name.replace(/:$/, "")}`,
        icon: <Unplug className="size-3.5" />,
        onSelect: () => void disconnectDrive(drive.name),
      },
    );
  }

  return (
    <PopupMenu
      x={x}
      y={y}
      items={items}
      onClose={onClose}
      minWidth={196}
    />
  );
}

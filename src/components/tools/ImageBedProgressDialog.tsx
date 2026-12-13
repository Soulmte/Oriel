import { Modal, Spinner } from "@heroui/react";
import { UploadCloud } from "lucide-react";
import { imageBedProviderLabel } from "../../lib/imageBed";

const HEADER = "justify-start px-5 pb-0 pt-5";
const BODY = "px-5 pb-5 pt-3";

export function ImageBedProgressDialog({
  provider,
  total,
  completed,
  failed,
  current,
}: {
  provider: "github" | "gitee";
  total: number;
  completed: number;
  failed: number;
  current: string;
}) {
  const percent = total > 0 ? Math.min(100, (completed / total) * 100) : 0;

  return (
    <>
      <Modal.Header className={HEADER}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-mac-blue/12">
            <UploadCloud className="size-4 text-mac-blue" />
          </span>
          <div className="min-w-0">
            <Modal.Heading className="text-left text-[14px] font-semibold text-mac-text">
              正在发布到图床
            </Modal.Heading>
            <p className="mt-0.5 text-[11px] text-mac-muted">
              {imageBedProviderLabel(provider)} · {completed} / {total} 张
            </p>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
          <div
            className="h-full rounded-full bg-mac-blue transition-[width] duration-300 ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>

        <div className="mt-3 flex min-h-5 items-center gap-2 text-[12px] text-mac-muted">
          <Spinner size="sm" className="shrink-0" />
          <span className="min-w-0 truncate" title={current}>
            {completed >= total
              ? "正在整理链接…"
              : current
                ? `正在上传 ${current}`
                : "准备下一张图片…"}
          </span>
          {failed > 0 && (
            <span className="ml-auto shrink-0 text-[11px] text-[#ff453a]">
              已失败 {failed} 张
            </span>
          )}
        </div>

        <p className="mt-2 text-[10.5px] leading-4 text-mac-muted/80">
          上传完成后会自动显示链接并复制到剪贴板，请保持网络连接。
        </p>
      </Modal.Body>
    </>
  );
}

import { Button, Modal } from "@heroui/react";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import { api } from "../../lib/api";
import { imageBedProviderLabel } from "../../lib/imageBed";
import { useExplorer } from "../../store/explorer";

const HEADER = "justify-start px-5 pb-0 pt-5";
const BODY = "px-5 pb-0 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-5";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;

export function ImageBedResultDialog({
  provider,
  items,
  errors,
  copied,
  onClose,
}: {
  provider: "github" | "gitee";
  items: Array<{ name: string; url: string }>;
  errors: string[];
  copied: boolean;
  onClose: () => void;
}) {
  const notify = useExplorer((state) => state.notify);

  const copy = (value: string, label: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => notify(`已复制${label}`))
      .catch(() => notify("复制失败"));
  };

  const copyAll = () => {
    copy(items.map((item) => item.url).join("\n"), "全部链接");
  };

  return (
    <>
      <Modal.Header className={HEADER}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-[#30d158]/15">
            <Check className="size-4 text-[#1f9d47] dark:text-[#30d158]" />
          </span>
          <div className="min-w-0">
            <Modal.Heading className="text-left text-[14px] font-semibold text-mac-text">
              已发布到图床
            </Modal.Heading>
            <p className="mt-0.5 text-[11px] text-mac-muted">
              {items.length} 张图片 · {imageBedProviderLabel(provider)} ·{" "}
              {copied ? "链接已复制到剪贴板" : "请从下方复制链接"}
            </p>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        <div className="divide-y divide-mac-line overflow-hidden rounded-[8px] border border-mac-line">
          {items.map((item) => (
            <div
              key={`${item.url}-${item.name}`}
              className="flex items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11.5px] text-mac-text" title={item.name}>
                  {item.name}
                </div>
                <div className="truncate text-[10.5px] text-mac-muted" title={item.url}>
                  {item.url}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copy(item.url, "链接")}
                aria-label="复制链接"
                title="复制链接"
                className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                <Link2 className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  copy(`![${item.name}](${item.url})`, "Markdown")
                }
                aria-label="复制 Markdown"
                title="复制 Markdown"
                className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                <Copy className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void api.openPath(item.url).catch(() => notify("无法打开链接"))}
                aria-label="在浏览器中打开"
                title="在浏览器中打开"
                className="grid size-6 shrink-0 place-items-center rounded-[5px] text-mac-muted transition-colors hover:bg-black/[0.06] hover:text-mac-text dark:hover:bg-white/[0.08]"
              >
                <ExternalLink className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        {errors.length > 0 && (
          <div className="mt-3 rounded-[8px] border border-[#ff453a]/25 bg-[#ff453a]/8 px-3 py-2">
            <p className="text-[11px] font-medium text-[#ff453a]">
              {errors.length} 张发布失败
            </p>
            <ul className="mt-1 max-h-[90px] space-y-0.5 overflow-y-auto text-[10.5px] leading-4 text-mac-muted">
              {errors.map((error, index) => (
                <li key={index} className="truncate" title={error}>
                  {error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal.Body>

      <Modal.Footer className={FOOTER}>
        <Button className={SECONDARY} onPress={onClose}>
          关闭
        </Button>
        <Button className={PRIMARY} onPress={copyAll}>
          复制全部链接
        </Button>
      </Modal.Footer>
    </>
  );
}

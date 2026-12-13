import { useState } from "react";
import { Button, Modal } from "@heroui/react";
import { LockKeyhole } from "lucide-react";
import { useExplorer } from "../../store/explorer";

const HEADER = "justify-start px-5 pb-0 pt-5";
const BODY = "px-5 pb-0 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-5";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const FIELD =
  "h-8 w-full rounded-[7px] border border-mac-line bg-mac-surface px-2.5 text-[12.5px] text-mac-text outline-none placeholder:text-mac-muted/60 focus:border-mac-blue";

export function ArchivePasswordDialog({
  action,
  count,
  onClose,
}: {
  action: "add" | "delete";
  count: number;
  onClose: () => void;
}) {
  const submitArchivePassword = useExplorer(
    (state) => state.submitArchivePassword,
  );
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    const message = await submitArchivePassword(password);
    setBusy(false);
    if (message) {
      setError(message);
      setPassword("");
    }
  };

  return (
    <>
      <Modal.Header className={HEADER}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-[#ff9f0a]/15">
            <LockKeyhole className="size-4 text-[#ff9f0a]" />
          </span>
          <div className="min-w-0">
            <Modal.Heading className="text-left text-[14px] font-semibold text-mac-text">
              压缩包已加密
            </Modal.Heading>
            <p className="mt-0.5 text-[11px] text-mac-muted">
              {action === "add"
                ? `输入密码以添加 ${count} 个项目`
                : `输入密码以删除 ${count} 个项目`}
            </p>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        <label className="flex flex-col gap-1.5">
          <span className="text-[11.5px] text-mac-muted">密码</span>
          <input
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
            autoFocus
            placeholder="请输入该压缩包的密码"
            className={FIELD}
          />
        </label>
        {error && (
          <p className="mt-2 text-[11.5px] text-[#ff453a]">{error}</p>
        )}
      </Modal.Body>

      <Modal.Footer className={FOOTER}>
        <Button className={SECONDARY} onPress={onClose}>
          取消
        </Button>
        <Button
          className={PRIMARY}
          isDisabled={!password || busy}
          onPress={() => void submit()}
        >
          {busy ? "处理中…" : action === "add" ? "添加" : "删除"}
        </Button>
      </Modal.Footer>
    </>
  );
}

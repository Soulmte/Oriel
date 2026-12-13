import { useState } from "react";
import { Button, Modal } from "@heroui/react";
import { Archive } from "lucide-react";
import { clsx } from "clsx";
import { useExplorer } from "../../store/explorer";

const HEADER = "justify-start px-5 pb-0 pt-5";
const BODY = "px-5 pb-0 pt-3";
const FOOTER = "flex-nowrap justify-end gap-2 px-5 pb-4 pt-5";
const BUTTON = "h-7 min-w-[72px] rounded-[6px] px-3 text-[12.5px] font-normal";
const PRIMARY = `${BUTTON} bg-mac-blue text-white data-[hovered=true]:bg-mac-blue/90`;
const SECONDARY = `${BUTTON} bg-mac-surface text-mac-text shadow-[0_0_0_1px_var(--color-mac-line)] data-[hovered=true]:bg-black/[0.04] dark:data-[hovered=true]:bg-white/[0.08]`;
const FIELD =
  "h-8 w-full rounded-[7px] border border-mac-line bg-mac-surface px-2.5 text-[12.5px] text-mac-text outline-none placeholder:text-mac-muted/60 focus:border-mac-blue";

type Format = "zip" | "7z" | "rar";

const FORMATS: Array<{ value: Format; label: string; detail: string }> = [
  { value: "zip", label: "ZIP", detail: "兼容性最好" },
  { value: "7z", label: "7z", detail: "压缩率更高" },
  { value: "rar", label: "RAR", detail: "需要安装 WinRAR" },
];

export function CompressDialog({
  paths,
  target,
  defaultName,
  onClose,
}: {
  paths: string[];
  target: string;
  defaultName: string;
  onClose: () => void;
}) {
  const createArchive = useExplorer((state) => state.createArchive);
  const [name, setName] = useState(defaultName);
  const [format, setFormat] = useState<Format>("zip");
  const [password, setPassword] = useState("");
  const [encryptNames, setEncryptNames] = useState(false);
  const [busy, setBusy] = useState(false);

  const changeFormat = (next: Format) => {
    setFormat(next);
    setName((previous) =>
      previous.replace(/\.(zip|7z|rar)$/i, `.${next}`),
    );
    if (next === "zip") setEncryptNames(false);
  };

  const submit = async () => {
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    const ok = await createArchive(paths, target, clean, {
      format,
      password,
      encryptNames: encryptNames && password.length > 0,
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <>
      <Modal.Header className={HEADER}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-mac-blue/12">
            <Archive className="size-4 text-mac-blue" />
          </span>
          <div className="min-w-0">
            <Modal.Heading className="text-left text-[14px] font-semibold text-mac-text">
              压缩为归档
            </Modal.Heading>
            <p className="mt-0.5 truncate text-[11px] text-mac-muted">
              {paths.length} 个项目
            </p>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className={BODY}>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11.5px] text-mac-muted">文件名</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void submit();
                }
              }}
              autoFocus
              spellCheck={false}
              className={FIELD}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11.5px] text-mac-muted">格式</span>
            <div className="grid grid-cols-3 gap-1.5">
              {FORMATS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => changeFormat(item.value)}
                  className={clsx(
                    "flex flex-col items-start rounded-[7px] border px-2.5 py-2 text-left transition-colors",
                    format === item.value
                      ? "border-mac-blue bg-mac-blue/10"
                      : "border-mac-line bg-mac-surface hover:bg-black/[0.03] dark:hover:bg-white/[0.05]",
                  )}
                >
                  <span className="text-[12px] font-medium text-mac-text">
                    {item.label}
                  </span>
                  <span className="text-[10px] text-mac-muted">
                    {item.detail}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[11.5px] text-mac-muted">
              密码（留空不加密）
            </span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="可选，密码无法找回"
              className={FIELD}
            />
          </label>

          <label
            className={clsx(
              "flex items-center gap-2 text-[12px]",
              format === "zip" || !password
                ? "cursor-default text-mac-muted/50"
                : "cursor-default text-mac-text",
            )}
          >
            <input
              type="checkbox"
              checked={encryptNames}
              disabled={format === "zip" || !password}
              onChange={(event) => setEncryptNames(event.target.checked)}
              className="size-3.5 accent-[#0a84ff]"
            />
            同时加密文件名
          </label>
        </div>
      </Modal.Body>

      <Modal.Footer className={FOOTER}>
        <Button className={SECONDARY} onPress={onClose}>
          取消
        </Button>
        <Button
          className={PRIMARY}
          isDisabled={!name.trim() || busy}
          onPress={() => void submit()}
        >
          {busy ? "创建中…" : "创建"}
        </Button>
      </Modal.Footer>
    </>
  );
}

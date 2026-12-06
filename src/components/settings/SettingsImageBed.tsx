import { useState } from "react";
import { clsx } from "clsx";
import { ExternalLink } from "lucide-react";
import { api } from "../../lib/api";
import { useExplorer } from "../../store/explorer";
import {
  DEFAULT_IMAGE_BED_CONFIG,
  imageBedProviderLabel,
  isImageBedConfigured,
  parseRepositoryUrl,
  readImageBedConfig,
  writeImageBedConfig,
} from "../../lib/imageBed";
import type { ImageBedConfig, ImageBedProvider } from "../../lib/imageBed";
import {
  SEGMENT_CLASS,
  SEGMENT_TRACK,
  SETTINGS_BUTTON,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
} from "./shared";
import { Modal, ToggleButton, ToggleButtonGroup } from "@heroui/react";

const FIELD =
  "h-8 w-full rounded-[6px] border border-mac-line bg-mac-surface px-2.5 text-[12.5px] text-mac-text outline-none placeholder:text-mac-muted/60 focus:border-mac-blue";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline gap-2 text-[11.5px] text-mac-muted">
        {label}
        {hint && <span className="text-[10px] text-mac-muted/70">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function GuideLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => void api.openPath(href)}
      className="inline-flex items-center gap-1 rounded-[4px] font-medium text-mac-blue outline-none hover:underline focus-visible:ring-2 focus-visible:ring-mac-blue/50"
    >
      {children}
      <ExternalLink className="size-3" />
    </button>
  );
}

function GuideStep({
  n,
  title,
  children,
}: {
  n: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-mac-blue/12 text-[10px] font-semibold text-mac-blue">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-mac-text">{title}</p>
        <div className="mt-1 space-y-1.5 text-[11px] leading-5 text-mac-muted">
          {children}
        </div>
      </div>
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[10px] text-mac-text dark:bg-white/[0.09]">
      {children}
    </code>
  );
}

function GuideContent({
  provider,
  onChange,
}: {
  provider: ImageBedProvider;
  onChange: (provider: ImageBedProvider) => void;
}) {
  return (
    <div className="text-mac-text">
      <div className="mb-4 grid grid-cols-2 gap-0.5 rounded-[7px] bg-black/[0.05] p-0.5 dark:bg-white/[0.08]">
        {(["github", "gitee"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => onChange(value)}
            className={clsx(
              "h-6 rounded-[5px] text-[11.5px] transition-colors",
              provider === value
                ? "bg-mac-surface font-medium text-mac-text shadow-[0_1px_2px_rgba(0,0,0,0.12)] dark:bg-white/[0.18]"
                : "text-mac-muted hover:text-mac-text",
            )}
          >
            {imageBedProviderLabel(value)}
          </button>
        ))}
      </div>

      {provider === "github" ? (
        <div className="space-y-4">
          <div className="rounded-[7px] bg-[#0a84ff]/10 px-2.5 py-2 text-[10.5px] leading-4 text-mac-text">
            只需要两样东西：一个<strong>已经初始化的仓库</strong>，以及一个有
            <strong>内容写入权限</strong>的 Token。仓库为空时请先勾选 README，
            否则分支可能不存在。
          </div>

          <GuideStep n="1" title="创建仓库">
            <p>
              打开 <GuideLink href="https://github.com/new">GitHub 新建仓库</GuideLink>，
              填写仓库名，例如 <Code>image-hosting</Code>。
            </p>
            <p>
              可见性选择 <strong>Public</strong>；勾选{" "}
              <strong>Add a README file</strong>，这一步会同时创建{" "}
              <Code>main</Code> 分支，上传才不会因为分支不存在而失败。
            </p>
            <p>
              点击 <strong>Create repository</strong>。记下仓库地址末尾的{" "}
              <Code>用户名/仓库名</Code>，稍后填到本页。
            </p>
            <p>
              如果选择私有仓库，jsDelivr 无法公开读取，需要在「CDN 基础地址」
              填写自己的可公开访问地址。
            </p>
          </GuideStep>

          <GuideStep n="2" title="生成 Token（经典方式，推荐新手）">
            <p>
              打开 <GuideLink href="https://github.com/settings/tokens">GitHub Tokens</GuideLink>，
              或从右上角头像进入 <strong>Settings</strong> → 左侧最下方{" "}
              <strong>Developer settings</strong> →{" "}
              <strong>Personal access tokens</strong> →{" "}
              <strong>Tokens (classic)</strong>。
            </p>
            <p>
              点击 <strong>Generate new token</strong> →{" "}
              <strong>Generate new token (classic)</strong>。
            </p>
            <p>
              填写 Note（例如 <Code>Oriel 图床</Code>），Expiration 建议选择{" "}
              <strong>30 天</strong>或 <strong>90 天</strong>。
            </p>
            <p>
              勾选权限：公开仓库只勾 <Code>public_repo</Code> 即可；需要私有仓库就勾{" "}
              <Code>repo</Code>。不要勾选与仓库无关的权限。
            </p>
            <p>
              点击 <strong>Generate token</strong>，立刻复制{" "}
              <Code>ghp_...</Code>。离开页面后 GitHub 不再显示这个 Token。
            </p>
          </GuideStep>

          <GuideStep n="3" title="生成 Token（Fine-grained，可选）">
            <p>
              打开{" "}
              <GuideLink href="https://github.com/settings/tokens?type=beta">
                Fine-grained tokens
              </GuideLink>
              ，点击 <strong>Generate new token</strong>。
            </p>
            <p>
              Repository access 选择 <strong>Only select repositories</strong>，
              只选择刚才创建的图床仓库。
            </p>
            <p>
              展开 <strong>Repository permissions</strong>，把{" "}
              <strong>Contents</strong> 设为 <strong>Read and write</strong>；
              <strong>Metadata</strong> 保持 Read-only 即可。
            </p>
            <p>
              生成后复制 <Code>github_pat_...</Code>。这种 Token 权限更小，
              更适合长期使用。
            </p>
          </GuideStep>

          <GuideStep n="4" title="填写本页">
            <p>服务商：GitHub</p>
            <p>Token：粘贴刚才复制的 Token</p>
            <p>
              用户名 / 组织：GitHub 地址里的第一段，例如 <Code>octocat</Code>
            </p>
            <p>仓库名：只填仓库名，不要带 <Code>https://github.com/</Code></p>
            <p>
              分支：仓库首页显示的分支名，常见是 <Code>main</Code>，老仓库可能是{" "}
              <Code>master</Code>
            </p>
            <p>目录前缀：<Code>images</Code> 或任意目录，上传时会自动创建</p>
            <p>CDN 基础地址：公开仓库留空即可，默认生成 jsDelivr 链接</p>
          </GuideStep>

          <GuideStep n="5" title="验证上传">
            <p>
              打开「图床」，拖入一张小图片，点击上传。成功后仓库里会出现{" "}
              <Code>images/时间戳-文件名</Code>，本页会给出类似{" "}
              <Code>https://cdn.jsdelivr.net/gh/用户/仓库@main/images/...</Code>{" "}
              的链接。
            </p>
            <p>
              jsDelivr 首次访问可能需要几秒到几分钟；如果持续 404，先检查分支是否
              填对、文件是否真的在仓库里。仍不行时可改用 raw 地址或自定义 CDN。
            </p>
          </GuideStep>

          <GuideStep n="6" title="安全与撤销">
            <p>
              Token 只保存在本机 localStorage，不会写入仓库；但任何能打开这个
              Windows 用户配置的人都能读到它。
            </p>
            <p>
              建议单独创建一个只用于图床的 Token，设置较短过期时间。怀疑泄露时，
              回到 GitHub 的 Tokens 页面点击 <strong>Revoke</strong> 撤销，再生成新的。
            </p>
          </GuideStep>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-[7px] bg-[#30d158]/10 px-2.5 py-2 text-[10.5px] leading-4 text-mac-text">
            Gitee 通过 OpenAPI 写入仓库，Token 需要 <strong>projects</strong>{" "}
            权限。仓库必须是公开仓库，图片链接才能直接在浏览器里显示。
          </div>

          <GuideStep n="1" title="创建公开仓库">
            <p>
              打开 <GuideLink href="https://gitee.com/projects/new">Gitee 新建仓库</GuideLink>，
              填写仓库名，例如 <Code>image-hosting</Code>。
            </p>
            <p>
              可见性选择 <strong>公开</strong>；勾选{" "}
              <strong>使用 Readme 文件初始化这个仓库</strong>，这样{" "}
              <Code>master</Code> 分支会被创建。不要创建空仓库。
            </p>
            <p>
              点击 <strong>创建</strong>。记住地址里的{" "}
              <Code>个人空间地址/仓库名</Code>；个人空间地址是 Gitee 个人主页
              URL 中的用户名，不一定是你显示的昵称。
            </p>
            <p>私有仓库的 raw 图片链接通常需要登录，不建议作为公开图床。</p>
          </GuideStep>

          <GuideStep n="2" title="生成私人令牌">
            <p>
              打开{" "}
              <GuideLink href="https://gitee.com/profile/personal_access_tokens">
                Gitee 私人令牌
              </GuideLink>
              ，或从右上角头像进入 <strong>设置</strong> →{" "}
              <strong>安全设置</strong> → <strong>私人令牌</strong>。
            </p>
            <p>
              点击 <strong>生成新令牌</strong>，描述填写 <Code>Oriel 图床</Code>。
            </p>
            <p>
              权限至少勾选 <Code>projects</Code>（仓库读写）。不需要的权限不要勾选。
            </p>
            <p>提交后复制弹出的 Token。Gitee 只显示一次，关闭窗口后无法再次查看。</p>
          </GuideStep>

          <GuideStep n="3" title="填写本页">
            <p>服务商：Gitee</p>
            <p>Token：粘贴 Gitee 私人令牌</p>
            <p>
              用户名 / 组织：Gitee 个人空间地址，例如 <Code>your_name</Code>
            </p>
            <p>仓库名：只填仓库名，不要带完整网址</p>
            <p>
              分支：初始化后通常是 <Code>master</Code>；如果仓库改成了{" "}
              <Code>main</Code>，这里也必须改
            </p>
            <p>目录前缀：例如 <Code>images</Code></p>
            <p>CDN 基础地址：一般留空；使用自定义 CDN 时再填写</p>
          </GuideStep>

          <GuideStep n="4" title="验证上传">
            <p>
              在图床页面拖入图片并上传。成功后仓库会出现{" "}
              <Code>images/时间戳-文件名</Code>，链接形式为{" "}
              <Code>https://gitee.com/用户/仓库/raw/master/images/...</Code>。
            </p>
            <p>
              如果图片链接要求登录、返回 403 或显示防盗链提示，检查仓库是否公开；
              Gitee 对 raw 地址和请求频率有限制，不要用它承载大量高访问量图片。
            </p>
          </GuideStep>

          <GuideStep n="5" title="安全与撤销">
            <p>Token 只存在本机配置里。建议设置合理有效期，不要复用到其他服务。</p>
            <p>
              需要停用时，回到 Gitee 私人令牌页面删除对应的 Token；泄露后立即删除并
              重新生成，再更新本页。
            </p>
          </GuideStep>
        </div>
      )}

      <div className="mt-4 border-t border-mac-line pt-3">
        <p className="mb-1.5 text-[11.5px] font-medium text-mac-text">常见错误</p>
        <ul className="space-y-1.5 text-[10.5px] leading-4 text-mac-muted">
          <li>
            <strong className="text-mac-text">401 / Bad credentials</strong>
            ：Token 错误、过期或被撤销，重新生成并粘贴完整 Token。
          </li>
          <li>
            <strong className="text-mac-text">404 / Not Found</strong>
            ：用户名、仓库名或分支写错，或者仓库还是空的——先勾选 README
            初始化分支。
          </li>
          <li>
            <strong className="text-mac-text">403 / rate limit</strong>
            ：触发服务商频率限制，等待一段时间再试，或减少批量上传数量。
          </li>
          <li>
            <strong className="text-mac-text">上传成功但链接打不开</strong>
            ：检查分支、目录、仓库可见性和 CDN；Gitee 私有仓库和防盗链可能导致图片
            无法直出。
          </li>
          <li>
            <strong className="text-mac-text">Token 泄露</strong>
            ：立即到服务商后台撤销，再生成新的 Token；本机配置中重新保存。
          </li>
        </ul>
      </div>
    </div>
  );
}

export function SettingsImageBed() {
  const openImageBed = useExplorer((state) => state.openImageBed);
  const notify = useExplorer((state) => state.notify);
  const [config, setConfig] = useState<ImageBedConfig>(readImageBedConfig);
  const [guide, setGuide] = useState<ImageBedProvider>(readImageBedConfig().provider);
  const [guideOpen, setGuideOpen] = useState(false);
  const [repoUrl, setRepoUrl] = useState(() => {
    const initial = readImageBedConfig();
    if (!initial.owner || !initial.repo) return "";
    const host = initial.provider === "gitee" ? "gitee.com" : "github.com";
    return `https://${host}/${initial.owner}/${initial.repo}`;
  });
  const [urlError, setUrlError] = useState<string | null>(null);
  const configured = isImageBedConfigured(config);

  const applyRepositoryUrl = (value: string): boolean => {
    const parsed = parseRepositoryUrl(value);
    if (!parsed) return false;
    setGuide(parsed.provider);
    setUrlError(null);
    setConfig((previous) => ({
      ...previous,
      provider: parsed.provider,
      owner: parsed.owner,
      repo: parsed.repo,
      branch:
        parsed.branch ??
        (previous.provider !== parsed.provider
          ? parsed.provider === "gitee"
            ? "master"
            : "main"
          : previous.branch),
      pathPrefix: parsed.pathPrefix ?? previous.pathPrefix,
    }));
    return true;
  };

  const commitRepositoryUrl = () => {
    if (!repoUrl.trim()) {
      setUrlError(null);
      return;
    }
    if (!applyRepositoryUrl(repoUrl)) {
      setUrlError("无法识别这个仓库链接，请使用 GitHub / Gitee 仓库地址");
    }
  };

  const update = <K extends keyof ImageBedConfig>(
    key: K,
    value: ImageBedConfig[K],
  ) => setConfig((previous) => ({ ...previous, [key]: value }));

  const save = () => {
    writeImageBedConfig(config);
    notify("图床配置已保存");
  };

  const clear = () => {
    const next = {
      ...DEFAULT_IMAGE_BED_CONFIG,
      provider: config.provider,
    };
    setConfig(next);
    setRepoUrl("");
    setUrlError(null);
    writeImageBedConfig(next);
    notify("图床配置已清除");
  };

  return (
    <>
      <SettingsPageHeader
        title="图床"
        detail="把图片上传到 GitHub / Gitee 仓库并生成链接"
      />

      <SettingsSection title="服务">
        <SettingsRow
          title="上传后端"
          detail="图片写入仓库的指定目录；GitHub 默认使用 jsDelivr，Gitee 使用仓库 raw 地址。"
        >
          <span
            className={clsx(
              "rounded-full px-2 py-0.5 text-[11px]",
              configured
                ? "bg-[#30d158]/15 text-[#1f9d47] dark:text-[#30d158]"
                : "bg-black/[0.05] text-mac-muted dark:bg-white/[0.08]",
            )}
          >
            {configured ? "已配置" : "未配置"}
          </span>
        </SettingsRow>

        <SettingsRow
          title="申请教程"
          detail="GitHub / Gitee 仓库和 Token 的完整申请步骤、权限与常见错误。"
        >
          <button
            type="button"
            className={SETTINGS_BUTTON}
            onClick={() => {
              setGuide(config.provider);
              setGuideOpen(true);
            }}
          >
            查看申请教程
          </button>
        </SettingsRow>

        <SettingsRow
          title="打开图床"
          detail="选择图片、上传并复制 URL / Markdown。"
        >
          <button
            type="button"
            className={SETTINGS_BUTTON}
            onClick={openImageBed}
          >
            打开图床
          </button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="仓库">
        <div className="flex flex-col gap-3 px-3.5 py-3">
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-mac-text">服务商</span>
            <ToggleButtonGroup
              aria-label="图床服务商"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[config.provider]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0];
                if (next !== "github" && next !== "gitee") return;
                const provider = next as ImageBedProvider;
                setGuide(provider);
                setRepoUrl((previousUrl) => {
                  if (!config.owner || !config.repo) return previousUrl;
                  const host =
                    provider === "gitee" ? "gitee.com" : "github.com";
                  return `https://${host}/${config.owner}/${config.repo}`;
                });
                setConfig((previous) => ({
                  ...previous,
                  provider,
                  branch:
                    previous.branch === "main" || previous.branch === "master"
                      ? provider === "gitee"
                        ? "master"
                        : "main"
                      : previous.branch,
                }));
              }}
              size="sm"
              className={SEGMENT_TRACK}
            >
              <ToggleButton id="github" className={SEGMENT_CLASS}>
                GitHub
              </ToggleButton>
              <ToggleButton id="gitee" className={SEGMENT_CLASS}>
                Gitee
              </ToggleButton>
            </ToggleButtonGroup>
            <span className="text-[10.5px] text-mac-muted">
              当前：{imageBedProviderLabel(config.provider)}
            </span>
          </div>

          <Field
            label="仓库链接"
            hint="粘贴后自动解析用户名和仓库"
          >
            <input
              value={repoUrl}
              onChange={(event) => {
                const value = event.target.value;
                setRepoUrl(value);
                setUrlError(null);
                if (value.trim()) applyRepositoryUrl(value);
              }}
              onBlur={commitRepositoryUrl}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitRepositoryUrl();
                }
              }}
              spellCheck={false}
              placeholder="https://github.com/用户名/仓库名"
              className={FIELD}
            />
            {urlError && (
              <span className="text-[10.5px] leading-4 text-[#ff453a]">
                {urlError}
              </span>
            )}
          </Field>

          <Field
            label={config.provider === "gitee" ? "私人令牌" : "Personal access token"}
            hint={
              config.provider === "github"
                ? "需要 repo 权限"
                : "需要 projects 权限"
            }
          >
            <input
              type="password"
              value={config.token}
              onChange={(event) => update("token", event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="只保存在本机，不会写入仓库"
              className={FIELD}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="用户名 / 组织">
              <input
                value={config.owner}
                onChange={(event) => update("owner", event.target.value)}
                spellCheck={false}
                placeholder={config.provider === "gitee" ? "gitee 用户名" : "github 用户名"}
                className={FIELD}
              />
            </Field>
            <Field label="仓库名">
              <input
                value={config.repo}
                onChange={(event) => update("repo", event.target.value)}
                spellCheck={false}
                placeholder="image-hosting"
                className={FIELD}
              />
            </Field>
            <Field label="分支">
              <input
                value={config.branch}
                onChange={(event) => update("branch", event.target.value)}
                spellCheck={false}
                placeholder={config.provider === "gitee" ? "master" : "main"}
                className={FIELD}
              />
            </Field>
            <Field label="目录前缀" hint="默认 images">
              <input
                value={config.pathPrefix}
                onChange={(event) => update("pathPrefix", event.target.value)}
                spellCheck={false}
                placeholder="images"
                className={FIELD}
              />
            </Field>
          </div>

          <Field
            label="CDN 基础地址"
            hint="可选；留空使用默认链接"
          >
            <input
              value={config.cdnBase}
              onChange={(event) => update("cdnBase", event.target.value)}
              spellCheck={false}
              placeholder={
                config.provider === "gitee"
                  ? "https://gitee.com/user/repo/raw/master/images"
                  : "https://cdn.jsdelivr.net/gh/user/repo@main/images"
              }
              className={FIELD}
            />
          </Field>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={save}
              className={`${SETTINGS_BUTTON} border-transparent bg-mac-blue text-white hover:bg-mac-blue/90`}
            >
              保存配置
            </button>
            <button
              type="button"
              onClick={clear}
              className="rounded-[6px] px-2 py-1 text-[11.5px] text-mac-muted transition-colors hover:bg-black/[0.05] hover:text-mac-text dark:hover:bg-white/[0.08]"
            >
              清除
            </button>
            <span className="text-[10.5px] leading-4 text-mac-muted">
              建议使用只授权单个仓库、可随时撤销的 Token
            </span>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="说明">
        <SettingsRow
          title="Gitee 支持"
          detail="Gitee 通过 OpenAPI 写入仓库，图片链接使用 gitee.com 的 raw 地址；仓库需为公开仓库，否则浏览器可能无法直接显示。"
        >
          <span className="text-[11px] text-mac-muted">已支持</span>
        </SettingsRow>
        <SettingsRow
          title="GitHub 支持"
          detail="默认生成 jsDelivr CDN 链接；私有仓库需要填写可公开访问的 CDN 基础地址。"
        >
          <span className="text-[11px] text-mac-muted">已支持</span>
        </SettingsRow>
      </SettingsSection>

      <Modal.Backdrop isOpen={guideOpen} onOpenChange={setGuideOpen}>
        <Modal.Container placement="center">
          <Modal.Dialog className="w-[700px] max-w-[calc(100vw-48px)] gap-0 rounded-[12px] p-0!">
            <Modal.Header className="justify-start px-5 pb-0 pt-5">
              <Modal.Heading className="text-left text-[14px] font-semibold text-mac-text">
                图床申请教程
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="max-h-[70vh] overflow-y-auto px-5 pb-4 pt-3">
              <GuideContent provider={guide} onChange={setGuide} />
            </Modal.Body>
            <Modal.Footer className="justify-end px-5 pb-4 pt-0">
              <button
                type="button"
                className={SETTINGS_BUTTON}
                onClick={() => setGuideOpen(false)}
              >
                关闭
              </button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

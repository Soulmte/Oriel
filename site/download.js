/**
 * Resolves the latest installer for the download buttons.
 *
 * The site ships a copy of `update.json` (the same manifest the in-app updater
 * reads from the Gitee mirror), so this works even when api.github.com is slow
 * or blocked. If that file is missing, fall back to the GitHub release API.
 * The Gitee button stays primary: it is the China-facing source.
 */
(() => {
  const GITEE_REPO = "rain-drops/oriel";
  const GITHUB_REPO = "Soulmte/Oriel";

  const primary = document.querySelector("[data-download-primary]");
  const mirror = document.querySelector("[data-download-mirror]");
  const release = document.querySelector("[data-download-release]");
  const ctas = [...document.querySelectorAll("[data-download-cta]")];
  if (!primary && !mirror && !release && ctas.length === 0) return;

  const formatSize = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const formatDate = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate(),
    ).padStart(2, "0")}`;
  };

  /** Prefer the NSIS setup, then any exe, then the MSI. */
  const pickInstaller = (assets) => {
    const list = Array.isArray(assets) ? assets : [];
    return (
      list.find((asset) => /-setup\.exe$/i.test(asset.name)) ||
      list.find((asset) => /\.exe$/i.test(asset.name)) ||
      list.find((asset) => /\.msi$/i.test(asset.name)) ||
      null
    );
  };

  const giteeUrl = (tag, name) =>
    `https://gitee.com/${GITEE_REPO}/releases/download/${encodeURIComponent(
      tag,
    )}/${encodeURIComponent(name)}`;

  const githubUrl = (tag, name) =>
    `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(
      tag,
    )}/${encodeURIComponent(name)}`;

  const readSameOriginManifest = async () => {
    try {
      const response = await fetch("./update.json", { cache: "no-store" });
      if (!response.ok) return null;
      const data = await response.json();
      return data && data.tag ? data : null;
    } catch {
      return null;
    }
  };

  const readGithubRelease = async () => {
    try {
      const response = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
        { headers: { Accept: "application/vnd.github+json" } },
      );
      if (!response.ok) return null;
      const data = await response.json();
      return {
        tag: data.tag_name,
        publishedAt: data.published_at,
        assets: (data.assets || []).map((asset) => ({
          name: asset.name,
          size: asset.size,
        })),
      };
    } catch {
      return null;
    }
  };

  const apply = (manifest) => {
    if (!manifest || !manifest.tag) return;
    const asset = pickInstaller(manifest.assets);
    if (!asset) return;

    const tag = String(manifest.tag).trim();
    const direct = giteeUrl(tag, asset.name);
    if (primary) primary.href = direct;
    if (mirror) mirror.href = githubUrl(tag, asset.name);
    for (const cta of ctas) {
      cta.href = direct;
      cta.title = `直接下载最新版 ${tag}`;
    }

    if (release) {
      const size = formatSize(asset.size);
      const date = formatDate(manifest.publishedAt);
      release.textContent = [
        `最新版本 ${tag}`,
        size,
        date,
      ]
        .filter(Boolean)
        .join(" · ");
    }
  };

  (async () => {
    const manifest = (await readSameOriginManifest()) || (await readGithubRelease());
    apply(manifest);
  })();
})();

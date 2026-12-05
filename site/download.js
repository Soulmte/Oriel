/**
 * Resolves the latest installer and picks the closest download source:
 * mainland China → Gitee, everywhere else → GitHub.
 *
 * The country comes from a public IP lookup. A locale/timezone guess is applied
 * immediately, so the button is correct before the lookup finishes, and it also
 * covers networks where the lookup is blocked. Installers and the version come
 * from the published update.json, with the GitHub release API as a fallback.
 */
(() => {
  const GITEE_REPO = "rain-drops/oriel";
  const GITHUB_REPO = "Soulmte/Oriel";
  const CHINA = "CN";

  const ctas = [...document.querySelectorAll("[data-download-cta]")];
  const alternate = document.querySelector("[data-download-alternate]");
  const release = document.querySelector("[data-download-release]");
  const source = document.querySelector("[data-download-source]");
  if (!alternate && !release && !source && ctas.length === 0) return;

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

  const giteeUrl = (tag, name) =>
    `https://gitee.com/${GITEE_REPO}/releases/download/${encodeURIComponent(
      tag,
    )}/${encodeURIComponent(name)}`;

  const githubUrl = (tag, name) =>
    `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(
      tag,
    )}/${encodeURIComponent(name)}`;

  /** Gitee-first before the IP lookup, and when the lookup cannot run. */
  const localeLooksChina = () => {
    const languages = [navigator.language, ...(navigator.languages || [])].filter(Boolean);
    const chinese = languages.some((language) => /^zh(-|$)/i.test(language));
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const chinaZone =
      /^Asia\/(Shanghai|Chongqing|Urumqi|Harbin|Macau|Hong_Kong|Taipei)$/.test(zone);
    return chinese || chinaZone;
  };

  /** The static hrefs already point at the current fallback version. */
  const readFallback = () => {
    const sample = ctas[0] || alternate;
    if (!sample) return null;
    try {
      const parts = new URL(sample.getAttribute("href"), location.href).pathname
        .split("/")
        .filter(Boolean);
      const name = decodeURIComponent(parts.pop() || "");
      const tag = decodeURIComponent(parts.pop() || "");
      if (!/^v?\d+\.\d+\.\d+/.test(tag) || !/\.(exe|msi)$/i.test(name)) return null;
      return { tag, name };
    } catch {
      return null;
    }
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

  const applySource = (tag, name, china, info) => {
    const direct = china ? giteeUrl(tag, name) : githubUrl(tag, name);
    const other = china ? githubUrl(tag, name) : giteeUrl(tag, name);

    for (const cta of ctas) {
      cta.href = direct;
      cta.title = `${china ? "国内 Gitee" : "GitHub"} 下载最新版 ${tag}`;
    }

    if (alternate) {
      alternate.href = other;
      alternate.textContent = china ? "GitHub 下载" : "Gitee 下载";
      alternate.title = china ? "从 GitHub 下载最新版" : "从 Gitee 下载最新版";
    }

    if (source) source.textContent = china ? "Gitee（国内）" : "GitHub（海外）";

    if (release && info) {
      release.textContent = [
        `最新版本 ${tag}`,
        formatSize(info.size),
        formatDate(info.publishedAt),
      ]
        .filter(Boolean)
        .join(" · ");
    }
  };

  const fetchJson = async (url, options, timeoutMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };

  const readCountry = async () => {
    const sources = [
      ["https://api.country.is/", (data) => data.country],
      ["https://get.geojs.io/v1/ip/country.json", (data) => data.country],
    ];
    for (const [url, pick] of sources) {
      const data = await fetchJson(url, { cache: "no-store" }, 1800);
      const code = data ? pick(data) : null;
      if (code) return String(code).toUpperCase();
    }
    return null;
  };

  const readManifest = async () => {
    const local = await fetchJson("./update.json", { cache: "no-store" }, 2500);
    if (local && local.tag) return local;

    const github = await fetchJson(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
      { headers: { Accept: "application/vnd.github+json" } },
      3000,
    );
    if (!github) return null;
    return {
      tag: github.tag_name,
      publishedAt: github.published_at,
      assets: (github.assets || []).map((asset) => ({
        name: asset.name,
        size: asset.size,
      })),
    };
  };

  const fallback = readFallback();
  if (fallback) applySource(fallback.tag, fallback.name, localeLooksChina(), null);

  (async () => {
    const manifestPromise = readManifest();
    const country = await readCountry();
    const china = country ? country === CHINA : localeLooksChina();

    // Settle the source first; the version/URLs can follow from the manifest.
    if (fallback) applySource(fallback.tag, fallback.name, china, null);

    const manifest = await manifestPromise;
    if (manifest) {
      const asset = pickInstaller(manifest.assets);
      if (asset) {
        applySource(manifest.tag, asset.name, china, {
          size: asset.size,
          publishedAt: manifest.publishedAt,
        });
        return;
      }
    }
    if (fallback) applySource(fallback.tag, fallback.name, china, null);
  })();
})();

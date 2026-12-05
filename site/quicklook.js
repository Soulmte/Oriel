/**
 * Quick Look-style preview for the landing page screenshots.
 *
 * Every element with `data-preview` becomes a trigger: click it, or focus it
 * and press Space/Enter. The overlay shows the full-resolution screenshot,
 * arrows walk through the other screenshots, and Space/Esc/backdrop closes it.
 */
(() => {
  const overlay = document.getElementById("lp-quicklook");
  if (!overlay) return;

  const figures = [...document.querySelectorAll("[data-preview]")];
  if (figures.length === 0) return;

  const image = overlay.querySelector("[data-quicklook-image]");
  const title = overlay.querySelector("[data-quicklook-title]");
  if (!(image instanceof HTMLImageElement) || !title) return;

  const items = figures.map((figure) => {
    const img = figure.querySelector("img");
    const caption = figure.querySelector("figcaption");
    return {
      figure,
      src: img?.getAttribute("src") || "",
      alt: img?.getAttribute("alt") || "截图",
      caption:
        caption?.textContent?.trim() || img?.getAttribute("alt")?.trim() || "截图",
    };
  });

  for (const [index, item] of items.entries()) {
    const { figure } = item;
    figure.tabIndex = 0;
    figure.setAttribute("role", "button");
    figure.setAttribute("aria-label", `预览：${item.caption}`);
    if (!figure.querySelector(".lp-preview-hint")) {
      const hint = document.createElement("span");
      hint.className = "lp-preview-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.textContent = "空格预览";
      figure.append(hint);
    }
    figure.dataset.previewIndex = String(index);
  }

  let index = 0;
  let lastFocus = null;

  const show = (next) => {
    index = (next + items.length) % items.length;
    const item = items[index];
    image.src = item.src;
    image.alt = item.alt;
    title.textContent = item.caption;
  };

  const open = (next) => {
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    show(next);
    overlay.hidden = false;
    document.documentElement.classList.add("lp-quicklook-open");
    overlay.querySelector(".lp-quicklook__close")?.focus();
  };

  const close = () => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    image.removeAttribute("src");
    document.documentElement.classList.remove("lp-quicklook-open");
    if (lastFocus && document.contains(lastFocus)) {
      lastFocus.focus({ preventScroll: true });
    }
    lastFocus = null;
  };

  document.addEventListener("click", (event) => {
    if (!overlay.hidden) {
      const closer = event.target.closest?.("[data-quicklook-close]");
      if (closer) {
        event.preventDefault();
        close();
      }
      return;
    }

    const figure = event.target.closest?.("[data-preview]");
    if (!figure) return;
    event.preventDefault();
    figure.focus({ preventScroll: true });
    open(Number(figure.dataset.previewIndex || 0));
  });

  document.addEventListener("keydown", (event) => {
    if (!overlay.hidden) {
      if (event.key === "Escape" || event.key === " " || event.key === "Enter") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        show(index + 1);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        show(index - 1);
        return;
      }
      return;
    }

    const target = event.target;
    const figure = target instanceof Element ? target.closest("[data-preview]") : null;
    if (figure && (event.key === " " || event.key === "Enter")) {
      event.preventDefault();
      figure.focus({ preventScroll: true });
      open(Number(figure.dataset.previewIndex || 0));
    }
  });
})();

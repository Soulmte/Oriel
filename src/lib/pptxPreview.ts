/** Slide rendering helpers shared by the Quick Look overlay and the inspector. */

/** Logical width every slide is laid out at before the stage scales it down. */
export const PPTX_RENDER_WIDTH = 1280;

/**
 * Unpacking a deck multiplies its size several times in memory, so very large
 * files are left to the default application instead of stalling the webview.
 */
export const PPTX_MAX_BYTES = 200 * 1024 * 1024;

export type PptxViewer = ReturnType<(typeof import("pptx-preview"))["init"]>;

/**
 * Scale the rendered deck to the available box. `zoom` is used rather than a
 * transform so the wrapper's layout size follows the visual size, which keeps
 * the centring and clipping inside the scroll box correct.
 */
export function fitPptxStage(
  container: HTMLElement,
  stage: HTMLElement,
  padding = 24,
) {
  const wrapper = stage.querySelector<HTMLElement>(".pptx-preview-wrapper");
  const slide = stage.querySelector<HTMLElement>(".pptx-preview-slide-wrapper");
  if (!wrapper || !slide) return;
  wrapper.style.zoom = "1";
  const naturalWidth = wrapper.offsetWidth || PPTX_RENDER_WIDTH;
  const naturalHeight = slide.offsetHeight || naturalWidth * 0.5625;
  const availableWidth = Math.max(1, container.clientWidth - padding);
  const availableHeight = Math.max(1, container.clientHeight - padding);
  const zoom = Math.min(
    availableWidth / naturalWidth,
    availableHeight / naturalHeight,
  );
  wrapper.style.zoom = String(Math.max(0.04, Math.min(1.5, zoom)));
}

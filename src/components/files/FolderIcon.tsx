import { clsx } from "clsx";

/**
 * Finder-style folder with a landscape A4 sheet (ratio ~1.414:1) peeking out
 * when `hasContent` is true.
 */
export function FolderIcon({
  size = 16,
  selected = false,
  hasContent = false,
  className,
}: {
  size?: number;
  /** Selected rows sit on an accent fill, so the folder turns a lit white. */
  selected?: boolean;
  /** A landscape A4 sheet peeks out of the top when the directory holds anything. */
  hasContent?: boolean;
  className?: string;
}) {
  const width = size;
  const height = size * 0.82;
  const radius = Math.max(2, size * 0.13);

  // 横版 A4 比例：宽 / 高 ≈ 297 / 210 = 1.414
  const a4Ratio = 297 / 210;
  const paperWidth = Math.min(width * 0.72, Math.max(size * 0.56, width * 0.66));
  const paperHeight = paperWidth / a4Ratio;
  const paperLeft = (width - paperWidth) * 0.52;
  const paperTop = height * 0.04;

  const fold = Math.max(1.8, Math.min(paperWidth, paperHeight) * 0.22);

  const backFill = selected
    ? "linear-gradient(180deg, rgba(255,255,255,0.92), rgba(214,230,255,0.88))"
    : "linear-gradient(180deg, color-mix(in srgb, var(--folder-tint) 46%, white), var(--folder-tint))";

  const tabFill = selected
    ? "rgba(255,255,255,0.85)"
    : "color-mix(in srgb, var(--folder-tint) 58%, white)";

  const frontFill = selected
    ? "linear-gradient(180deg, #ffffff 0%, #f1f7ff 54%, #cfe3ff 100%)"
    : "linear-gradient(180deg, color-mix(in srgb, var(--folder-tint) 42%, white) 0%, var(--folder-tint) 48%, color-mix(in srgb, var(--folder-tint) 76%, black) 100%)";

  const paperBg = selected
    ? "linear-gradient(180deg, #ffffff 0%, #f8fbff 100%)"
    : "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)";

  const paperShadow = selected
    ? "0 0 0 0.75px rgba(15, 52, 110, 0.24), 0 1px 2px rgba(15, 52, 110, 0.16)"
    : "0 0 0 0.75px rgba(15, 23, 42, 0.16), 0 1px 2px rgba(15, 23, 42, 0.12)";

  const frontShadow = selected
    ? "inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(20, 68, 145, 0.22), 0 0 0 0.5px rgba(20, 68, 145, 0.14), 0 1.5px 3px rgba(10, 40, 90, 0.28)"
    : "inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -1px 0 rgba(0,0,0,0.08), 0 1px 1.5px rgba(0,0,0,0.18)";

  return (
    <span
      aria-hidden="true"
      className={clsx("relative block shrink-0 select-none", className)}
      style={{ width, height }}
    >
      {/* 文件夹左侧 Tab */}
      <span
        className="absolute"
        style={{
          left: 0,
          top: height * 0.06,
          width: width * 0.42,
          height: height * 0.24,
          borderRadius: `${radius}px ${radius}px 0 0`,
          background: tabFill,
        }}
      />

      {/* 文件夹后背板 */}
      <span
        className="absolute"
        style={{
          left: 0,
          top: height * 0.14,
          width,
          height: height * 0.58,
          borderRadius: radius,
          background: backFill,
        }}
      />

      {/* 横版 A4 纸张：仅在有内容时探出 */}
      {hasContent && (
        <span
          className="absolute overflow-hidden"
          style={{
            left: paperLeft,
            top: paperTop,
            width: paperWidth,
            height: paperHeight,
            borderRadius: Math.max(1.2, size * 0.05),
            background: paperBg,
            transform: "rotate(-2.5deg)",
            transformOrigin: "bottom center",
            boxShadow: paperShadow,
          }}
        >
          {/* 顶部微弱排版线条，增强横版纸张辨识度（大尺寸下更明显） */}
          <span
            className="block"
            style={{
              marginTop: paperHeight * 0.22,
              marginLeft: paperWidth * 0.14,
              width: paperWidth * 0.48,
              height: Math.max(1, paperHeight * 0.07),
              borderRadius: 999,
              background: selected
                ? "rgba(30, 64, 120, 0.28)"
                : "rgba(100, 116, 139, 0.28)",
            }}
          />
          <span
            className="block"
            style={{
              marginTop: paperHeight * 0.12,
              marginLeft: paperWidth * 0.14,
              width: paperWidth * 0.64,
              height: Math.max(1, paperHeight * 0.06),
              borderRadius: 999,
              background: selected
                ? "rgba(30, 64, 120, 0.2)"
                : "rgba(148, 163, 184, 0.22)",
            }}
          />

          {/* 右上角折角 */}
          <span
            aria-hidden="true"
            className="absolute"
            style={{
              right: 0,
              top: 0,
              width: fold,
              height: fold,
              background: selected
                ? "linear-gradient(225deg, transparent 48%, rgba(30, 64, 120, 0.28) 50%, rgba(147, 180, 235, 0.78) 100%)"
                : "linear-gradient(225deg, transparent 48%, rgba(148, 163, 184, 0.35) 50%, rgba(203, 213, 225, 0.85) 100%)",
              borderBottomLeftRadius: Math.max(1, fold * 0.25),
            }}
          />
        </span>
      )}

      {/* 文件夹前盖板 */}
      <span
        className="absolute"
        style={{
          left: 0,
          top: height * 0.28,
          width,
          height: height * 0.72,
          borderRadius: radius,
          background: frontFill,
          boxShadow: frontShadow,
        }}
      />
    </span>
  );
}
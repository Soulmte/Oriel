import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Minimal row virtualizer.
 *
 * A folder can hold thousands of entries; mounting one DOM node (and one SF
 * Symbol) per entry freezes the window. Only the rows around the viewport are
 * rendered here, so scrolling stays smooth regardless of folder size.
 *
 * Rows are uniform by default. Pass `heights` instead of `count`/`rowHeight`
 * when rows differ in height (for example a grid whose group headers are
 * shorter than its icon rows); `offsets` then maps each row to its top edge.
 */
export function useVirtualRows({
  count,
  rowHeight,
  columns = 1,
  overscan = 6,
  heights,
}: {
  count?: number;
  rowHeight?: number;
  columns?: number;
  overscan?: number;
  /** Explicit per-row heights; ignores `count`, `rowHeight` and `columns`. */
  heights?: number[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const frame = useRef(0);
  const latest = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;

    const measure = () => setViewportHeight(node.clientHeight);
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const onScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    // Keep the newest position: a frame can see several scroll events, and the
    // one that must be rendered is the last one.
    latest.current = event.currentTarget.scrollTop;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setScrollTop(latest.current);
    });
  }, []);

  const layout = useMemo(() => {
    if (heights) {
      const offsets = new Array<number>(heights.length);
      let total = 0;
      for (let index = 0; index < heights.length; index += 1) {
        offsets[index] = total;
        total += heights[index];
      }
      return { rowCount: heights.length, offsets, total, heights };
    }
    const unit = rowHeight ?? 0;
    const rowCount = Math.max(0, Math.ceil((count ?? 0) / Math.max(1, columns)));
    return { rowCount, offsets: null as number[] | null, total: rowCount * unit, heights: null as number[] | null };
  }, [heights, count, rowHeight, columns]);

  const { rowCount, offsets, total: totalHeight } = layout;

  let first: number;
  let last: number;
  if (offsets && layout.heights) {
    const rowHeights = layout.heights;
    // First row whose bottom edge is past the top of the viewport.
    let low = 0;
    let high = rowCount - 1;
    let start = rowCount;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (offsets[middle] + rowHeights[middle] > scrollTop) {
        start = middle;
        high = middle - 1;
      } else {
        low = middle + 1;
      }
    }
    // First row that begins at or past the bottom of the viewport.
    const endY = scrollTop + viewportHeight;
    let lowEnd = 0;
    let highEnd = rowCount - 1;
    let end = rowCount;
    while (lowEnd <= highEnd) {
      const middle = (lowEnd + highEnd) >> 1;
      if (offsets[middle] >= endY) {
        end = middle;
        highEnd = middle - 1;
      } else {
        lowEnd = middle + 1;
      }
    }
    first = Math.max(0, start - overscan);
    last = Math.min(rowCount, end + overscan);
  } else {
    const unit = Math.max(1, layout.rowCount ? (totalHeight / layout.rowCount) : 1);
    const visibleRows = Math.ceil(viewportHeight / unit) + overscan * 2;
    first = Math.max(0, Math.floor(scrollTop / unit) - overscan);
    last = Math.min(rowCount, first + visibleRows);
  }

  return {
    ref,
    onScroll,
    rows: rowCount,
    first,
    last,
    scrollTop,
    viewportHeight,
    offsets,
    totalHeight,
  };
}

/**
 * Pure layout + geometry helpers for the reader (unit tested).
 *
 * Coordinates for highlights are stored normalized (0..1) relative to the page as
 * displayed with no user rotation, so they are independent of zoom, screen size
 * and the rotation the reader happens to use.
 */

export type Rotation = 0 | 90 | 180 | 270;
export interface NRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function normalizeRotation(r: number): Rotation {
  return ((((Math.round(r / 90) * 90) % 360) + 360) % 360) as Rotation;
}

/** Page size in CSS px at a given scale and user rotation. */
export function displaySize([w, h]: [number, number], scale: number, rotation: Rotation) {
  return rotation % 180 === 0 ? { width: w * scale, height: h * scale } : { width: h * scale, height: w * scale };
}

function rotatePoint(x: number, y: number, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 90:
      return [1 - y, x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [y, 1 - x];
    default:
      return [x, y];
  }
}

/** Unrotated normalized rect → normalized rect in the rotated display. */
export function rotateRect(r: NRect, rotation: Rotation): NRect {
  const [x1, y1] = rotatePoint(r.x, r.y, rotation);
  const [x2, y2] = rotatePoint(r.x + r.w, r.y + r.h, rotation);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

/** Rotated display normalized rect → unrotated normalized rect (inverse of rotateRect). */
export function unrotateRect(r: NRect, rotation: Rotation): NRect {
  return rotateRect(r, normalizeRotation(360 - rotation));
}

/** Merges rects that sit on the same text line and touch/overlap horizontally. */
export function mergeLineRects(rects: NRect[], tolerance = 0.004): NRect[] {
  const sorted = [...rects].filter((r) => r.w > 0.0005 && r.h > 0.0005).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: NRect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y - r.y) < last.h * 0.5 && Math.abs(last.h - r.h) < Math.max(last.h, r.h) * 0.6;
    if (sameLine && r.x <= last.x + last.w + tolerance) {
      const x = Math.min(last.x, r.x);
      const y = Math.min(last.y, r.y);
      last.w = Math.max(last.x + last.w, r.x + r.w) - x;
      last.h = Math.max(last.y + last.h, r.y + r.h) - y;
      last.x = x;
      last.y = y;
    } else {
      out.push({ ...r });
    }
  }
  return out.map((r) => ({ x: clamp(r.x), y: clamp(r.y), w: clamp(r.w), h: clamp(r.h) }));
}

const clamp = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1e5) / 1e5));

// ── Continuous (vertical) layout ──

export interface ContinuousLayout {
  tops: number[];
  heights: number[];
  widths: number[];
  total: number;
  maxWidth: number;
}

export function buildContinuousLayout(pageSizes: [number, number][], scale: number, rotation: Rotation, gap: number, padding = 24): ContinuousLayout {
  const tops: number[] = [];
  const heights: number[] = [];
  const widths: number[] = [];
  let y = padding;
  let maxWidth = 0;
  for (const s of pageSizes) {
    const { width, height } = displaySize(s, scale, rotation);
    tops.push(y);
    heights.push(height);
    widths.push(width);
    maxWidth = Math.max(maxWidth, width);
    y += height + gap;
  }
  return { tops, heights, widths, total: y - gap + padding, maxWidth };
}

/** Index of the page containing y (binary search). */
export function pageAt(layout: ContinuousLayout, y: number) {
  let lo = 0;
  let hi = layout.tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (layout.tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Reading position from scroll state. The anchor is a "reading line" a fixed
 * fraction down the viewport; the page under it is the current page, and the
 * offset is how far down that page the line sits. Restoring puts the same spot
 * of the same page back under the line — on any screen size or zoom.
 */
export function positionFromScroll(layout: ContinuousLayout, scrollTop: number, viewportHeight: number, lineRatio = 0.15) {
  const line = scrollTop + viewportHeight * lineRatio;
  // Browsers round scrollTop to (sub)pixels: a position restored exactly at a page's top
  // edge can land a fraction of a pixel above it. Treat the last 2px before a page as that page.
  const i = pageAt(layout, line + 2);
  const offset = (line - layout.tops[i]) / layout.heights[i];
  return { page: i + 1, offset: Math.min(Math.max(offset, 0), 0.9999) };
}

export function scrollForPosition(layout: ContinuousLayout, page: number, offset: number, viewportHeight: number, lineRatio = 0.15) {
  const i = Math.min(Math.max(page - 1, 0), layout.tops.length - 1);
  return Math.max(0, layout.tops[i] + offset * layout.heights[i] - viewportHeight * lineRatio);
}

/** Base scale (CSS px per PDF point) for fit-to-width or fit-to-page. */
export function fitScale(opts: {
  pageSizes: [number, number][];
  rotation: Rotation;
  containerWidth: number;
  containerHeight: number;
  maxWidth: number;
  fit: "width" | "page";
  pagesPerRow?: number;
  padding?: number;
}) {
  const { pageSizes, rotation, containerWidth, containerHeight, maxWidth, fit, pagesPerRow = 1, padding = 24 } = opts;
  if (!pageSizes.length) return 1;
  let w = 0;
  let h = 0;
  for (const s of pageSizes.slice(0, 50)) {
    const d = displaySize(s, 1, rotation);
    w = Math.max(w, d.width);
    h = Math.max(h, d.height);
  }
  const availW = Math.max(100, Math.min(containerWidth, maxWidth) - padding * 2);
  const byWidth = availW / (w * pagesPerRow + (pagesPerRow - 1) * 12);
  if (fit === "width") return byWidth;
  const byHeight = Math.max(100, containerHeight - padding * 2) / h;
  return Math.min(byWidth, byHeight);
}

/** Spreads for double-page view: page 1 alone (cover), then 2-3, 4-5, … */
export function spreadFor(page: number, total: number): number[] {
  if (page <= 1) return [1];
  const left = page % 2 === 0 ? page : page - 1;
  return left + 1 <= total ? [left, left + 1] : [left];
}

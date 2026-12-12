// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Viewport maths for the canvas. A viewport maps world coordinates to screen pixels:
 * `screen = world * zoom + (x, y)`. The saved `canvas.viewport` uses the same three numbers.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** Zoom limits: 10 % to 400 %. One place so the toolbar, keys, wheel and fit agree. */
export const ZOOM_LIMITS = { min: 0.1, max: 4 } as const;
/** Steps used by the zoom buttons and the + and - keys. */
export const ZOOM_STEP = 1.2;
/** Screen pixels added around the visible area when deciding what to mount. */
export const VISIBLE_OVERSCAN_PX = 300;
/** Below this zoom, cards draw as a coloured block with a title (founder decision P-9). */
export const LOW_DETAIL_ZOOM = 0.35;

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, zoom));
}

export function screenToWorld(v: Viewport, p: Point): Point {
  return { x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom };
}

export function worldToScreen(v: Viewport, p: Point): Point {
  return { x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y };
}

export function worldRectToScreen(v: Viewport, r: Rect): Rect {
  return {
    x: r.x * v.zoom + v.x,
    y: r.y * v.zoom + v.y,
    width: r.width * v.zoom,
    height: r.height * v.zoom,
  };
}

/** Moves the view by a number of screen pixels. */
export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { x: v.x + dx, y: v.y + dy, zoom: v.zoom };
}

/** Zooms to `nextZoom` keeping the world point under `screenPoint` where it is. */
export function zoomAt(v: Viewport, screenPoint: Point, nextZoom: number): Viewport {
  const zoom = clampZoom(nextZoom);
  const world = screenToWorld(v, screenPoint);
  return { x: screenPoint.x - world.x * zoom, y: screenPoint.y - world.y * zoom, zoom };
}

/**
 * Converts a wheel delta to pixels. Browsers report pixels (mode 0), lines (1) or pages (2);
 * Firefox on Windows sends lines.
 */
export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize = 800): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * pageSize;
  return delta;
}

/**
 * The zoom factor for a Ctrl+wheel or pinch delta in pixels. Precision touchpads send small
 * deltas many times a second; a mouse wheel sends about 100 at a time. The delta is capped so
 * one fast flick cannot jump past the whole range.
 */
export function wheelZoomFactor(deltaPixels: number): number {
  const capped = Math.max(-60, Math.min(60, deltaPixels));
  return Math.exp(-capped * 0.0035);
}

/** The world rectangle on screen, grown by `overscanPx` screen pixels on every side. */
export function visibleWorldRect(
  v: Viewport,
  width: number,
  height: number,
  overscanPx = VISIBLE_OVERSCAN_PX,
): Rect {
  const topLeft = screenToWorld(v, { x: -overscanPx, y: -overscanPx });
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: (width + overscanPx * 2) / v.zoom,
    height: (height + overscanPx * 2) / v.zoom,
  };
}

/** The smallest rectangle holding every rectangle given, or null for none. */
export function unionRects(rects: Iterable<Rect>): Rect | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let any = false;
  for (const r of rects) {
    any = true;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return any ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null;
}

/**
 * The viewport that shows `rect` whole, centred, with `padding` screen pixels around it. Never
 * zooms in past `maxZoom` (100 % by default), so fitting one small card does not blow it up.
 */
export function fitViewport(
  rect: Rect,
  width: number,
  height: number,
  padding = 48,
  maxZoom = 1,
): Viewport {
  const availW = Math.max(1, width - padding * 2);
  const availH = Math.max(1, height - padding * 2);
  const zoom = clampZoom(
    Math.min(maxZoom, availW / Math.max(1, rect.width), availH / Math.max(1, rect.height)),
  );
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return { x: width / 2 - cx * zoom, y: height / 2 - cy * zoom, zoom };
}

/** The smallest pan that brings `rect` fully into view with `margin` pixels, at the same zoom. */
export function scrollIntoView(
  v: Viewport,
  rect: Rect,
  width: number,
  height: number,
  margin = 48,
): Viewport {
  const s = worldRectToScreen(v, rect);
  let dx = 0;
  let dy = 0;
  if (s.width + margin * 2 > width) dx = width / 2 - (s.x + s.width / 2);
  else if (s.x < margin) dx = margin - s.x;
  else if (s.x + s.width > width - margin) dx = width - margin - (s.x + s.width);
  if (s.height + margin * 2 > height) dy = height / 2 - (s.y + s.height / 2);
  else if (s.y < margin) dy = margin - s.y;
  else if (s.y + s.height > height - margin) dy = height - margin - (s.y + s.height);
  return dx === 0 && dy === 0 ? v : panBy(v, dx, dy);
}

/**
 * A viewport part way from `a` to `b` (t from 0 to 1), moving the centre of the screen in a
 * straight line and the zoom evenly in log space, so a zoom animation feels even.
 */
export function interpolateViewport(
  a: Viewport,
  b: Viewport,
  t: number,
  width: number,
  height: number,
): Viewport {
  const centre = { x: width / 2, y: height / 2 };
  const ca = screenToWorld(a, centre);
  const cb = screenToWorld(b, centre);
  const zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * t);
  const cx = ca.x + (cb.x - ca.x) * t;
  const cy = ca.y + (cb.y - ca.y) * t;
  return { x: centre.x - cx * zoom, y: centre.y - cy * zoom, zoom };
}

/** Ease in and out for animations. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function rectContainsPoint(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

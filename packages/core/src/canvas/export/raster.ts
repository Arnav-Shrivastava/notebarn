// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * How big a picture of the canvas may be (prompt 4.7, R3). Browsers refuse canvases above a side
 * or pixel limit, so a large canvas at 2x or 3x cannot always be drawn. The scale is lowered to
 * the largest that fits, and the dialog says so; nothing fails without a message.
 */

/** The longest side, in pixels, that every supported webview can draw. */
export const MAX_RASTER_SIDE = 16_384;
/** The most pixels in one picture (100 million: about 400 MB of memory while it is drawn). */
export const MAX_RASTER_PIXELS = 100_000_000;
/** The smallest scale offered before the canvas is too large to export as a picture. */
export const MIN_RASTER_SCALE = 0.05;

export interface RasterPlan {
  /** The scale that will be used. */
  scale: number;
  /** The scale that was asked for. */
  requested: number;
  /** True when the scale had to be lowered. */
  lowered: boolean;
  /** True when even the smallest allowed scale does not fit. */
  tooLarge: boolean;
  width: number;
  height: number;
}

export function planRaster(width: number, height: number, requested: number): RasterPlan {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const bySide = MAX_RASTER_SIDE / Math.max(w, h);
  const byArea = Math.sqrt(MAX_RASTER_PIXELS / (w * h));
  const fit = Math.min(bySide, byArea);
  // Round down to two decimals so the pixel size is never over the limit.
  const scale = requested <= fit ? requested : Math.floor(fit * 100) / 100;
  const tooLarge = scale < MIN_RASTER_SCALE;
  return {
    scale,
    requested,
    lowered: scale < requested,
    tooLarge,
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** The size of the one PDF page: the content in points, shrunk to the format's 14,400 point limit. */
export function pdfPageSize(width: number, height: number): { width: number; height: number } {
  const limit = 14_400;
  const k = Math.min(1, limit / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  arrowHead,
  type CanvasConnector,
  type ConnectorGeometry,
  GRID_SIZE,
  type Point,
  type Rect,
  type SnapGuide,
  type Viewport,
} from '@notebarn/core';

/** Colours read once from the design tokens so drawing never touches the DOM per connector. */
export interface LayerTheme {
  line: string;
  selected: string;
  label: string;
  labelBg: string;
  grid: string;
  guide: string;
  hl: Record<string, string>;
  /** Highlight backgrounds, for low-detail cards. */
  hlBg: Record<string, string>;
  card: string;
  cardText: string;
  cardBorder: string;
  warning: string;
}

export function readTheme(el: HTMLElement): LayerTheme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const hl: Record<string, string> = {};
  const hlBg: Record<string, string> = {};
  for (const c of ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']) {
    hl[c] = v(`--hl-${c}-text`, '#6b6a65');
    hlBg[c] = v(`--hl-${c}-bg`, '#efeeeb');
  }
  return {
    line: v('--text-tertiary', '#706e68'),
    selected: v('--accent', '#b4372e'),
    label: v('--text-secondary', '#6b6a65'),
    labelBg: v('--bg-page', '#ffffff'),
    grid: v('--border-strong', 'rgba(43,42,39,0.16)'),
    guide: v('--accent', '#b4372e'),
    hl,
    hlBg,
    card: v('--bg-elevated', '#ffffff'),
    cardText: v('--text-primary', '#2b2a27'),
    cardBorder: v('--border-strong', 'rgba(43,42,39,0.16)'),
    warning: v('--warning', '#a8620a'),
  };
}

/** Sizes the canvas to its box at the device pixel ratio. Returns the 2D context. */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(width * dpr));
  const h = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  return canvas.getContext('2d');
}

function tracePath(ctx: CanvasRenderingContext2D, g: ConnectorGeometry): void {
  ctx.beginPath();
  if (g.path.kind === 'cubic') {
    const { p0, c1, c2, p3 } = g.path;
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
  } else {
    const [first, ...rest] = g.path.points;
    if (!first) return;
    ctx.moveTo(first.x, first.y);
    for (const p of rest) ctx.lineTo(p.x, p.y);
  }
}

function drawEnd(
  ctx: CanvasRenderingContext2D,
  kind: string,
  tip: Point,
  dir: Point,
  size: number,
): void {
  if (kind === 'arrow') {
    const [a, b, c] = arrowHead(tip, dir, size);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'dot') {
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, size * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
}

export interface DrawConnectorsInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  viewport: Viewport;
  theme: LayerTheme;
  connectors: readonly CanvasConnector[];
  geometry: (c: CanvasConnector) => ConnectorGeometry | null;
  selectedId: string | null;
  grid: boolean;
  visible: Rect;
}

/**
 * Draws the grid and the visible connectors in one pass. The caller passes only the connectors
 * the connector index found in view, so offscreen connectors cost nothing. Line widths are
 * divided by the zoom so lines stay the same on screen at every zoom.
 */
export function drawConnectors({
  ctx,
  width,
  height,
  viewport,
  theme,
  connectors,
  geometry,
  selectedId,
  grid,
  visible,
}: DrawConnectorsInput): number {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width * dpr, height * dpr);
  ctx.setTransform(
    dpr * viewport.zoom,
    0,
    0,
    dpr * viewport.zoom,
    dpr * viewport.x,
    dpr * viewport.y,
  );
  const px = 1 / viewport.zoom;

  if (grid && viewport.zoom >= 0.4) {
    ctx.fillStyle = theme.grid;
    const startX = Math.floor(visible.x / GRID_SIZE) * GRID_SIZE;
    const startY = Math.floor(visible.y / GRID_SIZE) * GRID_SIZE;
    const r = 1.2 * px;
    for (let x = startX; x < visible.x + visible.width; x += GRID_SIZE) {
      for (let y = startY; y < visible.y + visible.height; y += GRID_SIZE) {
        ctx.fillRect(x - r / 2, y - r / 2, r, r);
      }
    }
  }

  let drawn = 0;
  const showLabels = viewport.zoom >= 0.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const c of connectors) {
    const g = geometry(c);
    if (!g) continue;
    drawn += 1;
    const selected = c.id === selectedId;
    const colour = selected
      ? theme.selected
      : c.color
        ? (theme.hl[c.color] ?? theme.line)
        : theme.line;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = (selected ? 3 : 1.5) * px;
    ctx.setLineDash(c.lineStyle === 'dashed' ? [6 * px, 5 * px] : []);
    tracePath(ctx, g);
    ctx.stroke();
    ctx.setLineDash([]);
    const head = 10 * px;
    drawEnd(ctx, c.arrowEnd, g.end, g.endDir, head);
    drawEnd(ctx, c.arrowStart, g.start, { x: -g.startDir.x, y: -g.startDir.y }, head);
    if (showLabels && c.label) {
      ctx.font = `${12 * px}px system-ui, sans-serif`;
      const w = ctx.measureText(c.label).width + 8 * px;
      const h = 16 * px;
      ctx.fillStyle = theme.labelBg;
      ctx.fillRect(g.mid.x - w / 2, g.mid.y - h / 2, w, h);
      ctx.fillStyle = selected ? theme.selected : theme.label;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.label, g.mid.x, g.mid.y);
    }
  }
  return drawn;
}

/** Draws snap and align guides in screen space, above the cards. */
export function drawGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  viewport: Viewport,
  theme: LayerTheme,
  guides: readonly SnapGuide[],
): void {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width * dpr, height * dpr);
  if (guides.length === 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = theme.guide;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  for (const g of guides) {
    ctx.beginPath();
    if (g.axis === 'x') {
      const x = Math.round(g.position * viewport.zoom + viewport.x) + 0.5;
      ctx.moveTo(x, g.from * viewport.zoom + viewport.y - 8);
      ctx.lineTo(x, g.to * viewport.zoom + viewport.y + 8);
    } else {
      const y = Math.round(g.position * viewport.zoom + viewport.y) + 0.5;
      ctx.moveTo(g.from * viewport.zoom + viewport.x - 8, y);
      ctx.lineTo(g.to * viewport.zoom + viewport.x + 8, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

export interface LowDetailItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** A highlight colour name, or null for the plain card colour. */
  color: string | null;
  title: string;
  /** "Source missing" or "In Trash", drawn as words so colour is never the only signal. */
  note: string | null;
  outlineOnly: boolean;
}

/**
 * Cards far from the eye: a coloured block and a title, drawn on the same canvas as the
 * connectors and after them, so zooming far out mounts no DOM at all (founder decision P-9).
 * Expects the world transform `drawConnectors` leaves on the context.
 */
export function drawLowDetailItems(
  ctx: CanvasRenderingContext2D,
  zoom: number,
  theme: LayerTheme,
  items: readonly LowDetailItem[],
): void {
  const px = 1 / zoom;
  const titleSize = 28;
  const showTitles = titleSize * zoom >= 6;
  ctx.lineWidth = px;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const it of items) {
    if (!it.outlineOnly) {
      ctx.fillStyle = it.color ? (theme.hlBg[it.color] ?? theme.card) : theme.card;
      ctx.fillRect(it.x, it.y, it.width, it.height);
    }
    ctx.strokeStyle = theme.cardBorder;
    ctx.strokeRect(it.x, it.y, it.width, it.height);
    if (showTitles) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(it.x, it.y, it.width, it.height);
      ctx.clip();
      ctx.fillStyle = theme.cardText;
      ctx.font = `600 ${titleSize}px system-ui, sans-serif`;
      ctx.fillText(it.title, it.x + 12, it.y + 10);
      if (it.note) {
        ctx.fillStyle = theme.warning;
        ctx.font = `${titleSize - 4}px system-ui, sans-serif`;
        ctx.fillText(it.note, it.x + 12, it.y + 14 + titleSize);
      }
      ctx.restore();
    }
  }
}

/** What is drawn above the cards while a selection or a gesture is on screen. */
export interface GestureOverlay {
  /** Outline of every selected item (world space). */
  outlines: Rect[];
  /** The rubber band of a marquee drag. */
  marquee?: Rect;
  /** The freehand path of a lasso drag. */
  lasso?: Point[];
  /** A connector being drawn or rerouted. */
  line?: { from: Point; to: Point };
  /** The item a connector would land on. */
  target?: Rect;
}

/** Draws selection outlines, the marquee, the lasso and a connector in progress. */
export function drawGestureOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  v: Viewport,
  theme: LayerTheme,
  overlay: GestureOverlay,
): void {
  const dpr = window.devicePixelRatio || 1;
  const toScreen = (p: Point) => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y });
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = theme.selected;
  ctx.lineWidth = 2;
  for (const r of overlay.outlines) {
    const x = r.x * v.zoom + v.x;
    const y = r.y * v.zoom + v.y;
    const w = r.width * v.zoom;
    const h = r.height * v.zoom;
    if (x > width || y > height || x + w < 0 || y + h < 0) continue;
    ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  }
  if (overlay.target) {
    const r = overlay.target;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(
      r.x * v.zoom + v.x - 3,
      r.y * v.zoom + v.y - 3,
      r.width * v.zoom + 6,
      r.height * v.zoom + 6,
    );
    ctx.setLineDash([]);
  }
  if (overlay.marquee) {
    const a = toScreen({ x: overlay.marquee.x, y: overlay.marquee.y });
    const w = overlay.marquee.width * v.zoom;
    const h = overlay.marquee.height * v.zoom;
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = theme.selected;
    ctx.fillRect(a.x, a.y, w, h);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeRect(a.x, a.y, w, h);
  }
  if (overlay.lasso && overlay.lasso.length > 1) {
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    overlay.lasso.forEach((p, i) => {
      const s = toScreen(p);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = theme.selected;
    ctx.fill();
  }
  if (overlay.line) {
    const a = toScreen(overlay.line.from);
    const b = toScreen(overlay.line.to);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = theme.selected;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

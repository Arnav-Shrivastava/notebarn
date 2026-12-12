// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type Point,
  type Rect,
  type SpatialIndex,
  unionRects,
  type Viewport,
  visibleWorldRect,
} from '@notebarn/core';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { fitCanvas } from './connectorLayer';

export interface MinimapHandle {
  /** Redraws the view box; called by the canvas once per frame when the view changed. */
  draw(viewport: Viewport, width: number, height: number): void;
}

interface MinimapProps {
  index: SpatialIndex;
  /** Bumped when items move, appear or go, so the item picture is redrawn. */
  itemsVersion: number;
  size: 'small' | 'large';
  /** Centre the view on this world point. */
  onCentre: (world: Point) => void;
  /** Move the view by a fraction of the visible area (keyboard). */
  onNudge: (dxFraction: number, dyFraction: number) => void;
}

const SIZES = { small: { w: 200, h: 140 }, large: { w: 300, h: 210 } };
const PAD = 8;

interface Mapping {
  world: Rect;
  scale: number;
  ox: number;
  oy: number;
}

/**
 * The whole canvas in miniature, drawn from the spatial index (not the DOM), with the visible
 * area as a box. Click or drag to move the view; arrow keys move it when the minimap has focus.
 */
export const Minimap = React.forwardRef<MinimapHandle, MinimapProps>(function Minimap(
  { index, itemsVersion, size, onCentre, onNudge },
  ref,
) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const itemsLayer = React.useRef<HTMLCanvasElement | null>(null);
  const mapping = React.useRef<Mapping | null>(null);
  const colours = React.useRef<{ items: string; view: string } | null>(null);
  const last = React.useRef<{ v: Viewport; w: number; h: number } | null>(null);
  const dims = SIZES[size];

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    const state = last.current;
    if (!canvas || !state) return;
    const ctx = fitCanvas(canvas, dims.w, dims.h);
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const view = visibleWorldRect(state.v, state.w, state.h, 0);
    const world = unionRects([index.bounds() ?? view, view]) ?? view;
    const scale = Math.min((dims.w - PAD * 2) / world.width, (dims.h - PAD * 2) / world.height);
    const ox = PAD + (dims.w - PAD * 2 - world.width * scale) / 2;
    const oy = PAD + (dims.h - PAD * 2 - world.height * scale) / 2;
    const changed =
      !mapping.current ||
      mapping.current.scale !== scale ||
      mapping.current.ox !== ox ||
      mapping.current.oy !== oy ||
      mapping.current.world.x !== world.x ||
      mapping.current.world.y !== world.y;
    mapping.current = { world, scale, ox, oy };

    // Colours are read once (reading styles every frame forces a style recalculation).
    if (!colours.current) {
      const css = getComputedStyle(canvas);
      colours.current = {
        items: css.getPropertyValue('--text-tertiary').trim() || '#706e68',
        view: css.getPropertyValue('--accent').trim() || '#b4372e',
      };
    }
    const css = colours.current;
    if (changed || !itemsLayer.current) {
      const layer = itemsLayer.current ?? document.createElement('canvas');
      itemsLayer.current = layer;
      layer.width = canvas.width;
      layer.height = canvas.height;
      const lctx = layer.getContext('2d');
      if (lctx) {
        lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        lctx.clearRect(0, 0, dims.w, dims.h);
        lctx.fillStyle = css.items;
        lctx.globalAlpha = 0.55;
        for (const r of index.searchRects(world)) {
          lctx.fillRect(
            ox + (r.x - world.x) * scale,
            oy + (r.y - world.y) * scale,
            Math.max(1, r.width * scale),
            Math.max(1, r.height * scale),
          );
        }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(itemsLayer.current as HTMLCanvasElement, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = css.view;
    ctx.lineWidth = 2;
    ctx.strokeRect(
      ox + (view.x - world.x) * scale,
      oy + (view.y - world.y) * scale,
      view.width * scale,
      view.height * scale,
    );
  }, [index, dims.w, dims.h]);

  // New, moved or removed items need a fresh picture.
  // biome-ignore lint/correctness/useExhaustiveDependencies: itemsVersion is the trigger
  React.useEffect(() => {
    itemsLayer.current = null;
    colours.current = null;
    redraw();
  }, [itemsVersion, redraw]);

  React.useImperativeHandle(
    ref,
    () => ({
      draw(v, w, h) {
        last.current = { v, w, h };
        redraw();
      },
    }),
    [redraw],
  );

  const toWorld = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    const m = mapping.current;
    if (!canvas || !m) return null;
    const box = canvas.getBoundingClientRect();
    return {
      x: m.world.x + (clientX - box.left - m.ox) / m.scale,
      y: m.world.y + (clientY - box.top - m.oy) / m.scale,
    };
  };

  const dragging = React.useRef(false);

  return (
    <div
      role="application"
      aria-roledescription={t('canvas.minimap')}
      aria-label={t('canvas.minimap_help')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the minimap takes focus so arrow keys can move the view, as the mouse does
      tabIndex={0}
      data-chrome
      data-testid="canvas-minimap"
      className="absolute bottom-3 right-3 z-20 rounded-md border border-border bg-[var(--bg-elevated)] shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
      onKeyDown={(e) => {
        const step = e.shiftKey ? 1 : 0.25;
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        const move = moves[e.key];
        if (move) {
          e.preventDefault();
          e.stopPropagation();
          onNudge(move[0], move[1]);
        }
      }}
    >
      <canvas
        ref={canvasRef}
        width={dims.w}
        height={dims.h}
        style={{ width: dims.w, height: dims.h, display: 'block', cursor: 'pointer' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = toWorld(e.clientX, e.clientY);
          if (p) onCentre(p);
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const p = toWorld(e.clientX, e.clientY);
          if (p) onCentre(p);
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          e.currentTarget.releasePointerCapture(e.pointerId);
        }}
      />
    </div>
  );
});

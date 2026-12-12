// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DrawOp, EXPORT_FONT, type Scene } from '@notebarn/core';
import { t } from '../i18n';

/** Waits for the self-hosted Inter faces the scene uses, so the picture is not drawn in a fallback. */
export async function ensureExportFonts(): Promise<void> {
  if (!document.fonts) return;
  await Promise.all(
    ['400 13px Inter', '600 13px Inter', '700 13px Inter', 'italic 400 13px Inter'].map((f) =>
      document.fonts.load(f).catch(() => []),
    ),
  );
  await document.fonts.ready;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Decodes every image of a scene once. An image that cannot be decoded is drawn as an empty box. */
export async function decodeSceneImages(scene: Scene): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  for (const op of scene.ops) {
    if (op.op !== 'image' || out.has(op.src)) continue;
    const img = await loadImage(op.src);
    if (img) out.set(op.src, img);
  }
  return out;
}

function path(ctx: CanvasRenderingContext2D, points: { x: number; y: number }[], close: boolean) {
  ctx.beginPath();
  for (const [i, p] of points.entries()) {
    i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y);
  }
  if (close) ctx.closePath();
}

function drawOp(ctx: CanvasRenderingContext2D, op: DrawOp, images: Map<string, HTMLImageElement>) {
  switch (op.op) {
    case 'rect':
      ctx.beginPath();
      ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.sw;
        ctx.setLineDash(op.dash ?? []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      return;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(op.cx, op.cy, op.rx, op.ry, 0, 0, Math.PI * 2);
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.sw;
        ctx.stroke();
      }
      return;
    case 'polygon':
      path(ctx, op.points, true);
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.sw;
        ctx.stroke();
      }
      return;
    case 'line':
      path(ctx, op.points, false);
      ctx.strokeStyle = op.stroke;
      ctx.lineWidth = op.sw;
      ctx.lineJoin = 'round';
      ctx.setLineDash(op.dash ?? []);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    case 'text':
      ctx.font = `${op.italic ? t('drawScene.italic') : ''}${op.weight} ${op.size}px ${EXPORT_FONT}`;
      ctx.fillStyle = op.color;
      ctx.textAlign = op.anchor === 'middle' ? 'center' : 'left';
      ctx.fillText(op.text, op.x, op.y);
      return;
    case 'image': {
      const img = images.get(op.src);
      if (!img) return;
      // Like `object-fit: cover`: fill the box and crop the rest.
      const k = Math.max(op.w / img.naturalWidth, op.h / img.naturalHeight);
      const sw = op.w / k;
      const sh = op.h / k;
      ctx.drawImage(
        img,
        (img.naturalWidth - sw) / 2,
        (img.naturalHeight - sh) / 2,
        sw,
        sh,
        op.x,
        op.y,
        op.w,
        op.h,
      );
    }
  }
}

/** Draws the scene on a canvas of `scale` pixels per world unit. `background` null leaves it transparent. */
export function drawScene(
  canvas: HTMLCanvasElement,
  scene: Scene,
  scale: number,
  background: string | null,
  images: Map<string, HTMLImageElement>,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('drawScene.this_device_cannot_draw_the_picture'));
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-scene.bounds.x, -scene.bounds.y);
  for (const op of scene.ops) drawOp(ctx, op, images);
  ctx.restore();
}

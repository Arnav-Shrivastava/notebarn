// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DrawOp, EXPORT_FONT, type Scene } from './scene';

/**
 * The scene as an SVG document (prompt 4.7, R4). The same canvas always gives the same bytes: no
 * clock, no random ids, numbers written one way. Text is `<text>`, escaped, so card content can
 * never become markup; images are `data:` URIs of image types only; there are no scripts, no
 * links, no external references and no styles that load anything.
 */

const IMAGE_URI = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

/** Escapes text for an element body or a quoted attribute. */
export function escapeXml(value: string): string {
  return (
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      // Characters XML does not allow at all.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  );
}

const n = (value: number): string => {
  const r = Math.round(value * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};

const paint = (name: string, value: string | null): string =>
  value === null ? ` ${name}="none"` : ` ${name}="${escapeXml(value)}"`;

function draw(op: DrawOp): string {
  switch (op.op) {
    case 'rect':
      return `<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}"${
        op.r > 0 ? ` rx="${n(op.r)}"` : ''
      }${paint('fill', op.fill)}${op.stroke ? `${paint('stroke', op.stroke)} stroke-width="${n(op.sw)}"` : ''}${
        op.dash ? ` stroke-dasharray="${op.dash.map(n).join(' ')}"` : ''
      }/>`;
    case 'ellipse':
      return `<ellipse cx="${n(op.cx)}" cy="${n(op.cy)}" rx="${n(op.rx)}" ry="${n(op.ry)}"${paint('fill', op.fill)}${
        op.stroke ? `${paint('stroke', op.stroke)} stroke-width="${n(op.sw)}"` : ''
      }/>`;
    case 'polygon':
      return `<polygon points="${op.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}"${paint('fill', op.fill)}${
        op.stroke ? `${paint('stroke', op.stroke)} stroke-width="${n(op.sw)}"` : ''
      }/>`;
    case 'line':
      return `<polyline points="${op.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}" fill="none"${paint('stroke', op.stroke)} stroke-width="${n(op.sw)}"${
        op.dash ? ` stroke-dasharray="${op.dash.map(n).join(' ')}"` : ''
      } stroke-linejoin="round"/>`;
    case 'text':
      return `<text x="${n(op.x)}" y="${n(op.y)}" font-size="${n(op.size)}" font-weight="${op.weight}"${
        op.italic ? ' font-style="italic"' : ''
      }${op.anchor === 'middle' ? ' text-anchor="middle"' : ''}${paint('fill', op.color)}>${escapeXml(op.text)}</text>`;
    case 'image':
      // Only image data URIs are written; anything else (a remote address, a script) is dropped.
      return IMAGE_URI.test(op.src)
        ? `<image x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" preserveAspectRatio="xMidYMid slice" href="${op.src}"/>`
        : '';
  }
}

export interface SvgOptions {
  /** The page colour, or `null` for a transparent background. */
  background: string | null;
  /** The document title. */
  title: string;
}

export function sceneToSvg(scene: Scene, options: SvgOptions): string {
  const { x, y, width, height } = scene.bounds;
  const body = scene.ops.map(draw).filter((s) => s !== '');
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="${n(x)} ${n(y)} ${n(width)} ${n(height)}" font-family="${escapeXml(EXPORT_FONT)}">`,
    `<title>${escapeXml(options.title)}</title>`,
  ];
  if (options.background) {
    parts.push(
      `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="${escapeXml(options.background)}"/>`,
    );
  }
  parts.push(...body, '</svg>');
  return `${parts.join('\n')}\n`;
}

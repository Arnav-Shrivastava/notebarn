// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// One guide picture as HTML: AVIF, then WebP, then PNG; both themes, with the one that matches the
// visitor's theme shown; set width and height so the page does not jump; lazy below the fold; and
// a link to the large picture that a script turns into an enlarged view.

import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_OUT_DIR } from '../config.mjs';
import { esc } from './html.mjs';

export function loadPictures() {
  const file = path.join(IMAGE_OUT_DIR, 'manifest.json');
  if (!fs.existsSync(file)) {
    throw new Error('apps/landing/assets/guide/manifest.json is missing. Run: pnpm build:site-images');
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const url = (file, version) => `/assets/guide/${file}?v=${version}`;

function picture(image, theme, { eager, widths }) {
  const t = image.themes[theme];
  const sizes = '(min-width: 1100px) 860px, 100vw';
  const set = (kind) =>
    widths.map((w) => `${url(t.files[kind][w].file, t.version)} ${w}w`).join(', ');
  const alt = esc(image.alt);
  return (
    `<picture class="shot shot-${theme}">` +
    `<source type="image/avif" srcset="${set('avif')}" sizes="${sizes}">` +
    `<source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">` +
    `<img src="${url(t.files.png.file, t.version)}" width="${image.width}" height="${image.height}" ` +
    `alt="${alt}" ` +
    `loading="${eager ? 'eager' : 'lazy'}" decoding="async">` +
    `</picture>`
  );
}

/**
 * `<figure>` for a picture. Both themes are in the page; CSS hides the one that does not match.
 * The dark one is always lazy: a browser does not fetch a lazy picture that is not displayed.
 */
export function figure(pictures, name, { eager = false, caption = true } = {}) {
  const image = pictures.images[name];
  if (!image) throw new Error(`no picture named ${name}`);
  const widths = pictures.widths;
  const large = image.themes.light.files.png;
  const numbered =
    image.annotations.length > 0
      ? `<ol class="shot-marks">${image.annotations
          .map((a) => `<li>${esc(a.label)}</li>`)
          .join('')}</ol>`
      : '';
  return (
    `<figure class="shot-figure" data-shot="${esc(name)}">` +
    `<a class="shot-zoom" href="${url(large.file, image.themes.light.version)}" ` +
    `data-zoom="${esc(name)}" title="Click to enlarge">` +
    picture(image, 'light', { eager, widths }) +
    picture(image, 'dark', { eager: false, widths }) +
    `</a>` +
    (caption ? `<figcaption>${esc(image.caption)}${numbered}</figcaption>` : '') +
    `</figure>`
  );
}

#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Turns the guide pictures made by `pnpm guide:screenshots` (large PNG files in docs/guide/images,
// not committed) into the small files the website serves, in apps/landing/assets/guide:
//
//   <name>[-dark].640.avif  .1200.avif     AVIF, for phones and for wide screens
//   <name>[-dark].640.webp  .1200.webp     WebP, for browsers without AVIF
//   <name>[-dark].png                      a small PNG for everything else, and for the README
//
// It also writes manifest.json there: each picture's alt text and caption (from images.json),
// its size, and the size in bytes of every file, which the page build and the weight check read.
// The output is committed, because the site is published as it is.
//
//   pnpm build:site-images

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { IMAGE_OUT_DIR, IMAGE_SOURCE_DIR, IMAGE_WIDTHS, ROOT } from './config.mjs';

const THEMES = ['light', 'dark'];
const fileName = (name, theme) => (theme === 'dark' ? `${name}-dark` : name);

/** Only the pixels: no metadata is copied from the source file. */
async function encode(source, width, kind) {
  const resized = sharp(source).resize({ width, withoutEnlargement: true });
  if (kind === 'avif') return resized.avif({ quality: 46, effort: 6 }).toBuffer();
  if (kind === 'webp') return resized.webp({ quality: 72, effort: 6 }).toBuffer();
  return resized.png({ palette: true, quality: 70, effort: 10, compressionLevel: 9 }).toBuffer();
}

export async function optimizeImages({ sourceDir = IMAGE_SOURCE_DIR, outDir = IMAGE_OUT_DIR } = {}) {
  const config = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'packages', 'guide-content', 'src', 'images.json'), 'utf8'),
  );
  const made = JSON.parse(fs.readFileSync(path.join(sourceDir, 'images.json'), 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const keep = new Set(['manifest.json']);
  const images = {};
  const large = Math.max(...IMAGE_WIDTHS);

  for (const definition of config.images) {
    const entry = {
      alt: definition.alt,
      caption: definition.caption,
      article: definition.article,
      section: definition.section ?? null,
      also: definition.also ?? [],
      annotations: (definition.annotations ?? []).map((a, i) => ({ number: i + 1, label: a.label })),
      themes: {},
    };
    for (const theme of THEMES) {
      const base = fileName(definition.name, theme);
      const source = path.join(sourceDir, `${base}.png`);
      if (!fs.existsSync(source)) {
        throw new Error(`${base}.png is missing in ${sourceDir}. Run: pnpm guide:screenshots`);
      }
      const record = made.images.find((i) => i.image === `${base}.png`);
      if (!record) throw new Error(`${base}.png is not in the picture list (images.json)`);
      const files = {};
      for (const kind of ['avif', 'webp']) {
        files[kind] = {};
        for (const width of IMAGE_WIDTHS) {
          const file = `${base}.${width}.${kind}`;
          const buffer = await encode(source, width, kind);
          fs.writeFileSync(path.join(outDir, file), buffer);
          keep.add(file);
          files[kind][width] = { file, bytes: buffer.length };
        }
      }
      const png = await encode(source, large, 'png');
      fs.writeFileSync(path.join(outDir, `${base}.png`), png);
      keep.add(`${base}.png`);
      files.png = { file: `${base}.png`, bytes: png.length };
      const hash = crypto.createHash('sha1');
      for (const f of [files.png.file]) hash.update(fs.readFileSync(path.join(outDir, f)));
      entry.themes[theme] = {
        appVersion: record.appVersion,
        target: record.target ?? made.target,
        version: hash.digest('hex').slice(0, 8),
        files,
      };
    }
    const height = Math.round((large * config.viewport.height) / config.viewport.width);
    entry.width = large;
    entry.height = height;
    images[definition.name] = entry;
  }

  for (const file of fs.readdirSync(outDir)) {
    if (!keep.has(file)) fs.rmSync(path.join(outDir, file));
  }
  const total = Object.values(images).reduce(
    (sum, image) =>
      sum +
      Object.values(image.themes).reduce(
        (inner, theme) =>
          inner +
          Object.values(theme.files).reduce(
            (n, group) =>
              n + (group.bytes ?? Object.values(group).reduce((m, f) => m + f.bytes, 0)),
            0,
          ),
        0,
      ),
    0,
  );
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    `${JSON.stringify({ widths: IMAGE_WIDTHS, images }, null, 2)}\n`,
  );
  return { count: Object.keys(images).length, totalBytes: total };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  optimizeImages()
    .then(({ count, totalBytes }) => {
      console.log(`${count} pictures in two themes: ${(totalBytes / 1024 / 1024).toFixed(1)} MB written.`);
    })
    .catch((error) => {
      console.error(`build:site-images stopped: ${error.message}`);
      process.exit(1);
    });
}

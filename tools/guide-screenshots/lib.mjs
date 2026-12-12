// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The parts of the guide screenshot tool that do not need a browser: what counts as personal,
// what a PNG file may carry besides its pixels, what the manifest holds, and which images are
// out of date. They are plain functions so tests can run them without launching anything.

import os from 'node:os';

/** Chunks a PNG may carry. Text and time chunks can hold a name, so they are not allowed. */
const ALLOWED_PNG_CHUNKS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs']);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Who is running the tool, as the things that must never appear in a picture. */
export function currentIdentity() {
  const info = os.userInfo();
  return { username: info.username, home: os.homedir() };
}

/** A pattern that finds a word on its own, in any case. */
function wordPattern(word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
}

/**
 * The personal things in a piece of text: the person's user name, their home folder, an email
 * address, a Windows or Unix path under a home folder, or something shaped like an API key.
 * Returns what kind of thing was found, never the thing itself.
 */
export function findPersonalText(text, identity = currentIdentity()) {
  const found = [];
  const lower = text.toLowerCase();
  const homeVariants = [identity.home, identity.home.replaceAll('\\', '/')].filter(Boolean);
  if (homeVariants.some((home) => lower.includes(home.toLowerCase()))) found.push('home folder');
  // A user name too short to tell apart from ordinary words is only caught inside a path.
  if (identity.username && identity.username.length >= 3 && wordPattern(identity.username).test(text)) {
    found.push('user name');
  }
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) found.push('email address');
  if (/[A-Za-z]:[\\/]Users[\\/][^\\/\s]+/i.test(text) || /\/(Users|home)\/[^/\s]+\//.test(text)) {
    found.push('path under a home folder');
  }
  if (/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{12,})\b/.test(text)) {
    found.push('something shaped like a key');
  }
  return found;
}

/**
 * Lists the chunks of a PNG that are not on the allowed list, and any chunk (allowed or not)
 * whose bytes contain the user name. An empty result means the file carries only pixels.
 */
export function scanPng(buffer, identity = currentIdentity()) {
  const problems = [];
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return ['not a PNG file'];
  }
  const name = identity.username ?? '';
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (!ALLOWED_PNG_CHUNKS.has(type)) problems.push(`chunk ${type} is not allowed`);
    // Pixel data is compressed noise: only the descriptive chunks are searched by name.
    if (type !== 'IDAT' && name.length >= 3 && body.toString('latin1').toLowerCase().includes(name.toLowerCase())) {
      problems.push(`chunk ${type} contains the user name`);
    }
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return problems;
}

/** Width and height from the PNG header. */
export function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** The name of a file for an image: `library-import.png`, or `library-import-dark.png`. */
export function imageFileName(name, theme) {
  return theme === 'dark' ? `${name}-dark.png` : `${name}.png`;
}

/** What the manifest says about one image. */
export function manifestEntry({ definition, theme, appVersion, size, scale, target }) {
  return {
    image: imageFileName(definition.name, theme),
    feature: definition.name,
    article: definition.article,
    section: definition.section ?? null,
    also: definition.also ?? [],
    appVersion,
    target,
    theme,
    alt: definition.alt,
    caption: definition.caption,
    width: size.width,
    height: size.height,
    scale,
    annotations: (definition.annotations ?? []).map((a, index) => ({
      number: index + 1,
      label: a.label,
    })),
  };
}

/** Numbers like 0.7.0 compared the way versions are. */
export function compareVersions(a, b) {
  const left = String(a).split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const right = String(b).split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The images that need to be made again: the ones in the manifest from an older app version,
 * the ones the config lists but the manifest does not, and the ones that are missing on disk.
 */
export function staleImages({ manifest, definitions, themes, appVersion, exists }) {
  const stale = [];
  const byFile = new Map(manifest.map((entry) => [entry.image, entry]));
  for (const definition of definitions) {
    for (const theme of themes) {
      const file = imageFileName(definition.name, theme);
      const entry = byFile.get(file);
      if (!entry) {
        stale.push({ image: file, reason: 'not in the manifest' });
      } else if (!exists(file)) {
        stale.push({ image: file, reason: 'the file is missing' });
      } else if (compareVersions(entry.appVersion, appVersion) < 0) {
        stale.push({
          image: file,
          reason: `made for ${entry.appVersion}, the app is ${appVersion}`,
        });
      }
    }
  }
  return stale;
}

/** The checks on the config itself, so a typo cannot ship as a missing picture. */
export function checkDefinitions(config) {
  const problems = [];
  const required = [
    'library-import',
    'reader-highlight',
    'canvas-connect',
    'citations-insert',
    'verify-results',
    'backup-restore',
    'ai-settings',
    'shortcuts-sheet',
    'onboarding-tour',
  ];
  const names = config.images.map((image) => image.name);
  for (const name of required) if (!names.includes(name)) problems.push(`${name} is not listed`);
  if (new Set(names).size !== names.length) problems.push('an image name is listed twice');
  for (const image of config.images) {
    if (!/^[a-z]+(-[a-z]+)+$/.test(image.name)) problems.push(`${image.name}: name by feature`);
    if (!image.alt || image.alt.length < 20) problems.push(`${image.name}: alt text is too short`);
    if (!image.caption) problems.push(`${image.name}: caption is missing`);
    if (image.target && !['app', 'web'].includes(image.target)) {
      problems.push(`${image.name}: target must be "app" or "web"`);
    }
  }
  return problems;
}

/** The pictures of each source: the real app unless images.json says "web". */
export function namesFor(target, images, only) {
  return images
    .filter((image) => (image.target ?? 'app') === target)
    .map((image) => image.name)
    .filter((name) => !only || only.includes(name));
}

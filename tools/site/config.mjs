// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The facts the website needs in one place. Change a value here, not in a page.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The folder Cloudflare Pages publishes. Generated pages and the hand-kept files live together. */
export const SITE_DIR = path.join(ROOT, 'apps', 'landing');

export const SITE_URL = 'https://notebarn.in';
/** Where the code lives. The same address is used in README.md and INSTALL.md. */
export const REPO_URL = 'https://github.com/Arnav-Shrivastava/notebarn';
export const RELEASES_LATEST_URL = `${REPO_URL}/releases/latest`;
/** The security address is handled by Cloudflare Email Routing (inbound only). */
export const SECURITY_EMAIL = 'security@notebarn.in';
export const CONTACT_EMAIL = 'hello@notebarn.in';

export const APP_VERSION = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'apps', 'desktop', 'package.json'), 'utf8'),
).version;

/**
 * Pictures. Source pictures are made by `pnpm guide:screenshots` into docs/guide/images (not
 * committed); `pnpm build:site-images` turns them into the small files the site serves.
 */
export const IMAGE_SOURCE_DIR = path.join(ROOT, 'docs', 'guide', 'images');
export const IMAGE_OUT_DIR = path.join(SITE_DIR, 'assets', 'guide');
/** Two widths for AVIF and WebP; the PNG fallback is the larger width only. */
export const IMAGE_WIDTHS = [640, 1200];

/**
 * The most picture data a guide page may load on a phone-sized screen, and on a desktop screen,
 * counting only the pictures shown for one theme. Checked by `pnpm check:site-weight`.
 */
export const IMAGE_BUDGET_PHONE_KB = 400;
export const IMAGE_BUDGET_DESKTOP_KB = 1000;

/**
 * An optional "Support the project" address, shown on the website and in the README only, never
 * in the app. `null` shows nothing. The founder decides whether to set one.
 */
export const SUPPORT_URL = null;

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Pieces that several pages share: the "last updated" line.

import { APP_VERSION } from '../config.mjs';
import { esc } from './html.mjs';

/** The line at the foot of every documentation page. */
export function versionLine() {
  return `<p class="edit-meta"><span>Last updated for Notebarn ${esc(APP_VERSION)}</span></p>`;
}


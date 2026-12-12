// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Pieces that several pages share: the "last updated" and "edit on GitHub" line.

import { APP_VERSION, REPO_URL } from '../config.mjs';
import { esc } from './html.mjs';

/** The line at the foot of every documentation page. `source` is a path in the repository. */
export function editLine(source) {
  return (
    `<p class="edit-meta"><span>Last updated for Notebarn ${esc(APP_VERSION)}</span>` +
    `<a href="${REPO_URL}/edit/main/${esc(source)}" rel="noopener">Edit this page on GitHub</a>` +
    `<a href="${REPO_URL}/issues/new" rel="noopener">Report a problem with this page</a></p>`
  );
}


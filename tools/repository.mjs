// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Where the code lives. Scripts import this; files that cannot import it (the updater settings,
// Rust and TypeScript sources, the release workflow, CODEOWNERS, documents) are held to it by
// `pnpm check:addresses`. To move the project, change these two lines, then run that check and
// fix what it lists.
export const REPO_OWNER = 'Arnav-Shrivastava';
export const REPO_NAME = 'notebarn';

export const REPO_SLUG = `${REPO_OWNER}/${REPO_NAME}`;
export const REPO_URL = `https://github.com/${REPO_SLUG}`;
/** Where installed apps look for the update manifest. */
export const UPDATE_ENDPOINT = `${REPO_URL}/releases/latest/download/latest.json`;

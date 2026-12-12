// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from './i18n';

const KEY = 'notebarn_active_workspace';

/**
 * Remembers which workspace is open so the Quick Capture window, a separate window, files
 * captures into the same one. Both windows share the app's local storage.
 */
export function rememberActiveWorkspace(workspaceId: string): void {
  try {
    localStorage.setItem(KEY, workspaceId);
  } catch {
    // Storage can be unavailable; capture then falls back to the first workspace.
  }
}

export function rememberedWorkspaceId(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * The workspace that is open now. The readers and editors write rows under this id, so there is
 * no fallback: a made-up id would put a row under a workspace that does not exist, and the
 * database refuses it.
 */
export function requireActiveWorkspaceId(): string {
  const id = rememberedWorkspaceId();
  if (!id) {
    throw new Error(t('activeWorkspace.no_workspace_is_open_yet_open'));
  }
  return id;
}

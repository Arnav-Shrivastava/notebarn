// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from './i18n';
import { ipc } from './ipc';

/**
 * Why writing help is off for a page, or null when it is available. It reads the switches and the
 * page's "No AI" flag (its own or inherited) on this computer: it never makes an AI
 * request, and nothing leaves the computer.
 */
export async function writingOffReason(
  workspaceId: string,
  pageId: string,
): Promise<string | null> {
  try {
    const settings = await ipc.getAiSettings(workspaceId);
    if (!settings.appEnabled) return t('writing.off_app');
    if (!settings.workspace.aiEnabled) return t('writing.off_workspace');
    const state = await ipc.getAiExclusionState('page', pageId);
    if (state.coveredBy)
      return t('writing.off_page', { reason: state.reason ?? t('writingAvailability.no_ai') });
    return null;
  } catch {
    return t('writing.off_unknown');
  }
}

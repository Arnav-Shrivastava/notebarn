// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CanvasHistory } from '@notebarn/core';
import { t } from '../../lib/i18n';

/**
 * One undo history per canvas for this session (founder decision P-4): switching tabs keeps it,
 * quitting the app drops it, and one canvas never reaches into another. The open canvas supplies
 * the function that writes an undo or redo each time it mounts.
 */
const histories = new Map<string, CanvasHistory>();

export function historyFor(canvasId: string): CanvasHistory {
  let history = histories.get(canvasId);
  if (!history) {
    history = new CanvasHistory(async () => {
      throw new Error(t('canvasHistory.this_canvas_is_not_open'));
    });
    histories.set(canvasId, history);
  }
  return history;
}

/**
 * The edits of every canvas that is open on screen, so something outside the canvas (the
 * "Add to canvas" list, "Add all highlights") can add to an open canvas with undo and without a
 * reload, and fall back to a plain write for one that is not open.
 */
const openEdits = new Map<string, unknown>();

export function registerOpenEdits<T>(canvasId: string, edits: T): () => void {
  openEdits.set(canvasId, edits);
  return () => {
    if (openEdits.get(canvasId) === edits) openEdits.delete(canvasId);
  };
}

export function getOpenEdits<T>(canvasId: string): T | null {
  return (openEdits.get(canvasId) as T | undefined) ?? null;
}

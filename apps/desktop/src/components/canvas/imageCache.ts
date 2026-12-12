// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ipc } from '../../lib/ipc';

const cache = new Map<string, Promise<string | null>>();

/**
 * The data: URL of a stored image, fetched once per blob and shared by every card that shows
 * it. Resolves to null when the image is gone, not an image, or over the size limit.
 */
export function loadCanvasImage(blobId: string): Promise<string | null> {
  let pending = cache.get(blobId);
  if (!pending) {
    pending = ipc.getCanvasImage(blobId).catch(() => null);
    cache.set(blobId, pending);
  }
  return pending;
}

export function forgetCanvasImage(blobId: string): void {
  cache.delete(blobId);
}

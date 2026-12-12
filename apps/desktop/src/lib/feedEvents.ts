// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Tells the sidebar the Feed changed, so the count in its label is read again. */
const EVENT = 'notebarn:feed-changed';

export function notifyFeedChanged(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function onFeedChanged(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

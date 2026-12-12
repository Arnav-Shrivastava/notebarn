// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { listen } from '@tauri-apps/api/event';
import { isTauriEnvironment } from './ipc';

/**
 * Calls `onChange` whenever the Inbox changes, including from the Quick Capture window (a
 * separate window in the desktop app, so the change arrives as a Tauri event). Returns a
 * function that stops listening.
 */
export function onInboxChanged(onChange: () => void): () => void {
  const handler = () => onChange();
  window.addEventListener('notebarn:inbox-changed', handler);
  let stop: (() => void) | null = null;
  let cancelled = false;
  if (isTauriEnvironment()) {
    listen('inbox-changed', handler)
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
  }
  return () => {
    cancelled = true;
    window.removeEventListener('notebarn:inbox-changed', handler);
    stop?.();
  };
}

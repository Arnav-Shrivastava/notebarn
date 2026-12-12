// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Links come from notes, imports and captured pages, so none of them is trusted. A click on one
 * never moves the app window: a web or mail address opens in the person's own browser or mail app,
 * a `notebarn://` link is handled inside the app, and everything else (scripts, local files, other
 * programs' schemes) does nothing. The Rust side checks the address again before opening it.
 */
import { ipc } from './ipc';

const OPENABLE = new Set(['http:', 'https:', 'mailto:']);

/** Opens a web or mail address outside the app. Anything else is ignored. */
export function openExternalLink(address: string): void {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return;
  }
  if (!OPENABLE.has(url.protocol)) return;
  ipc.openExternalLink(url.href).catch((error) => console.error('Could not open the link:', error));
}

function onClick(event: MouseEvent): void {
  // Left and middle clicks follow a link; a right click only opens the menu.
  if (event.button > 1) return;
  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  // A download is the app saving its own export, not a visit.
  if (!anchor || anchor.hasAttribute('download')) return;
  const href = anchor.getAttribute('href') ?? '';
  if (href === '' || href.startsWith('#')) return;
  event.preventDefault();
  if (href.startsWith('notebarn://')) {
    window.dispatchEvent(new CustomEvent<string>('notebarn:open-url', { detail: href }));
    return;
  }
  // An address without a scheme of its own would point back into the app; it is not a web page.
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) openExternalLink(href);
}

/** Watches every link click in the window. Returns the function that stops watching. */
export function installLinkGuard(): () => void {
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('auxclick', onClick, true);
  };
}

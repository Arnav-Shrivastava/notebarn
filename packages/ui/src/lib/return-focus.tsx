// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';

/**
 * Radix returns focus only to a `DialogTrigger`, and most dialogs here are opened by code, which
 * would leave the keyboard nowhere once they close. This remembers what had focus when one opened
 * and hands it back, unless something else has taken it in the meantime.
 *
 * `remember` goes inside the content: it runs as the dialog opens, before anything takes focus.
 */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  const openedFrom = React.useRef<Element | null>(null);
  const restore = (event: Event) => {
    onCloseAutoFocus?.(event);
    const target = openedFrom.current;
    const nothingHasFocus = !document.activeElement || document.activeElement === document.body;
    if (event.defaultPrevented || !nothingHasFocus) return;
    if (!(target instanceof HTMLElement) || !target.isConnected || target === document.body) return;
    event.preventDefault();
    target.focus();
  };
  return { remember: <RememberFocus into={openedFrom} />, restore };
}

function RememberFocus({ into }: { into: React.MutableRefObject<Element | null> }) {
  React.useState(() => {
    into.current = document.activeElement;
  });
  return null;
}

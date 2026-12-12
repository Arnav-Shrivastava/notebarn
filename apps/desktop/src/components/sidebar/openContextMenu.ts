// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type * as React from 'react';

/** Opens the right-click menu around a "more actions" button, below it. */
export function openContextMenu(event: React.MouseEvent<HTMLElement>): void {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const box = button.getBoundingClientRect();
  button.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, clientX: box.left, clientY: box.bottom }),
  );
}

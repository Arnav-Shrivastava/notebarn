// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type * as React from 'react';

/**
 * The props that let the keyboard use a clickable element which cannot be a `<button>`, because
 * it holds block content. It must not contain other controls: for a row that does, put a button
 * on its label instead (its click reaches the row) and mark the row `data-pointer-shortcut`.
 */
export function pressable(press: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: press,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.target !== event.currentTarget) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      press();
    },
  };
}

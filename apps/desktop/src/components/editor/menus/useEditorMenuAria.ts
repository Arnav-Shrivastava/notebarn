// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import * as React from 'react';

/**
 * The caret stays in the text while a menu is open over the editor, so the editor says which
 * entry is selected: a screen reader announces it as the arrow keys move.
 */
export function useEditorMenuAria(editor: Editor, menuId: string, activeId: string | undefined) {
  React.useEffect(() => {
    if (!activeId || editor.isDestroyed) return;
    const dom = editor.view.dom;
    dom.setAttribute('aria-controls', menuId);
    dom.setAttribute('aria-activedescendant', activeId);
    document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    };
  }, [editor, menuId, activeId]);
}

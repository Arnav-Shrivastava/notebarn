// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';

export const KeyboardShortcuts = Extension.create({
  name: 'keyboardShortcuts',

  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': () => {
        const { state, view } = this.editor;
        const { selection } = state;
        const resolved = state.doc.resolve(selection.from);

        if (resolved.depth === 0) return false;
        const index = resolved.index(0);
        if (index === 0) return true; // Already top block

        const currentStart = resolved.before(1);
        const currentEnd = resolved.after(1);
        const currentNode = state.doc.child(index);

        const prevStart = state.doc.resolve(currentStart - 1).before(1);
        const tr = state.tr;
        tr.delete(currentStart, currentEnd);
        tr.insert(prevStart, currentNode);
        view.dispatch(tr);
        return true;
      },

      'Alt-ArrowDown': () => {
        const { state, view } = this.editor;
        const { selection } = state;
        const resolved = state.doc.resolve(selection.from);

        if (resolved.depth === 0) return false;
        const index = resolved.index(0);
        if (index >= state.doc.childCount - 1) return true; // Already bottom block

        const currentStart = resolved.before(1);
        const currentEnd = resolved.after(1);
        const currentNode = state.doc.child(index);

        const nextEnd = state.doc.resolve(currentEnd + 1).after(1);
        const tr = state.tr;
        tr.delete(currentStart, currentEnd);
        // Position adjusted after deletion
        const targetPos = nextEnd - (currentEnd - currentStart);
        tr.insert(targetPos, currentNode);
        view.dispatch(tr);
        return true;
      },
    };
  },
});

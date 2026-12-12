// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';

/** Returns keyboard focus to the document with the caret just after the node at `pos`. */
export function focusAfterNode(editor: Editor, pos: number | undefined, nodeSize: number): void {
  if (pos === undefined || editor.isDestroyed) return;
  const { state, view } = editor;
  const after = Math.min(pos + nodeSize, state.doc.content.size);
  const selection = Selection.near(state.doc.resolve(after), 1);
  view.dispatch(state.tr.setSelection(selection));
  view.focus();
}

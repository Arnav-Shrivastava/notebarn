// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type BlockLocation, OBJECT } from '@notebarn/citations';
import type { Editor } from '@tiptap/core';

const editors = new Map<string, Editor>();

/** A page editor with its text loaded. Returns the way to take it off the list. */
export function registerPageEditor(pageId: string, editor: Editor): () => void {
  editors.set(pageId, editor);
  return () => {
    if (editors.get(pageId) === editor) editors.delete(pageId);
  };
}

export function openPageEditor(pageId: string): Editor | null {
  const editor = editors.get(pageId);
  return editor && !editor.isDestroyed ? editor : null;
}

/** The positions of a location in a document, when its block is still there. */
function find(editor: Editor, location: BlockLocation): { from: number; to: number } | null {
  let seen = 0;
  let found: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (!node.isTextblock) return true;
    if (node.textBetween(0, node.content.size, undefined, OBJECT) === location.blockText) {
      if (seen === location.blockOccurrence) {
        const from = pos + 1 + location.offset;
        found = { from, to: from + location.length };
      }
      seen += 1;
    }
    return false;
  });
  return found;
}

const WAIT_MS = 4000;
const STEP_MS = 100;

function show(editor: Editor, { from, to }: { from: number; to: number }): void {
  const at = editor.view.domAtPos(from);
  const element = at.node instanceof Element ? at.node : at.node.parentElement;
  const object = editor.view.nodeDOM(from);
  const chip =
    object instanceof HTMLElement
      ? object.querySelector<HTMLElement>('[data-testid="citation-chip"]')
      : null;
  editor.commands.setTextSelection({ from, to });
  (chip ?? element)?.scrollIntoView({ block: 'center' });
  if (chip) chip.focus({ preventScroll: true });
  else editor.view.focus();
}

/**
 * Selects a place in a page and scrolls to it. A page opens a moment after it is asked for, so this
 * looks for a few seconds. Resolves with `false` when the text has changed and is no longer there.
 */
export function jumpToLocation(location: BlockLocation): Promise<boolean> {
  const started = Date.now();
  return new Promise((resolve) => {
    const look = () => {
      const editor = openPageEditor(location.pageId);
      const found = editor ? find(editor, location) : null;
      if (editor && found) {
        show(editor, found);
        resolve(true);
      } else if (Date.now() - started < WAIT_MS) {
        window.setTimeout(look, STEP_MS);
      } else {
        resolve(false);
      }
    };
    look();
  });
}

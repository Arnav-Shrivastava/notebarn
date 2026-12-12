// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as Y from 'yjs';
import { ipc } from '../../lib/ipc';

/**
 * One Yjs document per card, kept for the session. The card editor mounts only while a card is
 * being edited, but undo inside a card must still work when the person comes back to it, so the
 * document and its undo stacks live here and not in the editor (founder decision P-4: text on
 * the card's own history, not on the canvas stack).
 */
interface CardDoc {
  yDoc: Y.Doc;
  /** The undo and redo stacks of the card's `UndoManager`, handed to each new manager. */
  stacks: { undo: Y.UndoManager['undoStack']; redo: Y.UndoManager['redoStack'] } | null;
}

const docs = new Map<string, CardDoc>();

export function cardDoc(itemId: string): CardDoc {
  let entry = docs.get(itemId);
  if (!entry) {
    entry = { yDoc: new Y.Doc(), stacks: null };
    docs.set(itemId, entry);
  }
  return entry;
}

/** Forgets one card's session history (after its item is removed for good). */
export function forgetCardDoc(itemId: string): void {
  docs.delete(itemId);
}

export interface CardTextState {
  /** The card's whole text as one Yjs update. */
  update: number[];
  plainText: string;
}

/**
 * The text of a card as one Yjs update, to give a copy of the card its own text. Reads the
 * session document when the card was edited in this session, else the stored one. `null` when
 * the card has no document of its own yet (its preview text is copied with the row instead).
 */
export async function cardTextState(
  itemId: string,
  plainText: string,
): Promise<CardTextState | null> {
  const live = docs.get(itemId);
  if (live && live.yDoc.getXmlFragment('prosemirror').length > 0) {
    return { update: Array.from(Y.encodeStateAsUpdate(live.yDoc)), plainText };
  }
  const stored = await ipc.getCanvasItemYjsDoc(itemId);
  if (!stored.snapshot?.length && stored.updates.length === 0) return null;
  const doc = new Y.Doc();
  if (stored.snapshot?.length) Y.applyUpdate(doc, new Uint8Array(stored.snapshot));
  for (const u of stored.updates) if (u.length > 0) Y.applyUpdate(doc, new Uint8Array(u));
  const update = Array.from(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return { update, plainText };
}

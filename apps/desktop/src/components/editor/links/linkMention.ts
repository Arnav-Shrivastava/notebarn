// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DocNode, docPlainText, extractLinks, replaceFirstTextMatch } from '@notebarn/core';
import { getSchema } from '@tiptap/core';
import { updateYFragment, yDocToProsemirrorJSON } from 'y-prosemirror';
import * as Y from 'yjs';
import { ipc } from '../../../lib/ipc';
import { createStarterKit, NODE_EXTENSIONS } from '../nodeExtensions';

export interface LinkMentionTarget {
  id: string;
  title: string;
}

/**
 * Turns the first plain-text mention of `target.title` on another page into a wikilink, without
 * opening that page: its saved document is loaded, edited and saved as an ordinary update.
 * Returns false when the text could not be found any more (for example it was edited since the
 * scan), in which case nothing is changed.
 */
export async function linkMentionOnPage(
  workspaceId: string,
  sourcePageId: string,
  target: LinkMentionTarget,
): Promise<boolean> {
  const saved = await ipc.getPageYjsDoc(sourcePageId);
  const ydoc = new Y.Doc();
  try {
    if (saved.snapshot && saved.snapshot.length > 0) {
      Y.applyUpdate(ydoc, new Uint8Array(saved.snapshot));
    }
    for (const update of saved.updates ?? []) {
      if (update.length > 0) Y.applyUpdate(ydoc, new Uint8Array(update));
    }

    const current = yDocToProsemirrorJSON(ydoc, 'prosemirror') as DocNode;
    const { doc: next, replaced } = replaceFirstTextMatch(current, target.title, (matched) => ({
      type: 'wikilink',
      attrs: { targetId: target.id, targetType: 'page', label: matched, variant: 'link' },
    }));
    if (!replaced) return false;

    const schema = getSchema([createStarterKit(), ...NODE_EXTENSIONS]);
    const node = schema.nodeFromJSON(next);
    const before = Y.encodeStateVector(ydoc);
    ydoc.transact(() => {
      updateYFragment(ydoc, ydoc.getXmlFragment('prosemirror'), node, {
        mapping: new Map(),
        isOMark: new Map(),
      });
    });
    const update = Y.encodeStateAsUpdate(ydoc, before);

    await ipc.savePageYjsUpdate({
      workspaceId,
      pageId: sourcePageId,
      updateBinary: Array.from(update),
      plainText: docPlainText(next),
    });
    await ipc.syncPageLinks({ workspaceId, pageId: sourcePageId, links: extractLinks(next) });
    return true;
  } finally {
    ydoc.destroy();
  }
}

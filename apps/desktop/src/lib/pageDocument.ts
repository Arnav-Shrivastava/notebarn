// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DocNode, docPlainText, extractLinks } from '@notebarn/core';
import { getSchema } from '@tiptap/core';
import { updateYFragment, yDocToProsemirrorJSON } from 'y-prosemirror';
import * as Y from 'yjs';
import { createStarterKit, NODE_EXTENSIONS } from '../components/editor/nodeExtensions';
import { ipc } from './ipc';

let schema: ReturnType<typeof getSchema> | null = null;

/** The editor's schema, built once. It is needed to turn plain document data into a page. */
function editorSchema() {
  schema ??= getSchema([createStarterKit(), ...NODE_EXTENSIONS]);
  return schema;
}

/** The saved content of a page as document data (an empty document for a page never edited). */
export async function readPageDocument(pageId: string): Promise<DocNode> {
  const saved = await ipc.getPageYjsDoc(pageId);
  const ydoc = new Y.Doc();
  try {
    if (saved.snapshot && saved.snapshot.length > 0)
      Y.applyUpdate(ydoc, new Uint8Array(saved.snapshot));
    for (const update of saved.updates ?? []) {
      if (update.length > 0) Y.applyUpdate(ydoc, new Uint8Array(update));
    }
    return yDocToProsemirrorJSON(ydoc, 'prosemirror') as DocNode;
  } finally {
    ydoc.destroy();
  }
}

/** The document data of a plain-text capture: one paragraph per line. */
export function textToDoc(text: string): DocNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return {
    type: 'doc',
    content: lines.map((line) =>
      line.trim()
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' },
    ),
  };
}

/**
 * Writes the content of a page that has none yet: new pages, daily notes, templates and
 * imports. The editor keeps its own saved updates; this produces the first one in the same
 * format, so the page opens exactly as if it had been typed.
 *
 * Do not use it on a page that already has content: its first update would be merged with
 * the existing one instead of replacing it.
 */
export async function writeNewPageDocument(
  workspaceId: string,
  pageId: string,
  doc: DocNode,
): Promise<void> {
  const node = editorSchema().nodeFromJSON(doc);
  const ydoc = new Y.Doc();
  try {
    ydoc.transact(() => {
      updateYFragment(ydoc, ydoc.getXmlFragment('prosemirror'), node, {
        mapping: new Map(),
        isOMark: new Map(),
      });
    });
    await ipc.savePageYjsUpdate({
      workspaceId,
      pageId,
      updateBinary: Array.from(Y.encodeStateAsUpdate(ydoc)),
      plainText: docPlainText(doc),
    });
    const links = extractLinks(doc);
    if (links.length > 0) await ipc.syncPageLinks({ workspaceId, pageId, links });
  } finally {
    ydoc.destroy();
  }
}

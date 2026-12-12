// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ipc } from './ipc';

/**
 * Where one Yjs document is kept. Pages and canvas cards store their text the same way (a
 * snapshot plus incremental updates, compacted on unload and when idle); only the commands
 * differ, so the editor code takes a store instead of knowing which commands to call.
 */
export interface YjsDocumentStore {
  /** Identifies the document; a change of key means a different document. */
  key: string;
  load(): Promise<{ snapshot: number[] | null; updates: number[][] }>;
  save(update: number[], plainText: string | null): Promise<void>;
  compact(docBinary: number[], stateVector: number[], plainText: string | null): Promise<void>;
}

export function pageDocumentStore(workspaceId: string, pageId: string): YjsDocumentStore {
  return {
    key: `page:${pageId}`,
    load: async () => {
      const res = await ipc.getPageYjsDoc(pageId);
      return { snapshot: res.snapshot, updates: res.updates };
    },
    save: (updateBinary, plainText) =>
      ipc.savePageYjsUpdate({ workspaceId, pageId, updateBinary, plainText }),
    compact: (docBinary, stateVector, plainText) =>
      ipc.compactPageYjsUpdates({ workspaceId, pageId, docBinary, stateVector, plainText }),
  };
}

export function canvasCardDocumentStore(workspaceId: string, itemId: string): YjsDocumentStore {
  return {
    key: `canvas-item:${itemId}`,
    load: async () => {
      const res = await ipc.getCanvasItemYjsDoc(itemId);
      return { snapshot: res.snapshot, updates: res.updates };
    },
    save: (updateBinary, plainText) =>
      ipc.saveCanvasItemYjsUpdate({ workspaceId, itemId, updateBinary, plainText }),
    compact: (docBinary, stateVector, plainText) =>
      ipc.compactCanvasItemYjsUpdates({ workspaceId, itemId, docBinary, stateVector, plainText }),
  };
}

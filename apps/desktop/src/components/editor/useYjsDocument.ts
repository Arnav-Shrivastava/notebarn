// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import * as Y from 'yjs';
import type { YjsDocumentStore } from '../../lib/yjsDocumentStore';

/** Saves wait this long after the last change, so typing is one write, not one per key. */
const SAVE_DEBOUNCE_MS = 500;
/** After this long without a change, the updates are folded into one snapshot. */
const IDLE_COMPACT_MS = 30_000;

interface Options {
  store: YjsDocumentStore;
  yDoc: Y.Doc;
  /** The document's plain text, kept beside it for search, previews and export. */
  getPlainText: () => string;
  onLoaded?: () => void;
  /** After a save was sent (pages re-index their links here). */
  onSaved?: () => void;
  /** Before the unmount compaction (pages re-index their links here). */
  onUnload?: () => void;
}

/**
 * Loads a Yjs document from its store, saves changes after a short pause, compacts after 30
 * seconds idle and when the document is closed. Only a document that finished loading is ever
 * written back, so a failed or slow load can never overwrite saved text with an empty one.
 */
export function useYjsDocument({
  store,
  yDoc,
  getPlainText,
  onLoaded,
  onSaved,
  onUnload,
}: Options): { isLoaded: boolean } {
  const [isLoaded, setIsLoaded] = React.useState(false);
  // Callbacks are read through refs so a parent re-render never re-runs the load effect and its
  // unmount compaction.
  const latest = React.useRef({ store, getPlainText, onLoaded, onSaved, onUnload });
  React.useEffect(() => {
    latest.current = { store, getPlainText, onLoaded, onSaved, onUnload };
  });

  const key = store.key;

  // `key` names the document; the store object itself may be recreated on every render, so it
  // is read through a ref and `key` is what re-runs this effect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see the comment above
  React.useEffect(() => {
    let cancelled = false;
    let hasLoaded = false;
    const { store: current } = latest.current;
    current
      .load()
      .then((res) => {
        if (cancelled) return;
        if (res.snapshot && res.snapshot.length > 0) {
          Y.applyUpdate(yDoc, new Uint8Array(res.snapshot), 'sync-init');
        }
        for (const update of res.updates) {
          if (update.length > 0) Y.applyUpdate(yDoc, new Uint8Array(update), 'sync-init');
        }
        hasLoaded = true;
        setIsLoaded(true);
        latest.current.onLoaded?.();
      })
      .catch((err) => {
        console.error('Failed to load a document:', err);
        if (!cancelled) setIsLoaded(true);
      });

    return () => {
      cancelled = true;
      if (!hasLoaded) return;
      latest.current.onUnload?.();
      const text = latest.current.getPlainText();
      current
        .compact(
          Array.from(Y.encodeStateAsUpdate(yDoc)),
          Array.from(Y.encodeStateVector(yDoc)),
          text || null,
        )
        .catch((err) => console.error('Compaction on unmount error:', err));
      // The document is not destroyed here. Destroying clears every observer on it, including
      // the undo history's, and React's development mode runs this cleanup on an editor that
      // stays on screen. The document is garbage collected with the editor.
    };
  }, [key, yDoc]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` re-runs it, as above
  React.useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let idle: ReturnType<typeof setTimeout> | null = null;
    const pending: Uint8Array[] = [];

    const flush = () => {
      if (pending.length === 0) return;
      const merged = pending.length === 1 ? pending[0] : Y.mergeUpdates(pending);
      pending.length = 0;
      const text = latest.current.getPlainText();
      latest.current.store
        .save(Array.from(merged as Uint8Array), text || null)
        .catch((err) => console.error('Failed to save a document update:', err));
      latest.current.onSaved?.();
    };

    const handleUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'sync-init') return;
      pending.push(update);
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(flush, SAVE_DEBOUNCE_MS);
      if (idle) clearTimeout(idle);
      idle = setTimeout(() => {
        flush();
        latest.current.store
          .compact(
            Array.from(Y.encodeStateAsUpdate(yDoc)),
            Array.from(Y.encodeStateVector(yDoc)),
            latest.current.getPlainText() || null,
          )
          .catch((err) => console.error('Idle compaction error:', err));
      }, IDLE_COMPACT_MS);
    };

    yDoc.on('update', handleUpdate);
    return () => {
      if (debounce) clearTimeout(debounce);
      if (idle) clearTimeout(idle);
      // A change made just before closing is saved rather than dropped.
      flush();
      yDoc.off('update', handleUpdate);
    };
  }, [key, yDoc]);

  return { isLoaded };
}

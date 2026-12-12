// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CitationSource } from '@notebarn/citations';
import type { ItemDetail } from '@notebarn/core';
import * as React from 'react';
import { toCitationSource } from './citationSource';
import { ipc } from './ipc';

export { toCitationSource };

export const REFERENCES_CHANGED_EVENT = 'notebarn:references-changed';

export type ReferenceState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; detail: ItemDetail; source: CitationSource };

const LOADING: ReferenceState = { status: 'loading' };
const MISSING: ReferenceState = { status: 'missing' };

const cache = new Map<string, ReferenceState>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function load(referenceId: string): Promise<void> {
  const existing = inflight.get(referenceId);
  if (existing) return existing;
  const promise = ipc
    .getItem(referenceId)
    .then((detail) => {
      cache.set(referenceId, { status: 'ready', detail, source: toCitationSource(detail) });
    })
    .catch(() => {
      // A deleted or unknown reference is a normal state the editor displays, not an error.
      cache.set(referenceId, MISSING);
    })
    .finally(() => {
      inflight.delete(referenceId);
      emit();
    });
  inflight.set(referenceId, promise);
  return promise;
}

export function getReferenceState(referenceId: string): ReferenceState {
  const cached = cache.get(referenceId);
  if (cached) return cached;
  void load(referenceId);
  return LOADING;
}

/** Fetches a reference now and resolves with its state (used by bibliography and tests). */
export async function loadReference(referenceId: string): Promise<ReferenceState> {
  await load(referenceId);
  return cache.get(referenceId) ?? MISSING;
}

/** Re-checks every cached reference, e.g. after an edit or delete elsewhere in the app. */
export function revalidateReferences(): void {
  for (const id of cache.keys()) {
    void load(id);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function onExternalChange(): void {
  revalidateReferences();
}

if (typeof window !== 'undefined') {
  window.addEventListener(REFERENCES_CHANGED_EVENT, onExternalChange);
  window.addEventListener('focus', onExternalChange);
}

export function useReference(referenceId: string): ReferenceState {
  const getSnapshot = React.useCallback(() => getReferenceState(referenceId), [referenceId]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Subscribes to several references at once; the result keeps its identity until one changes. */
export function useReferences(referenceIds: string[]): ReferenceState[] {
  const idsKey = referenceIds.join('\u0000');
  const last = React.useRef<ReferenceState[]>([]);
  const getSnapshot = React.useCallback(() => {
    const next = idsKey ? idsKey.split('\u0000').map(getReferenceState) : [];
    const previous = last.current;
    if (previous.length === next.length && previous.every((state, i) => state === next[i])) {
      return previous;
    }
    last.current = next;
    return next;
  }, [idsKey]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

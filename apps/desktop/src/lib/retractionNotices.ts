// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { NoticeNature } from '@notebarn/core';
import * as React from 'react';
import { ipc } from './ipc';

/** Fired whenever an alert or a notification may have changed, so open screens read them again. */
export const RETRACTION_CHANGED_EVENT = 'notebarn:retraction-changed';

export function announceRetractionChange(): void {
  window.dispatchEvent(new Event(RETRACTION_CHANGED_EVENT));
}

type Notices = ReadonlyMap<string, NoticeNature>;

const EMPTY: Notices = new Map();
const cache = new Map<string, Notices>();
const inflight = new Set<string>();
const listeners = new Set<() => void>();
let listening = false;

function emit(): void {
  for (const listener of listeners) listener();
}

function load(workspaceId: string): void {
  if (inflight.has(workspaceId)) return;
  inflight.add(workspaceId);
  void ipc
    .listOpenRetractionNotices(workspaceId)
    .then((found) => cache.set(workspaceId, new Map(Object.entries(found))))
    // A failed read means no warning is shown; nothing is claimed about the paper.
    .catch(() => cache.set(workspaceId, EMPTY))
    .finally(() => {
      inflight.delete(workspaceId);
      emit();
    });
}

function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener(RETRACTION_CHANGED_EVENT, () => {
    for (const workspaceId of cache.keys()) load(workspaceId);
  });
}

function subscribe(listener: () => void): () => void {
  listen();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The most serious open retraction notice for a reference, or `undefined`. Read from the alerts of
 * the workspace, once, and again whenever an alert changes.
 */
export function useOpenRetractionNotice(
  workspaceId: string | undefined,
  referenceId: string,
): NoticeNature | undefined {
  const notices = React.useSyncExternalStore(
    subscribe,
    () => (workspaceId ? cache.get(workspaceId) : undefined) ?? EMPTY,
  );
  React.useEffect(() => {
    if (workspaceId && !cache.has(workspaceId)) load(workspaceId);
  }, [workspaceId]);
  return notices.get(referenceId);
}

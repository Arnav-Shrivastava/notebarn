// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Asks for citations and bibliographies to be formatted, and remembers the answers so that typing,
 * which changes no citation, formats nothing.
 */

import type { RenderCitationsRequest, RenderedCitations, Run } from '@notebarn/core';
import { t } from './i18n';
import { ipc } from './ipc';

export interface CitedItem {
  referenceId: string;
  locator: string | null;
}

export type RenderState =
  | { status: 'ready'; result: RenderedCitations }
  | { status: 'failed'; message: string };

const LIMIT = 24;
const cache = new Map<string, RenderState>();
const inflight = new Set<string>();
const listeners = new Set<() => void>();
/** Goes up when the library changes, so that every answer is asked for again. */
let generation = 0;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeRenders(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clusterRequest(
  workspaceId: string,
  styleId: string,
  locale: string | null,
  cited: readonly CitedItem[],
): RenderCitationsRequest {
  return {
    workspaceId,
    styleId,
    locale,
    clusters: cited.map((item) => ({ items: [item] })),
    uncited: [],
  };
}

/** Identifies a request without writing out its citations again; `signature` stands for them. */
export const renderKey = (
  workspaceId: string,
  styleId: string,
  locale: string | null,
  signature: string,
) => `${generation}\n${workspaceId}\n${styleId}\n${locale ?? ''}\n${signature}`;

/** The answer for a key, asking for it if it is not there yet. */
export function renderState(
  key: string,
  request: () => RenderCitationsRequest,
): RenderState | undefined {
  const known = cache.get(key);
  if (known || inflight.has(key)) return known;
  inflight.add(key);
  void ipc
    .renderCitations(request())
    .then((result): RenderState => ({ status: 'ready', result }))
    .catch(
      (error: unknown): RenderState => ({
        status: 'failed',
        message: errorMessage(error),
      }),
    )
    .then((state) => {
      cache.set(key, state);
      for (const old of cache.keys()) {
        if (cache.size <= LIMIT) break;
        cache.delete(old);
      }
      inflight.delete(key);
      emit();
    });
  return undefined;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return t('citationRender.the_citations_could_not_be_formatted');
}

export const runsText = (runs: readonly Run[]) => runs.map((r) => r.text).join('');

export function invalidateRenders(): void {
  generation += 1;
  cache.clear();
  emit();
}

if (typeof window !== 'undefined') {
  window.addEventListener('notebarn:references-changed', invalidateRenders);
  window.addEventListener('focus', invalidateRenders);
}

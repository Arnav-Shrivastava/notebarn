// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** What each citation on a page reads, and the page's bibliography, in the chosen style. */
import type { RenderedCitations, Run } from '@notebarn/core';
import type { Editor } from '@tiptap/core';
import * as React from 'react';
import {
  type CitedItem,
  clusterRequest,
  renderKey,
  renderState,
  subscribeRenders,
} from '../../../lib/citationRender';
import { getCitationSettings, subscribeCitationSettings } from '../../../lib/citationStyle';
import { getResearchIndex } from './researchIndex';

export interface PageCitations {
  /** The latest answer, which may be for the text as it was a moment ago. */
  result: RenderedCitations | null;
  /** Set when the chosen style could not format the page. */
  error: string | null;
  /** Whether `result` is for the citations as they are now. */
  current: boolean;
  /** The text of an earlier answer, found by work and page, while a new one is on the way. */
  earlier: Map<string, Run[]>;
}

const NOTHING: PageCitations = { result: null, error: null, current: false, earlier: new Map() };
const pages = new WeakMap<Editor, { key: string; value: PageCitations }>();

const itemKey = (item: CitedItem) => `${item.referenceId}\n${item.locator ?? ''}`;

function snapshot(editor: Editor, workspaceId: string): PageCitations {
  const index = getResearchIndex(editor);
  const previous = pages.get(editor);
  if (index.citations.length === 0) return NOTHING;
  const { styleId, locale } = getCitationSettings();
  const key = renderKey(workspaceId, styleId, locale, index.citationSignature);
  const state = renderState(key, () =>
    clusterRequest(workspaceId, styleId, locale, index.citations),
  );

  if (!state) {
    if (!previous || previous.key === key) return previous?.value ?? NOTHING;
    if (!previous.value.current) return previous.value;
    const stale = { ...previous.value, current: false };
    pages.set(editor, { key: previous.key, value: stale });
    return stale;
  }
  if (previous?.key === key && previous.value.current) return previous.value;

  let value: PageCitations;
  if (state.status === 'failed') {
    value = { result: null, error: state.message, current: true, earlier: new Map() };
  } else {
    const earlier = new Map<string, Run[]>();
    index.citations.forEach((item, i) => {
      const runs = state.result.clusters[i];
      if (runs && runs.length > 0 && !earlier.has(itemKey(item))) earlier.set(itemKey(item), runs);
    });
    value = { result: state.result, error: null, current: true, earlier };
  }
  pages.set(editor, { key, value });
  return value;
}

function useSubscription(editor: Editor): (onChange: () => void) => () => void {
  return React.useCallback(
    (onChange: () => void) => {
      editor.on('transaction', onChange);
      const stopRenders = subscribeRenders(onChange);
      const stopSettings = subscribeCitationSettings(onChange);
      return () => {
        editor.off('transaction', onChange);
        stopRenders();
        stopSettings();
      };
    },
    [editor],
  );
}

/** For the bibliography: the whole page's answer. */
export function usePageCitations(editor: Editor, workspaceId: string): PageCitations {
  const subscribe = useSubscription(editor);
  const get = () => snapshot(editor, workspaceId);
  return React.useSyncExternalStore(subscribe, get, get);
}

/**
 * For one citation: only its own text, so that a page with many citations redraws just the ones
 * whose text changed.
 */
export function useCitationText(
  editor: Editor,
  workspaceId: string,
  getPos: () => number | undefined,
  item: CitedItem,
): { runs: Run[] | null; mergedInto: string | null; kind: RenderedCitations['kind'] | null } {
  const subscribe = useSubscription(editor);
  const runs = () => {
    const page = snapshot(editor, workspaceId);
    if (page.current) {
      const pos = getPos();
      const at = pos === undefined ? undefined : getResearchIndex(editor).citationAt.get(pos);
      const found = at === undefined ? undefined : page.result?.clusters[at];
      if (found && found.length > 0) return found;
      return null;
    }
    return page.earlier.get(itemKey(item)) ?? null;
  };
  const mergedInto = () => snapshot(editor, workspaceId).result?.merged[item.referenceId] ?? null;
  const kind = () => snapshot(editor, workspaceId).result?.kind ?? null;
  return {
    runs: React.useSyncExternalStore(subscribe, runs, runs),
    mergedInto: React.useSyncExternalStore(subscribe, mergedInto, mergedInto),
    kind: React.useSyncExternalStore(subscribe, kind, kind),
  };
}

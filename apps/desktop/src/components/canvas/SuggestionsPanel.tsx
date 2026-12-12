// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Suggestion } from '@notebarn/core';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { BUTTON } from './CanvasTools';

export type SuggestionsState = 'loading' | 'ready' | 'failed';

interface SuggestionsPanelProps {
  state: SuggestionsState;
  open: readonly Suggestion[];
  rejected: readonly Suggestion[];
  /** Outlines these cards on the canvas while a suggestion has focus; `null` clears it. */
  onFocusMembers: (ids: readonly string[] | null) => void;
  onAccept: (suggestion: Suggestion) => void;
  onReject: (suggestion: Suggestion) => void;
  onRestore: (suggestion: Suggestion) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}

/** "4 cards share the tag attention; 2 pairs are linked": the reason, in plain words. */
export function reasonText(s: Suggestion): string {
  const parts: string[] = [];
  const top = s.reason.tags[0];
  if (top) {
    parts.push(t('canvas.suggestion.shared_tag', { count: top.count, tag: top.name }));
  }
  const { linkedPairs, connectedPairs } = s.reason;
  if (linkedPairs > 0) {
    parts.push(
      linkedPairs === 1
        ? t('canvas.suggestion.linked_one')
        : t('canvas.suggestion.linked_many', { count: linkedPairs }),
    );
  }
  if (connectedPairs > 0) {
    parts.push(
      connectedPairs === 1
        ? t('canvas.suggestion.connected_one')
        : t('canvas.suggestion.connected_many', { count: connectedPairs }),
    );
  }
  return `${parts.join('; ')}.`;
}

export function suggestionTitle(s: Suggestion): string {
  return s.title
    ? t('canvas.suggestion.tag_title', { tag: s.title, count: s.reason.size })
    : t('canvas.suggestion.group_title', { count: s.reason.size });
}

/**
 * The suggestions for this canvas. Each says why it was made, outlines its cards on the canvas
 * while it has focus, and moves nothing until Accept. The wording says these are suggestions,
 * not findings (AGENTS non-negotiable 6).
 */
export function SuggestionsPanel({
  state,
  open,
  rejected,
  onFocusMembers,
  onAccept,
  onReject,
  onRestore,
  onAcceptAll,
  onRejectAll,
}: SuggestionsPanelProps) {
  const headingId = React.useId();
  const panelRef = React.useRef<HTMLElement>(null);
  /**
   * Runs an action and keeps focus in the panel: the button that was pressed may be gone (the
   * suggestion it belonged to is done), and focus must not fall to the page, where Ctrl+Z
   * would not reach the canvas.
   */
  const act =
    (action: () => void): (() => void) =>
    () => {
      action();
      panelRef.current?.focus({ preventScroll: true });
    };
  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      data-chrome
      data-testid="canvas-suggestions"
      className="absolute right-3 top-14 z-20 flex max-h-[70%] w-80 flex-col rounded-md border border-border bg-[var(--bg-elevated)] shadow-md outline-none"
    >
      <h2 id={headingId} className="border-b border-border px-3 py-2 text-xs font-semibold">
        {t('canvas.suggestions_title')}
      </h2>
      <p className="px-3 pt-2 text-xs text-text-secondary" data-testid="canvas-suggestions-help">
        {t('canvas.suggestions_help')}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {state === 'loading' ? (
          <p className="text-xs text-text-secondary">{t('canvas.suggestions_loading')}</p>
        ) : state === 'failed' ? (
          <p role="alert" className="text-xs text-text-primary">
            {t('canvas.suggestions_failed')}
          </p>
        ) : open.length === 0 ? (
          <p className="text-xs text-text-secondary" data-testid="canvas-suggestions-none">
            {t('canvas.suggestions_none')}
          </p>
        ) : (
          <>
            <div className="mb-2 flex gap-1">
              <button
                type="button"
                className={`${BUTTON} border border-border px-2`}
                data-testid="canvas-suggestions-accept-all"
                onClick={act(onAcceptAll)}
              >
                {t('canvas.suggestion.accept_all')}
              </button>
              <button
                type="button"
                className={`${BUTTON} border border-border px-2`}
                data-testid="canvas-suggestions-reject-all"
                onClick={act(onRejectAll)}
              >
                {t('canvas.suggestion.reject_all')}
              </button>
            </div>
            <ul className="space-y-2" aria-label={t('canvas.suggestions_title')}>
              {open.map((s) => (
                <li
                  key={s.id}
                  data-testid="canvas-suggestion"
                  data-suggestion-id={s.id}
                  className="rounded-md border border-border p-2"
                  onMouseEnter={() => onFocusMembers(s.memberIds)}
                  onMouseLeave={() => onFocusMembers(null)}
                  onFocus={() => onFocusMembers(s.memberIds)}
                  onBlur={() => onFocusMembers(null)}
                >
                  <p className="text-xs font-semibold text-text-primary">{suggestionTitle(s)}</p>
                  <p className="mt-0.5 text-xs text-text-secondary" data-testid="suggestion-reason">
                    {reasonText(s)}
                  </p>
                  <div className="mt-1.5 flex gap-1">
                    <button
                      type="button"
                      className={`${BUTTON} border border-border px-2`}
                      aria-label={`${t('canvas.suggestion.accept')}: ${suggestionTitle(s)}`}
                      data-testid="suggestion-accept"
                      onClick={act(() => onAccept(s))}
                    >
                      {t('canvas.suggestion.accept')}
                    </button>
                    <button
                      type="button"
                      className={`${BUTTON} border border-border px-2`}
                      aria-label={`${t('canvas.suggestion.reject')}: ${suggestionTitle(s)}`}
                      data-testid="suggestion-reject"
                      onClick={act(() => onReject(s))}
                    >
                      {t('canvas.suggestion.reject')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {state === 'ready' && rejected.length > 0 ? (
          <section className="mt-3 border-t border-border pt-2" data-testid="canvas-rejected">
            <h3 className="mb-1 text-xs font-semibold text-text-primary">
              {t('canvas.suggestion.rejected_title')} ({rejected.length})
            </h3>
            <ul className="space-y-1">
              {rejected.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-text-secondary">{suggestionTitle(s)}</span>
                  <button
                    type="button"
                    className={`${BUTTON} border border-border px-2`}
                    aria-label={`${t('canvas.suggestion.restore')}: ${suggestionTitle(s)}`}
                    data-testid="suggestion-restore"
                    onClick={act(() => onRestore(s))}
                  >
                    {t('canvas.suggestion.restore')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </aside>
  );
}

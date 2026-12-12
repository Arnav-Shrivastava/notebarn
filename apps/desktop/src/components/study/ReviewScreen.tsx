// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { StudyCard } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { endOfToday } from '../../lib/studyScheduler';
import { aiMessage } from '../ai/aiMessage';
import { notifyStudyChanged } from './studyEvents';

interface ReviewScreenProps {
  workspaceId: string;
  /** Study one deck, or null for every card that is due. */
  deckId: string | null;
  onExit: () => void;
}

const GRADES = [
  { n: 1, key: 'study.grade_again' },
  { n: 2, key: 'study.grade_hard' },
  { n: 3, key: 'study.grade_good' },
  { n: 4, key: 'study.grade_easy' },
] as const;

/** The key that does it, drawn in the button's own colour so it reads as well as the button does. */
function KeyHint({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded border border-current px-1 font-mono text-[11px] leading-none"
    >
      {children}
    </span>
  );
}

function isTyping(target: EventTarget | null): boolean {
  // A field that was switched off when the answer was shown is not being typed in any more.
  return (
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement) &&
    !target.disabled
  );
}

function intervalWords(days: number): string {
  if (days <= 0) return t('study.interval_today');
  if (days === 1) return t('study.interval_day');
  return t('study.interval_days', { days });
}

/**
 * The review screen. The keyboard is enough: Space shows the answer, then 1 to 4 grades it
 * (again, hard, good, easy) and the next card comes up. A card answered "again" comes back before
 * the sitting ends. It works on every plan, offline and with no account.
 */
export function ReviewScreen({ workspaceId, deckId, onExit }: ReviewScreenProps) {
  const [queue, setQueue] = React.useState<StudyCard[] | null>(null);
  const [total, setTotal] = React.useState(0);
  const [reviewed, setReviewed] = React.useState(0);
  const [revealed, setRevealed] = React.useState(false);
  const [typed, setTyped] = React.useState('');
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState('');
  const questionRef = React.useRef<HTMLHeadingElement>(null);
  const answerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const showRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    let active = true;
    ipc
      .listDueStudyCards(workspaceId, endOfToday().toISOString(), deckId)
      .then((due) => {
        if (!active) return;
        setQueue(due.cards);
        setTotal(due.total);
      })
      .catch((failure) => {
        if (active) {
          setQueue([]);
          setError(aiMessage(failure, t('study.load_failed')));
        }
      });
    return () => {
      active = false;
    };
  }, [workspaceId, deckId]);

  const card = queue?.[0] ?? null;

  // A new card: start from the question, and say it for screen readers.
  React.useEffect(() => {
    if (!card) return;
    setRevealed(false);
    setTyped('');
    setChosen(null);
    setAnnouncement(
      t('study.live_card', { index: Math.min(reviewed + 1, total), total, front: card.front }),
    );
    if (card.kind === 'short') inputRef.current?.focus();
    else questionRef.current?.focus();
  }, [card, reviewed, total]);

  const reveal = React.useCallback(() => {
    if (!card || revealed) return;
    setRevealed(true);
    setAnnouncement(t('study.live_answer', { back: card.back }));
  }, [card, revealed]);

  // Let the answer be read: move the focus to it once it is on screen (the keys still work there).
  React.useEffect(() => {
    if (revealed) answerRef.current?.focus();
  }, [revealed]);

  const grade = React.useCallback(
    async (n: number) => {
      if (!card || !revealed || saving) return;
      setSaving(true);
      setError(null);
      try {
        const given = card.kind === 'choice' ? chosen : card.kind === 'short' ? typed : null;
        const result = await ipc.reviewStudyCard(card.id, n, given?.trim() ? given : null);
        setReviewed((count) => count + 1);
        setQueue((current) => {
          const rest = (current ?? []).slice(1);
          // Answered "again": it is due now, so it comes back before the end.
          return result.intervalDays <= 0 ? [...rest, card] : rest;
        });
        setAnnouncement(intervalWords(result.intervalDays));
        notifyStudyChanged();
      } catch (failure) {
        setError(aiMessage(failure, t('study.review_failed')));
      } finally {
        setSaving(false);
      }
    },
    [card, revealed, saving, chosen, typed],
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onExit();
        return;
      }
      if (!card) return;
      const typing = isTyping(event.target);
      if (event.key === ' ' && !typing && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        reveal();
        return;
      }
      if (event.key === 'Enter' && typing && !revealed) {
        event.preventDefault();
        reveal();
        return;
      }
      if (revealed && !typing && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        void grade(Number(event.key));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, revealed, reveal, grade, onExit]);

  if (queue === null) {
    return (
      <p className="p-6 text-sm text-text-secondary" role="status">
        {t('study.review_title')}…
      </p>
    );
  }

  if (!card) {
    return (
      <section
        className="mx-auto flex max-w-xl flex-col items-center gap-3 p-10 text-center"
        aria-labelledby="study-done-title"
        data-testid="study-done"
      >
        <h2 id="study-done-title" className="text-lg font-semibold text-text-primary">
          {total === 0 ? t('study.done_nothing') : t('study.done_title')}
        </h2>
        {total > 0 ? (
          <p className="text-sm text-text-secondary">
            {t('study.done_description', { count: reviewed })}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-text-primary">
            {error}
          </p>
        ) : null}
        <Button variant="primary" onClick={onExit} autoFocus data-testid="study-back">
          {t('study.back')}
        </Button>
      </section>
    );
  }

  const left = queue.length;
  const options = card.kind === 'choice' ? card.choices : [];
  const correct = chosen !== null && chosen === card.back;

  return (
    <section
      className="mx-auto flex max-w-2xl flex-col gap-4 p-6"
      aria-label={t('study.review_title')}
      data-testid="study-review"
    >
      <div role="status" aria-live="polite" className="sr-only" data-testid="study-live">
        {announcement}
      </div>

      <div className="flex items-center justify-between text-xs text-text-secondary">
        <span data-testid="study-progress">
          {t('study.review_progress', { index: Math.min(reviewed + 1, total), total })} ·{' '}
          {t('study.review_left', { count: left })}
        </span>
        <Button variant="ghost" size="sm" onClick={onExit} data-testid="study-exit">
          {t('study.exit')}
          <KeyHint>{t('reviewScreen.esc')}</KeyHint>
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-surface p-6">
        <h2
          ref={questionRef}
          tabIndex={-1}
          className="text-lg font-medium text-text-primary outline-none"
          data-testid="study-front"
        >
          {card.front}
        </h2>
        <p className="mt-1 text-[11px] text-text-secondary">
          {card.aiGenerated ? `${t('study.ai_label')} · ` : ''}
          {card.pageNumber ? t('study.page', { page: card.pageNumber }) : ''}
        </p>

        {card.kind === 'choice' ? (
          <div role="radiogroup" aria-label={t('study.your_answer')} className="mt-4 space-y-2">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={chosen === option}
                disabled={revealed}
                onClick={() => {
                  setChosen(option);
                  // Next stop is "Check answer", so Space shows the answer.
                  showRef.current?.focus();
                }}
                className={`block w-full rounded-md border px-3 py-2 text-left text-sm text-text-primary ${
                  chosen === option ? 'border-accent bg-accent/10' : 'border-border hover:bg-hover'
                }`}
                data-testid="study-choice"
              >
                {option}
              </button>
            ))}
          </div>
        ) : null}

        {card.kind === 'short' ? (
          <div className="mt-4 space-y-1">
            <label htmlFor="study-short" className="text-xs font-medium text-text-primary">
              {t('study.your_answer')}
            </label>
            <input
              id="study-short"
              ref={inputRef}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              disabled={revealed}
              className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary"
              data-testid="study-short-input"
            />
          </div>
        ) : null}

        {revealed ? (
          <div
            ref={answerRef}
            tabIndex={-1}
            className="mt-4 rounded-md border border-border bg-hover p-3 text-sm text-text-primary outline-none"
            data-testid="study-answer"
          >
            <p className="mb-1 text-[11px] font-medium text-text-secondary">
              {t('study.right_answer')}
            </p>
            <p className="whitespace-pre-wrap">{card.back}</p>
            {card.kind === 'choice' && chosen !== null ? (
              <p className="mt-2 text-xs" data-testid="study-verdict">
                {correct ? t('study.correct') : t('study.not_quite')}
              </p>
            ) : null}
            {card.kind === 'short' && typed.trim() ? (
              <p className="mt-2 text-xs text-text-secondary">
                {t('study.your_answer_was', { answer: typed.trim() })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-text-primary" data-testid="study-error">
          {error}
        </p>
      ) : null}

      {revealed ? (
        <div role="group" aria-label={t('study.review_title')} className="grid grid-cols-4 gap-2">
          {GRADES.map(({ n, key }) => (
            <Button
              key={n}
              variant="secondary"
              onClick={() => void grade(n)}
              disabled={saving}
              aria-keyshortcuts={String(n)}
              data-testid={`study-grade-${n}`}
            >
              {t(key)}
              <KeyHint>{n}</KeyHint>
            </Button>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <p className="text-xs text-text-secondary">{t('study.keys_hint')}</p>
          <Button
            ref={showRef}
            variant="primary"
            onClick={reveal}
            aria-keyshortcuts="Space"
            data-testid="study-show"
          >
            {card.kind === 'short' || card.kind === 'choice'
              ? t('study.check_answer')
              : t('study.show_answer')}
            <KeyHint>{t('study.space_hint')}</KeyHint>
          </Button>
        </div>
      )}
    </section>
  );
}

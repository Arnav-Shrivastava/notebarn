// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  missingGoals,
  STEP_COUNT,
  stepSentenceKeys,
  TOUR_STEPS,
  type TourProgress,
} from '@notebarn/guide-content';
import { Button } from '@notebarn/ui';
import { Check, Circle, X } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { findTourTarget, Spotlight, useCoachLayout } from './CoachMark';

interface TourCardProps {
  progress: TourProgress;
  lookupsOn: boolean;
  /** Whether the person is in the tour's own workspace. */
  inSample: boolean;
  busy: boolean;
  onShowMe: () => void;
  onBack: () => void;
  onNext: () => void;
  onSkipStep: () => void;
  onClose: () => void;
  onGoToSample: () => void;
}

/** Puts the keyboard on the control the step is about, so a step can be done without a mouse. */
function focusTarget(names: readonly (string | null)[]): void {
  const element = findTourTarget(...names);
  if (!element) return;
  const focusable = element.matches('button, a[href], input, select, textarea, [tabindex]')
    ? element
    : element.querySelector<HTMLElement>('button, a[href], input, select, textarea, [tabindex]');
  (focusable ?? element).focus();
}

/** One step of the tour: what to know, what to try, and the way on or out. */
export function TourCard({
  progress,
  lookupsOn,
  inSample,
  busy,
  onShowMe,
  onBack,
  onNext,
  onSkipStep,
  onClose,
  onGoToSample,
}: TourCardProps) {
  const step = TOUR_STEPS[progress.step] ?? TOUR_STEPS[0];
  const cardRef = React.useRef<HTMLElement | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement | null>(null);
  const missing = missingGoals(progress);
  const seen = progress.seen[step.id] ?? [];
  const done = missing.length === 0;
  const goal = missing[0] ?? step.goals[step.goals.length - 1];
  const pointAt = React.useMemo(
    (): string[] =>
      goal ? [goal.target, 'fallback' in goal ? goal.fallback : ''].filter(Boolean) : [],
    [goal],
  );
  const layout = useCoachLayout(inSample ? pointAt.join('|') : '', cardRef);
  const last = progress.step === STEP_COUNT - 1;
  const titleId = `tour-title-${step.id}`;

  // A new step takes the keyboard to its title, so Tab reaches its buttons without a long walk
  // through the app. Mouse users are not affected.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new step moves the focus
  React.useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step.id, inSample]);

  return (
    <>
      {inSample ? <Spotlight rect={layout.ring} /> : null}
      <section
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        data-tour-card=""
        data-testid="tour-card"
        data-step={step.id}
        className="fixed z-[70] flex max-h-[calc(100vh-24px)] w-[340px] max-w-[calc(100vw-24px)] flex-col gap-3 overflow-y-auto rounded-[var(--r-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-sm text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
        style={{ left: layout.card.x, top: layout.card.y }}
      >
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-text-secondary">
              {t('tour.step_of', { current: progress.step + 1, total: STEP_COUNT })}
            </p>
            <h2
              id={titleId}
              ref={headingRef}
              data-tour-heading=""
              className="text-base font-semibold text-text-primary"
              tabIndex={-1}
            >
              {t(step.titleKey)}
            </h2>
          </div>
          <button
            type="button"
            className="-mr-1 -mt-1 rounded p-1 text-text-secondary hover:bg-hover hover:text-text-primary"
            aria-label={t('tour.close')}
            data-testid="tour-close"
            title={t('tour.close_help')}
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {inSample ? (
          <>
            <p className="text-text-secondary">
              {stepSentenceKeys(step, lookupsOn)
                .map((key) => t(key))
                .join(' ')}
            </p>
            <div className="rounded-md border border-border bg-sidebar p-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {t('tour.try_it')}
              </h3>
              <p className="mt-1 text-text-primary">{t(step.tryKey)}</p>
              <ul className="mt-2 space-y-1" aria-label={t(step.titleKey)}>
                {step.goals.map((goal) => {
                  const finished = seen.includes(goal.signal);
                  return (
                    <li
                      key={goal.signal}
                      className="flex items-start gap-2 text-text-secondary"
                      data-goal={goal.signal}
                      data-done={finished ? 'true' : 'false'}
                    >
                      {finished ? (
                        <Check
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {t(goal.labelKey)}
                        <span className="sr-only">
                          {': '}
                          {finished ? t('tour.goal_done') : t('tour.goal_waiting')}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || done}
                  onClick={onShowMe}
                  data-testid="tour-show-me"
                >
                  {t(step.showKey)}
                </Button>
                {pointAt.length > 0 ? (
                  <Button size="sm" variant="ghost" onClick={() => focusTarget(pointAt)}>
                    {t('tour.go_to_target')}
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-text-secondary">{t('tour.waiting_elsewhere')}</p>
            <Button size="sm" variant="primary" disabled={busy} onClick={onGoToSample}>
              {t('tour.go_to_sample')}
            </Button>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="img"
            aria-label={t('tour.step_of', { current: progress.step + 1, total: STEP_COUNT })}
            className="flex items-center gap-1.5"
          >
            {TOUR_STEPS.map((s, index) => (
              <span
                key={s.id}
                aria-hidden="true"
                className={`h-2 w-2 rounded-full border border-[var(--accent)] ${
                  index === progress.step
                    ? 'bg-[var(--accent)]'
                    : progress.completed.includes(s.id)
                      ? 'bg-[var(--accent)] opacity-50'
                      : 'bg-transparent'
                }`}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={onBack}
              disabled={progress.step === 0}
              data-testid="tour-back"
            >
              {t('tour.back')}
            </Button>
            {last ? null : (
              <Button size="sm" variant="ghost" onClick={onSkipStep} data-testid="tour-skip-step">
                {t('tour.skip_step')}
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={onNext} data-testid="tour-next">
              {last ? t('tour.finish') : t('tour.next')}
            </Button>
          </div>
        </footer>
      </section>
    </>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { TourSignal } from './signals';
import { isTourSignal } from './signals';
import { TOUR_STEPS } from './tourSteps';

/**
 * Where a person is with the tour. Pure functions over a small record the app keeps in its local
 * settings: no clock, no network, nothing that identifies anyone.
 *
 * The offer is asked at most twice. Closing the app without answering counts as "Remind me later".
 * "Remind me later" asks once more on the next launch, and that second question has no "later".
 */
export interface TourProgress {
  version: 1;
  /** How many times the offer card has been shown. */
  asks: number;
  /** What the person last said to the offer. */
  offer: 'unasked' | 'later' | 'declined' | 'accepted';
  run: 'idle' | 'running' | 'paused' | 'finished';
  /** The step in view, an index into `TOUR_STEPS`. */
  step: number;
  /** For each step, the signals seen while it was in view. */
  seen: Record<string, TourSignal[]>;
  completed: string[];
  skipped: string[];
  /** The tour's own workspace, once it was made. */
  sampleWorkspaceId: string | null;
}

export const STEP_COUNT = TOUR_STEPS.length;

export function initialProgress(): TourProgress {
  return {
    version: 1,
    asks: 0,
    offer: 'unasked',
    run: 'idle',
    step: 0,
    seen: {},
    completed: [],
    skipped: [],
    sampleWorkspaceId: null,
  };
}

/** Whether the launch should show the offer card, and whether it is the last time. */
export function launchOffer(p: TourProgress): 'first' | 'last' | null {
  if (p.run === 'running') return null;
  if (p.offer === 'unasked' && p.asks === 0) return 'first';
  if (p.offer === 'later' && p.asks === 1) return 'last';
  return null;
}

/** The offer card was put on screen. Quitting now, unanswered, is the same as "later". */
export function offerShown(p: TourProgress): TourProgress {
  return { ...p, asks: p.asks + 1, offer: p.offer === 'accepted' ? p.offer : 'later' };
}

export function answerSkip(p: TourProgress): TourProgress {
  return { ...p, offer: 'declined' };
}

/** "Remind me later" the first time; the second time it ends the questions. */
export function answerLater(p: TourProgress): TourProgress {
  return { ...p, offer: p.asks >= 2 ? 'declined' : 'later' };
}

/** Starts the tour at its first step. */
export function startTour(p: TourProgress, sampleWorkspaceId: string): TourProgress {
  return {
    ...p,
    offer: 'accepted',
    run: 'running',
    step: 0,
    seen: {},
    completed: [],
    skipped: [],
    sampleWorkspaceId,
  };
}

export function canResume(p: TourProgress): boolean {
  return p.run === 'paused';
}

/** Closing the tour at any step keeps the place. */
export function pauseTour(p: TourProgress): TourProgress {
  return p.run === 'running' ? { ...p, run: 'paused' } : p;
}

export function resumeTour(p: TourProgress): TourProgress {
  return p.run === 'paused' ? { ...p, run: 'running' } : p;
}

const stepAt = (index: number) =>
  TOUR_STEPS[Math.min(Math.max(index, 0), STEP_COUNT - 1)] ?? TOUR_STEPS[0];

export function currentStep(p: TourProgress) {
  return stepAt(p.step);
}

/** The signals the step needs that have not been seen yet, in the order of its goals. */
export function missingGoals(p: TourProgress, index = p.step) {
  const step = stepAt(index);
  const seen = p.seen[step.id] ?? [];
  return step.goals.filter((goal) => !seen.includes(goal.signal));
}

export function isStepDone(p: TourProgress, index = p.step): boolean {
  return missingGoals(p, index).length === 0;
}

/** Notes that something happened. It counts only while the tour is on a step that wants it. */
export function recordSignal(p: TourProgress, signal: TourSignal): TourProgress {
  if (p.run !== 'running') return p;
  const step = currentStep(p);
  if (!step.goals.some((goal) => goal.signal === signal)) return p;
  const seen = p.seen[step.id] ?? [];
  if (seen.includes(signal)) return p;
  const next = { ...p, seen: { ...p.seen, [step.id]: [...seen, signal] } };
  return isStepDone(next) && !next.completed.includes(step.id)
    ? { ...next, completed: [...next.completed, step.id] }
    : next;
}

function advance(p: TourProgress, delta: number): TourProgress {
  const step = p.step + delta;
  if (step >= STEP_COUNT) return { ...p, run: 'finished', step: STEP_COUNT - 1 };
  return { ...p, step: Math.max(step, 0) };
}

export function nextStep(p: TourProgress): TourProgress {
  return p.run === 'running' ? advance(p, 1) : p;
}

export function previousStep(p: TourProgress): TourProgress {
  return p.run === 'running' ? advance(p, -1) : p;
}

/** "Skip this step": moves on and remembers that it was not done. */
export function skipStep(p: TourProgress): TourProgress {
  if (p.run !== 'running') return p;
  const id = currentStep(p).id;
  const skipped =
    p.completed.includes(id) || p.skipped.includes(id) ? p.skipped : [...p.skipped, id];
  return advance({ ...p, skipped }, 1);
}

/** Starts again from the first step, keeping the offer answered. */
export function restartTour(p: TourProgress): TourProgress {
  return { ...p, offer: 'accepted', run: 'running', step: 0, seen: {}, completed: [], skipped: [] };
}

export function setSampleWorkspace(p: TourProgress, id: string | null): TourProgress {
  return { ...p, sampleWorkspaceId: id };
}

export function serializeProgress(p: TourProgress): string {
  return JSON.stringify(p);
}

const OFFERS = ['unasked', 'later', 'declined', 'accepted'];
const RUNS = ['idle', 'running', 'paused', 'finished'];

/** Reads what was stored. Anything that is not a progress record gives a fresh one. */
export function parseProgress(text: string | null): TourProgress {
  if (!text) return initialProgress();
  try {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== 'object') return initialProgress();
    const r = raw as Record<string, unknown>;
    const strings = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    const seenRaw = r.seen && typeof r.seen === 'object' ? (r.seen as Record<string, unknown>) : {};
    const seen: Record<string, TourSignal[]> = {};
    for (const [id, list] of Object.entries(seenRaw)) {
      if (Array.isArray(list)) seen[id] = list.filter(isTourSignal);
    }
    const step =
      typeof r.step === 'number' ? Math.min(Math.max(Math.trunc(r.step), 0), STEP_COUNT - 1) : 0;
    return {
      version: 1,
      asks: typeof r.asks === 'number' && r.asks >= 0 ? Math.min(Math.trunc(r.asks), 2) : 0,
      offer: OFFERS.includes(r.offer as string) ? (r.offer as TourProgress['offer']) : 'unasked',
      run: RUNS.includes(r.run as string) ? (r.run as TourProgress['run']) : 'idle',
      step,
      seen,
      completed: strings(r.completed),
      skipped: strings(r.skipped),
      sampleWorkspaceId: typeof r.sampleWorkspaceId === 'string' ? r.sampleWorkspaceId : null,
    };
  } catch {
    return initialProgress();
  }
}

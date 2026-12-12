// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  answerLater,
  answerSkip,
  canResume,
  initialProgress,
  isStepDone,
  launchOffer,
  missingGoals,
  nextStep,
  offerShown,
  parseProgress,
  pauseTour,
  previousStep,
  recordSignal,
  restartTour,
  resumeTour,
  STEP_COUNT,
  serializeProgress,
  skipStep,
  startTour,
} from './progress';
import { TOUR_STEPS } from './tourSteps';

const running = () => startTour(initialProgress(), 'ws-sample');

describe('the offer', () => {
  it('is shown on the first launch of a clean profile', () => {
    expect(launchOffer(initialProgress())).toBe('first');
  });

  it('Skip ends the questions for good', () => {
    const p = answerSkip(offerShown(initialProgress()));
    expect(launchOffer(p)).toBeNull();
    expect(p.offer).toBe('declined');
  });

  it('Remind me later asks once more on the next launch, and then never again', () => {
    let p = answerLater(offerShown(initialProgress()));
    expect(launchOffer(p)).toBe('last');
    p = offerShown(p);
    expect(launchOffer(p)).toBeNull();
    p = answerLater(p);
    expect(p.offer).toBe('declined');
    expect(launchOffer(p)).toBeNull();
  });

  it('counts quitting without an answer as Remind me later, once', () => {
    let p = offerShown(initialProgress());
    expect(launchOffer(p)).toBe('last');
    p = offerShown(p);
    expect(launchOffer(p)).toBeNull();
  });

  it('is not shown to someone who already started the tour, or while it runs', () => {
    expect(launchOffer(running())).toBeNull();
    expect(launchOffer(pauseTour(running()))).toBeNull();
  });
});

describe('running the tour', () => {
  it('starts on the first step with its own workspace', () => {
    const p = running();
    expect(p.run).toBe('running');
    expect(p.step).toBe(0);
    expect(p.sampleWorkspaceId).toBe('ws-sample');
  });

  it('closing keeps the place, and resuming returns to it', () => {
    let p = nextStep(nextStep(running()));
    p = pauseTour(p);
    expect(canResume(p)).toBe(true);
    expect(p.step).toBe(2);
    p = resumeTour(parseProgress(serializeProgress(p)));
    expect(p.run).toBe('running');
    expect(p.step).toBe(2);
  });

  it('detects every goal of every step, only on the step that wants it', () => {
    for (const [index, step] of TOUR_STEPS.entries()) {
      let p = running();
      for (let i = 0; i < index; i++) p = nextStep(p);
      expect(isStepDone(p), step.id).toBe(false);
      for (const goal of step.goals) {
        expect(missingGoals(p).map((g) => g.signal)).toContain(goal.signal);
        p = recordSignal(p, goal.signal);
      }
      expect(isStepDone(p), step.id).toBe(true);
      expect(p.completed, step.id).toContain(step.id);
    }
  });

  it('ignores a signal that the current step does not want, and a paused tour', () => {
    const p = running();
    expect(recordSignal(p, 'backup-made')).toEqual(p);
    expect(recordSignal(pauseTour(p), 'paper-added').seen).toEqual({});
  });

  it('needs every goal of a step with several', () => {
    let p = running();
    for (let i = 0; i < 3; i++) p = nextStep(p);
    expect(TOUR_STEPS[p.step]?.id).toBe('canvas');
    p = recordSignal(p, 'card-added');
    expect(isStepDone(p)).toBe(false);
    p = recordSignal(p, 'paper-on-canvas');
    p = recordSignal(p, 'cards-connected');
    expect(isStepDone(p)).toBe(true);
  });

  it('Back, Next and Skip this step move through the steps and never past the ends', () => {
    let p = previousStep(running());
    expect(p.step).toBe(0);
    p = skipStep(p);
    expect(p.step).toBe(1);
    expect(p.skipped).toEqual(['library']);
    p = previousStep(p);
    expect(p.step).toBe(0);
  });

  it('finishes after the last step', () => {
    let p = running();
    for (let i = 0; i < STEP_COUNT; i++) p = nextStep(p);
    expect(p.run).toBe('finished');
    expect(p.step).toBe(STEP_COUNT - 1);
  });

  it('can be taken again from the start', () => {
    let p = recordSignal(running(), 'paper-added');
    p = restartTour(nextStep(p));
    expect(p.step).toBe(0);
    expect(p.completed).toEqual([]);
    expect(p.run).toBe('running');
  });
});

describe('what is stored', () => {
  it('round-trips', () => {
    const p = recordSignal(running(), 'paper-added');
    expect(parseProgress(serializeProgress(p))).toEqual(p);
  });

  it('starts fresh from anything that is not a progress record', () => {
    for (const bad of [null, '', 'nope', '[]', '42', '{"offer":"x","run":"y","step":99}']) {
      const p = parseProgress(bad);
      expect(p.run === 'idle' || p.run === 'running').toBe(true);
      expect(p.step).toBeLessThan(STEP_COUNT);
    }
    expect(parseProgress('nope')).toEqual(initialProgress());
  });
});

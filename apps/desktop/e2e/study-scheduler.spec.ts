// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import {
  dueAt,
  type Grade,
  MIN_EASE,
  NEW_CARD,
  nextSchedule,
  type Schedule,
} from '../src/lib/studyScheduler';

// Prompt 6.7: the browser mock of study uses a copy of the Rust scheduler. These run the copy
// through the same answers the Rust tests use (study/tests.rs), so the two cannot drift apart.

function run(grades: Grade[]): Schedule[] {
  let schedule = NEW_CARD;
  return grades.map((grade) => {
    schedule = nextSchedule(schedule, grade);
    return schedule;
  });
}

test.describe('Study scheduler (SM-2)', () => {
  test('good answers stretch the interval 1, 6, then by the ease', () => {
    const steps = run([3, 3, 3, 3, 3]);
    expect(steps.map((s) => s.intervalDays)).toEqual([1, 6, 15, 38, 95]);
    expect(steps.every((s) => Math.abs(s.ease - 2.5) < 1e-9)).toBe(true);
  });

  test('easy raises the ease, hard lowers it, and the interval uses the ease from before', () => {
    expect(nextSchedule(NEW_CARD, 4).ease).toBeCloseTo(2.6, 9);
    expect(nextSchedule(NEW_CARD, 2).ease).toBeCloseTo(2.36, 9);
    const twice = run([3, 3])[1] as Schedule;
    const hard = nextSchedule(twice, 2);
    expect(hard.intervalDays).toBe(15);
    expect(hard.ease).toBeCloseTo(2.36, 9);
  });

  test('again starts over, is due now and leaves the ease alone', () => {
    const before = run([4, 4, 4])[2] as Schedule;
    const again = nextSchedule(before, 1);
    expect(again).toEqual({ repetitions: 0, intervalDays: 0, ease: before.ease });
    expect(nextSchedule(again, 3).intervalDays).toBe(1);
    const now = new Date('2026-12-01T09:00:00Z');
    expect(dueAt(now, again).toISOString()).toBe(now.toISOString());
  });

  test('the ease has a floor and the interval a ceiling', () => {
    let schedule = NEW_CARD;
    for (let i = 0; i < 40; i += 1) schedule = nextSchedule(schedule, 2);
    expect(schedule.ease).toBeCloseTo(MIN_EASE, 9);
    let easy = NEW_CARD;
    for (let i = 0; i < 40; i += 1) easy = nextSchedule(easy, 4);
    expect(easy.intervalDays).toBe(3650);
  });

  test('due dates are whole days after the answer', () => {
    const now = new Date('2026-12-01T09:00:00Z');
    expect(dueAt(now, nextSchedule(NEW_CARD, 3)).toISOString()).toBe('2026-12-02T09:00:00.000Z');
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The review scheduler (SM-2) as the browser mock and the unit tests use it. It is a copy of the
 * Rust one in `study/scheduler.rs`, which is the real one: the same four answers, the same
 * intervals. A test runs both against the same answers so they cannot drift apart.
 */

export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_INTERVAL_DAYS = 3650;

export type Grade = 1 | 2 | 3 | 4;

export interface Schedule {
  repetitions: number;
  intervalDays: number;
  ease: number;
}

export const NEW_CARD: Schedule = { repetitions: 0, intervalDays: 0, ease: START_EASE };

/** SM-2's quality score for each answer button. */
const QUALITY: Record<Grade, number> = { 1: 1, 2: 3, 3: 4, 4: 5 };

export function nextSchedule(previous: Schedule, grade: Grade): Schedule {
  if (grade === 1) return { repetitions: 0, intervalDays: 0, ease: previous.ease };
  let interval: number;
  if (previous.repetitions === 0) interval = 1;
  else if (previous.repetitions === 1) interval = 6;
  else {
    interval = Math.min(
      MAX_INTERVAL_DAYS,
      Math.max(1, Math.round(previous.intervalDays * previous.ease)),
    );
  }
  const miss = 5 - QUALITY[grade];
  const ease = Math.max(MIN_EASE, previous.ease + 0.1 - miss * (0.08 + miss * 0.02));
  return { repetitions: previous.repetitions + 1, intervalDays: interval, ease };
}

export function dueAt(answered: Date, schedule: Schedule): Date {
  return new Date(answered.getTime() + schedule.intervalDays * 86_400_000);
}

/** The end of the person's day: cards due by then are "due today". */
export function endOfToday(now: Date = new Date()): Date {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

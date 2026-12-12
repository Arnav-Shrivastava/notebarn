// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { asDateValue, type DateValue } from './model';

/** Date arithmetic on `YYYY-MM-DD` strings. Working on strings avoids time-zone shifts. */
const DAY_MS = 86_400_000;

export function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

function toUtc(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return fromUtc(toUtc(day) + n * DAY_MS);
}

export function diffDays(a: string, b: string): number {
  return Math.round((toUtc(a) - toUtc(b)) / DAY_MS);
}

export function todayDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayOfWeek(day: string): number {
  return new Date(toUtc(day)).getUTCDay();
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function addMonths(day: string, n: number): string {
  const [y, m] = day.split('-').map(Number);
  const total = (y ?? 1970) * 12 + ((m ?? 1) - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

export function monthLabel(day: string): string {
  return new Date(toUtc(day)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function dayLabel(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(toUtc(day)).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });
}

/** The first and last day a date value covers. */
export function spanOf(value: unknown, endValue?: unknown): { start: string; end: string } | null {
  const date = asDateValue(value);
  if (!date) return null;
  const start = dayOf(date.start);
  const endDate = endValue !== undefined ? asDateValue(endValue) : null;
  const endRaw = endDate ? dayOf(endDate.start) : date.end ? dayOf(date.end) : start;
  return { start, end: [start, endRaw].sort().at(-1) ?? start };
}

/** Moves a date value by whole days, keeping its time of day, end date and reminder. */
export function shiftDateValue(value: unknown, days: number): DateValue | null {
  const date = asDateValue(value);
  if (!date) return null;
  const shift = (iso: string) => addDays(dayOf(iso), days) + iso.slice(10);
  return { ...date, start: shift(date.start), end: date.end ? shift(date.end) : null };
}

/** Sets the last day of a date value, keeping the start. Never before the start. */
export function withEndDay(value: unknown, endDay: string): DateValue | null {
  const date = asDateValue(value);
  if (!date) return null;
  const start = dayOf(date.start);
  const end = [start, endDay].sort().at(-1) ?? start;
  return {
    ...date,
    end: end === start && !date.end ? null : end + (date.end ? date.end.slice(10) : ''),
  };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Relative dates in database filters (`@today`, `@week_start`, `@today+7`, ...).
 *
 * The Rust query engine resolves the same tokens (`db/relative_dates.rs`); this copy serves the
 * browser preview and the filter builder, and the two are tested against the same cases.
 * Weeks run Monday to Sunday (ISO 8601). All dates are local `YYYY-MM-DD`.
 */

const DAY_MS = 86_400_000;

function toDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseDay(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

/** The local calendar date of a moment, as `YYYY-MM-DD`. */
export function localDay(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const date = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${date}`;
}

/** Whether a filter value is a relative-date token rather than a fixed date. */
export function isDateToken(text: string): boolean {
  return text.startsWith('@');
}

/**
 * Turns a token into a day. Returns `null` for text that is not a known token, so an
 * unknown `@something` can be reported instead of silently matching nothing.
 */
export function resolveDateToken(text: string, today: string = localDay()): string | null {
  if (!text.startsWith('@')) return null;
  const base = parseDay(today);
  const token = text.slice(1);
  const weekday = (new Date(base).getUTCDay() + 6) % 7; // Monday = 0
  switch (token) {
    case 'today':
      return today;
    case 'yesterday':
      return toDay(base - DAY_MS);
    case 'tomorrow':
      return toDay(base + DAY_MS);
    case 'week_start':
      return toDay(base - weekday * DAY_MS);
    case 'week_end':
      return toDay(base + (6 - weekday) * DAY_MS);
    case 'month_start':
      return `${today.slice(0, 7)}-01`;
    case 'month_end': {
      const d = new Date(base);
      return toDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - DAY_MS);
    }
    default: {
      const match = /^today([+-]\d+)$/.exec(token);
      if (!match) return null;
      const days = Number(match[1]);
      if (Math.abs(days) > 36_500) return null;
      return toDay(base + days * DAY_MS);
    }
  }
}

/** A fixed date passes through; a token becomes today's date; anything else is unchanged. */
export function resolveDateValue(text: string, today?: string): string {
  return resolveDateToken(text, today) ?? text;
}

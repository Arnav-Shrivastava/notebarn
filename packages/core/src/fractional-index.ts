// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Fractional Indexing with Deterministic Total Ordering
 *
 * Generates lexicographically sortable midpoint keys between any two positions.
 * Eliminates re-indexing cascades when inserting or reordering items.
 *
 * Tie-breaking:
 * If two concurrent offline operations generate identical position strings,
 * deterministic total order is preserved by comparing `(orderKey, id)`.
 */

const BASE_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE = BASE_DIGITS.length;
export const START_KEY = 'a0';

function after(prev: string): string {
  if (!prev) return START_KEY;
  const lastChar = prev[prev.length - 1];
  if (!lastChar) return START_KEY;
  const idx = BASE_DIGITS.indexOf(lastChar);
  if (idx >= 0 && idx < BASE - 1) {
    const nextChar = BASE_DIGITS[idx + 1] ?? '0';
    return `${prev.slice(0, -1)}${nextChar}`;
  }
  return `${prev}i`;
}

function before(next: string): string {
  if (!next) return START_KEY;
  const firstChar = next[0];
  if (!firstChar) return START_KEY;
  const idx = BASE_DIGITS.indexOf(firstChar);
  if (idx > 1) {
    const midChar = BASE_DIGITS[Math.floor(idx / 2)] ?? '0';
    return `${midChar}0`;
  }
  return `0${next}`;
}

function between(prev: string, next: string): string {
  let commonPrefix = '';
  let i = 0;
  while (i < prev.length && i < next.length && prev[i] === next[i]) {
    commonPrefix += prev[i];
    i++;
  }

  const prevChar = i < prev.length ? (prev[i] ?? '0') : '0';
  const nextChar = i < next.length ? (next[i] ?? 'z') : 'z';

  const prevIdx = Math.max(0, BASE_DIGITS.indexOf(prevChar));
  const nextIdx = Math.max(0, BASE_DIGITS.indexOf(nextChar));

  if (nextIdx - prevIdx > 1) {
    const midIdx = Math.floor((prevIdx + nextIdx) / 2);
    const midChar = BASE_DIGITS[midIdx] ?? 'i';
    return `${commonPrefix}${midChar}`;
  }

  return `${prev}i`;
}

export const FractionalIndex = {
  /**
   * Generates a key strictly between `prev` and `next`.
   * If `prev` is null, generates a key before `next`.
   * If `next` is null, generates a key after `prev`.
   * If both are null, returns initial START_KEY.
   */
  midpoint(prev?: string | null, next?: string | null): string {
    if (!prev && !next) return START_KEY;
    if (!prev && next) {
      return before(next);
    }
    if (prev && !next) {
      return after(prev);
    }
    if (prev && next) {
      if (prev >= next) {
        return after(prev);
      }
      return between(prev, next);
    }
    return START_KEY;
  },

  /**
   * Compare two items by orderKey and break ties deterministically by ID.
   */
  compare(a: { orderKey: string; id: string }, b: { orderKey: string; id: string }): number {
    if (a.orderKey < b.orderKey) return -1;
    if (a.orderKey > b.orderKey) return 1;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  },
};

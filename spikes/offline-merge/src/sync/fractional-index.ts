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
 * deterministic total order is preserved by comparing `(position, id)`.
 */

const BASE_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE = BASE_DIGITS.length;
const START_KEY = 'a0';

export class FractionalIndex {
  /**
   * Generates a key strictly between `prev` and `next`.
   * If `prev` is null, generates a key before `next`.
   * If `next` is null, generates a key after `prev`.
   * If both are null, returns initial START_KEY.
   */
  public static midpoint(prev: string | null, next: string | null): string {
    if (!prev && !next) return START_KEY;
    if (!prev && next) {
      return FractionalIndex.before(next);
    }
    if (prev && !next) {
      return FractionalIndex.after(prev);
    }
    if (prev && next) {
      if (prev >= next) {
        throw new Error(`FractionalIndex invariant violated: prev (${prev}) >= next (${next})`);
      }
      return FractionalIndex.between(prev, next);
    }
    return START_KEY;
  }

  private static after(prev: string): string {
    const lastChar = prev[prev.length - 1]!;
    const idx = BASE_DIGITS.indexOf(lastChar);
    if (idx < BASE - 1) {
      return prev.slice(0, -1) + BASE_DIGITS[idx + 1];
    }
    return prev + 'i';
  }

  private static before(next: string): string {
    const firstChar = next[0]!;
    const idx = BASE_DIGITS.indexOf(firstChar);
    if (idx > 1) {
      return BASE_DIGITS[Math.floor(idx / 2)] + '0';
    }
    // Prefix with '0'
    return '0' + next;
  }

  private static between(prev: string, next: string): string {
    let commonPrefix = '';
    let i = 0;
    while (i < prev.length && i < next.length && prev[i] === next[i]) {
      commonPrefix += prev[i];
      i++;
    }

    const prevChar = i < prev.length ? prev[i]! : '0';
    const nextChar = i < next.length ? next[i]! : BASE_DIGITS[BASE - 1]!;

    const prevIdx = BASE_DIGITS.indexOf(prevChar);
    const nextIdx = BASE_DIGITS.indexOf(nextChar);

    if (nextIdx - prevIdx > 1) {
      const midIdx = Math.floor((prevIdx + nextIdx) / 2);
      return commonPrefix + BASE_DIGITS[midIdx];
    }

    // Characters are consecutive, append midpoint of remaining suffix
    return prev + 'i';
  }

  /**
   * Compare two items by position and break ties deterministically by ID.
   */
  public static compare(
    a: { position: string; id: string },
    b: { position: string; id: string }
  ): number {
    if (a.position < b.position) return -1;
    if (a.position > b.position) return 1;
    // Tie-break by unique id
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  }
}

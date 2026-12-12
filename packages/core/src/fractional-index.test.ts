// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { FractionalIndex, START_KEY } from './fractional-index';

describe('FractionalIndex', () => {
  it('generates initial start key when both bounds are empty', () => {
    expect(FractionalIndex.midpoint(null, null)).toBe(START_KEY);
    expect(FractionalIndex.midpoint()).toBe(START_KEY);
  });

  it('generates monotonic keys between and around items', () => {
    const k1 = START_KEY; // a0
    const k2 = FractionalIndex.midpoint(k1, null); // after a0 -> a1
    expect(k1 < k2).toBe(true);

    const kMid = FractionalIndex.midpoint(k1, k2); // between a0 and a1 -> a0i
    expect(k1 < kMid).toBe(true);
    expect(kMid < k2).toBe(true);

    const kBefore = FractionalIndex.midpoint(null, k1);
    expect(kBefore < k1).toBe(true);
  });

  it('breaks ties deterministically by unique id', () => {
    const itemA = { orderKey: 'a0', id: 'id-1' };
    const itemB = { orderKey: 'a0', id: 'id-2' };
    expect(FractionalIndex.compare(itemA, itemB)).toBe(-1);
    expect(FractionalIndex.compare(itemB, itemA)).toBe(1);
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Seeded Pseudo-Random Number Generator (Mulberry32) and Operation Generator
 */

import { FractionalIndex } from '../sync/fractional-index.ts';

export class PRNG {
  private s: number;

  constructor(seed: number = 42) {
    this.s = seed >>> 0;
  }

  public next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  public pick<T>(arr: T[]): T {
    const item = arr[this.nextInt(0, arr.length - 1)];
    if (item === undefined) {
      throw new Error('PRNG.pick called on empty array');
    }
    return item;
  }

  public boolean(probability: number = 0.5): boolean {
    return this.next() < probability;
  }
}

export const SAMPLE_TAGS = [
  'Systems',
  'Theory',
  'CRDT',
  'Local-First',
  'Databases',
  'Distributed',
  'Security',
  'Compilers',
];

export const SAMPLE_WORDS = [
  'consensus',
  'replica',
  'vector',
  'conflict',
  'eventual',
  'monotonic',
  'tombstone',
  'idempotent',
  'partition',
  'causal',
  'qubit',
  'fractional',
];

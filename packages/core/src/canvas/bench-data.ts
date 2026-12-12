// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Deterministic canvas benchmark data. `apps/desktop/src-tauri/tests/common/canvas_seed.rs`
 * generates the same items and connectors from the same seed; both sides test the same golden
 * values, so a benchmark in the browser and one in a seeded library measure the same canvas.
 */

export const BENCH_SEED = 20_261_121;
const COLUMNS = 100;
const WORDS = [
  'attention',
  'protein',
  'climate',
  'graph',
  'quantum',
  'survey',
  'language',
  'ocean',
  'memory',
  'signal',
  'theory',
  'evidence',
  'method',
  'sample',
  'model',
  'result',
  'argument',
  'source',
  'review',
  'network',
  'field',
  'measure',
  'claim',
  'data',
];

/** mulberry32: a small seeded generator with the same output in JavaScript and Rust. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BenchItem {
  id: string;
  image: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

export interface BenchConnector {
  id: string;
  from: number;
  to: number;
}

/**
 * `items` cards on a grid with jitter, about a quarter of them images, and `connectors`
 * connectors between nearby cards.
 */
export function generateBenchCanvas(
  seed: number,
  items: number,
  connectors: number,
): { items: BenchItem[]; connectors: BenchConnector[] } {
  const rng = mulberry32(seed);
  const out: BenchItem[] = [];
  for (let i = 0; i < items; i++) {
    const col = i % COLUMNS;
    const row = Math.floor(i / COLUMNS);
    const x = col * 320 + Math.round(rng() * 40);
    const y = row * 260 + Math.round(rng() * 40);
    const image = rng() < 0.25;
    const step = Math.floor(rng() * 5);
    const height = image ? 160 : 100 + step * 20;
    const words = 8 + Math.floor(rng() * 48);
    const text: string[] = [];
    for (let w = 0; w < words; w++) text.push(WORDS[Math.floor(rng() * WORDS.length)] as string);
    out.push({
      id: `bench-${String(i).padStart(5, '0')}`,
      image,
      x,
      y,
      width: 240,
      height,
      text: text.join(' '),
    });
  }
  const span = Math.min(150, Math.max(1, items - 1));
  const links: BenchConnector[] = [];
  if (items >= 2) {
    for (let j = 0; j < connectors; j++) {
      const from = Math.floor(rng() * items);
      let to = (from + 1 + Math.floor(rng() * span)) % items;
      if (to === from) to = (from + 1) % items;
      links.push({ id: `bench-c-${String(j).padStart(5, '0')}`, from, to });
    }
  }
  return { items: out, connectors: links };
}

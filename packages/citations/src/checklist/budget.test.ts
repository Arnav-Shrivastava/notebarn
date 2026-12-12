// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { CheckDocNode } from './document';
import { cite, doc, input, paragraph, reference, text } from './fixtures';
import { runChecklist } from './run';

const WORDS = 10_000;
const CITATIONS = 100;
const BUDGET_MS = 1_000;

/** A 10,000-word page with 100 citations, typed citations here and there, and linked addresses. */
function longDraft() {
  const blocks: CheckDocNode[] = [];
  const perParagraph = WORDS / CITATIONS;
  for (let i = 0; i < CITATIONS; i += 1) {
    const words = Array.from({ length: perParagraph - 4 }, (_, w) =>
      w % 17 === 16 ? 'end. Next' : `word${w}`,
    ).join(' ');
    blocks.push(
      paragraph(
        text(`${words} `),
        cite(`ref-${i}`),
        text(i % 10 === 0 ? ' also (Lind, 2018) and [4].' : ' closes the point here.'),
      ),
    );
  }
  return input({
    pages: [{ pageId: 'long', doc: doc(...blocks) }],
    references: new Map(
      Array.from({ length: CITATIONS }, (_, i) =>
        reference(`ref-${i}`, {
          containerTitle: `Journal of Topic ${i % 40}`,
          doi: `10.5555/${i}`,
          url: `https://example.org/${i}`,
        }),
      ),
    ),
    readingList: {
      state: 'chosen',
      references: Array.from({ length: 200 }, (_, i) => ({ id: `ref-${i}`, title: `T${i}` })),
    },
  });
}

describe('the performance budget', () => {
  it(`checks ${WORDS} words and ${CITATIONS} citations in under ${BUDGET_MS} ms`, () => {
    const draft = longDraft();
    const times: number[] = [];
    let report = runChecklist(draft);
    for (let i = 0; i < 5; i += 1) {
      const started = performance.now();
      report = runChecklist(draft);
      times.push(performance.now() - started);
    }
    const worst = Math.max(...times);
    console.info(`checklist: ${times.map((t) => t.toFixed(1)).join(', ')} ms`);
    expect(report.citations).toBe(CITATIONS);
    expect(report.checks[1]?.items).toHaveLength(100);
    expect(worst).toBeLessThan(BUDGET_MS);
  });
});

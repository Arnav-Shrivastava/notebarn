// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { findTypedCitations } from './typedCitations';

const found = (text: string) => findTypedCitations(text).map((f) => [f.kind, f.match]);

describe('typed citations that are found', () => {
  it.each([
    ['It works (Okafor, 2020).', 'author_year', '(Okafor, 2020)'],
    ['It works (Okafor et al., 2020).', 'author_year', '(Okafor et al., 2020)'],
    ['It works (Okafor et al. 2020).', 'author_year', '(Okafor et al. 2020)'],
    ['It works (Okafor & Lind, 2020a).', 'author_year', '(Okafor & Lind, 2020a)'],
    ['It works (Okafor and Lind 2020).', 'author_year', '(Okafor and Lind 2020)'],
    ['As shown (see van der Berg, 1999, p. 14).', 'author_year', '(see van der Berg, 1999, p. 14)'],
    ['Twice (Okafor, 2020; Lind, 2018).', 'author_year', '(Okafor, 2020; Lind, 2018)'],
    ['Both years (Okafor, 2019, 2020).', 'author_year', '(Okafor, 2019, 2020)'],
    ['Shown before [3].', 'numeric', '[3]'],
    ['Shown before [3, 4].', 'numeric', '[3, 4]'],
    ['Shown before [3-5].', 'numeric', '[3-5]'],
    ['Shown before [3–5, 9].', 'numeric', '[3–5, 9]'],
    ['Shown before. [12]', 'numeric', '[12]'],
    ['This is new [citation needed].', 'placeholder', '[citation needed]'],
    ['This is new [cite].', 'placeholder', '[cite]'],
    ['This is new, TODO cite', 'placeholder', 'TODO cite'],
    ['This is new, todo: cite', 'placeholder', 'todo: cite'],
  ])('%s', (text, kind, match) => {
    expect(found(text)).toEqual([[kind, match]]);
  });

  it('gives the position of each match, in order', () => {
    const text = 'One [2], two (Lind, 2018) and [cite].';
    expect(findTypedCitations(text).map((f) => text.slice(f.start, f.start + f.length))).toEqual([
      '[2]',
      '(Lind, 2018)',
      '[cite]',
    ]);
  });
});

describe('ordinary writing that is left alone', () => {
  it.each([
    // Years in other contexts
    'The survey ran again (in 2020).',
    'It opened (2020) and closed.',
    'The first wave (March, 2020) was small.',
    'The study (Spring, 2019) was repeated.',
    'See the plot (Figure 3, 2020).',
    'Results are listed (Table, 2020).',
    'It ran on (Windows 2000) machines.',
    'The city (Vienna 1900) and its salons.',
    'The range (2010-2020) matters.',
    'Funded (since 2018) by the council.',
    // Numbers that are not sources
    'The value x[3] is returned.',
    'Take matrix[1][2] from it.',
    'The interval [0, 1] is closed.',
    'Sorted as [5-3] by mistake.',
    'The year [2020] was added by the editor.',
    'A link [3](https://example.org) in Markdown.',
    // Footnote marks and labels
    'A footnote mark[^1] stays.',
    'A note [^2] here.',
    '[1] A. Okafor, A title, 2020.',
    '  [12] B. Lind, Another title.',
    // Brackets with words
    'He said it [sic] and left.',
    'They [the authors] agree.',
    'We cite this often.',
    // A limit, not a goal: an organisation written out in full reads like any other words.
    'A body (World Health Organization, 2021).',
  ])('%s', (text) => {
    expect(found(text)).toEqual([]);
  });
});

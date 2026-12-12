// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Page documents and references for the checklist tests. Invented, not from any real library. */

import type { CheckDocNode } from './document';
import type { ChecklistInput, ChecklistReference } from './run';

export const text = (value: string): CheckDocNode => ({ type: 'text', text: value });

export const cite = (referenceId: string, fallbackLabel = referenceId): CheckDocNode => ({
  type: 'citation',
  attrs: { referenceId, fallbackLabel },
});

export const paragraph = (...content: CheckDocNode[]): CheckDocNode => ({
  type: 'paragraph',
  content,
});

export const doc = (...content: CheckDocNode[]): CheckDocNode => ({ type: 'doc', content });

export function reference(
  id: string,
  extra: Partial<ChecklistReference['source']> & { date?: string } = {},
): [string, ChecklistReference] {
  const { date = '2020', ...source } = extra;
  return [
    id,
    {
      date,
      workId: id,
      checkState: 'verified',
      retracted: false,
      source: {
        id,
        itemType: 'journalArticle',
        title: `Title of ${id}`,
        authors: [{ family: 'Okafor', given: 'Ada' }],
        year: '2020',
        containerTitle: 'Journal of Example Studies',
        volume: '3',
        pages: '1-9',
        ...source,
      },
    },
  ];
}

export function input(overrides: Partial<ChecklistInput>): ChecklistInput {
  return {
    style: 'apa',
    pages: [],
    references: new Map(),
    duplicates: [],
    readingList: { state: 'none' },
    linkResults: [],
    ...overrides,
  };
}

/** A draft with each of the known problems the checklist has to find. */
export function problemDraft(): ChecklistInput {
  return input({
    pages: [
      {
        pageId: 'page-1',
        doc: doc(
          { type: 'heading', attrs: { level: 1 }, content: [text('Draft')] },
          paragraph(text('The first claim holds '), cite('deleted', 'Gone, 2001'), text('.')),
          paragraph(text('A second claim (Lind, 2018). A third claim [3].')),
          paragraph(text('A fourth claim [citation needed].')),
          paragraph(text('Cited properly '), cite('dead-doi'), text(' and '), cite('no-year')),
          { type: 'bibliographyBlock' },
        ),
      },
    ],
    references: new Map([
      reference('dead-doi', { doi: '10.5555/does-not-exist' }),
      reference('no-year', { year: null, date: '' }),
    ]),
    readingList: {
      state: 'chosen',
      references: [
        { id: 'dead-doi', title: 'Title of dead-doi' },
        { id: 'unused-1', title: 'An unread paper' },
        { id: 'unused-2', title: 'Another unread paper' },
      ],
    },
    linkResults: [
      {
        target: '10.5555/does-not-exist',
        kind: 'doi',
        status: 'not_found',
        httpStatus: 404,
        finalUrl: null,
      },
    ],
  });
}

/** A draft with nothing wrong in it, using the same checks. */
export function cleanDraft(): ChecklistInput {
  return input({
    pages: [
      {
        pageId: 'page-1',
        doc: doc(
          paragraph(
            text('A claim that holds '),
            cite('one'),
            text('. In 2020 (see Table 2) it did.'),
          ),
          paragraph(text('Another '), cite('two'), text(' on the interval [0, 1].')),
          { type: 'codeBlock', content: [text('rows[3] = rows [4]; // (Lind, 2018)')] },
          paragraph({ type: 'text', text: 'see [3]', marks: [{ type: 'code' }] }),
          { type: 'quoteBlock', attrs: { quote: 'Quoted from a source [7].' } },
          { type: 'bibliographyBlock' },
        ),
      },
    ],
    references: new Map([
      reference('one', { doi: '10.5555/fine-1' }),
      reference('two', { doi: '10.5555/fine-2' }),
    ]),
    readingList: {
      state: 'chosen',
      references: [
        { id: 'one', title: 'Title of one' },
        { id: 'two', title: 'Title of two' },
      ],
    },
    linkResults: ['10.5555/fine-1', '10.5555/fine-2'].map((target) => ({
      target,
      kind: 'doi' as const,
      status: 'ok' as const,
      httpStatus: 200,
      finalUrl: null,
    })),
  });
}

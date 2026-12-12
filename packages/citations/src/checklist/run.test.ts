// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { OBJECT, readPageContent } from './document';
import { cite, cleanDraft, doc, input, paragraph, problemDraft, reference, text } from './fixtures';
import { dateForm, journalForms, sameJournal } from './forms';
import {
  type CheckId,
  type ChecklistReport,
  citedReferenceIds,
  linkTargets,
  runChecklist,
} from './run';

const check = (report: ChecklistReport, id: CheckId) => {
  const found = report.checks.find((c) => c.check === id);
  if (!found) throw new Error(`no check ${id}`);
  return found;
};
const codes = (report: ChecklistReport, id: CheckId) => check(report, id).items.map((i) => i.code);

describe('a draft with known problems', () => {
  const report = runChecklist(problemDraft());

  it('runs seven checks and skips none', () => {
    expect(report.checks.map((c) => c.check)).toEqual([
      'missing_citations',
      'unused_references',
      'duplicate_entries',
      'reference_status',
      'inconsistent_styles',
      'missing_fields',
      'dead_links',
    ]);
    expect(report.checks.every((c) => c.skipped === null)).toBe(true);
    expect(report.citations).toBe(3);
    expect(report.references).toBe(2);
    expect(report.style).toBe('apa');
  });

  it('lists the deleted source and the three typed citations with their sentences', () => {
    const items = check(report, 'missing_citations').items;
    expect(items.map((i) => [i.code, i.detail[0], i.text])).toEqual([
      ['source_gone', 'Gone, 2001', 'The first claim holds (Gone, 2001).'],
      ['typed_citation', '(Lind, 2018)', 'A second claim (Lind, 2018).'],
      ['typed_citation', '[3]', 'A third claim [3].'],
      ['placeholder', '[citation needed]', 'A fourth claim [citation needed].'],
    ]);
  });

  it('lists the two unused reading-list items', () => {
    expect(check(report, 'unused_references').items.map((i) => i.referenceId)).toEqual([
      'unused-1',
      'unused-2',
    ]);
  });

  it('says the styles are mixed', () => {
    expect(codes(report, 'inconsistent_styles')).toEqual(['mixed_typed_styles', 'typed_and_chips']);
  });

  it('lists the reference with no year', () => {
    const [item, ...rest] = check(report, 'missing_fields').items;
    expect(rest).toEqual([]);
    expect(item?.referenceId).toBe('no-year');
    expect(item?.fields).toEqual(['year']);
  });

  it('lists the dead DOI', () => {
    const items = check(report, 'dead_links').items;
    expect(items.map((i) => [i.code, i.referenceId, i.detail[1]])).toEqual([
      ['link_not_found', 'dead-doi', '10.5555/does-not-exist'],
    ]);
  });
});

describe('a clean draft', () => {
  it('has no items at all and still says what it checked', () => {
    const report = runChecklist(cleanDraft());
    expect(report.checks.flatMap((c) => c.items)).toEqual([]);
    expect(report.checks.every((c) => c.skipped === null)).toBe(true);
    expect([report.citations, report.references]).toEqual([2, 2]);
    expect(report.unchecked).toEqual({ dois: 0, addresses: 0 });
  });
});

describe('checks that cannot run', () => {
  it('skips unused references with no reading list, and with one that was deleted', () => {
    const draft = cleanDraft();
    const none = runChecklist({ ...draft, readingList: { state: 'none' } });
    expect(check(none, 'unused_references').skipped).toBe('no_reading_list');
    const gone = runChecklist({ ...draft, readingList: { state: 'gone' } });
    expect(check(gone, 'unused_references').skipped).toBe('reading_list_gone');
  });

  it('never infers a reading list from the references it was given', () => {
    const report = runChecklist(input({ references: new Map([reference('loose')]) }));
    expect(check(report, 'unused_references').items).toEqual([]);
  });

  it('says the links were not checked until they have been', () => {
    const report = runChecklist({ ...cleanDraft(), linkResults: [] });
    expect(check(report, 'dead_links').skipped).toBe('links_not_run');
    expect(report.unchecked).toEqual({ dois: 2, addresses: 0 });
  });
});

describe('where the document is', () => {
  it('covers every page it is given and records where each item is', () => {
    const report = runChecklist(
      input({
        pages: [
          { pageId: 'parent', doc: doc(paragraph(text('Fine.'))) },
          {
            pageId: 'child',
            doc: doc(paragraph(text('Same line [2].')), paragraph(text('Same line [2].'))),
          },
        ],
      }),
    );
    const items = check(report, 'missing_citations').items;
    expect(items.map((i) => [i.pageId, i.location?.blockOccurrence, i.location?.offset])).toEqual([
      ['child', 0, 10],
      ['child', 1, 10],
    ]);
  });

  it('keeps one character for each inline object, so positions match the editor', () => {
    const content = readPageContent(
      'p',
      doc(paragraph(cite('a', 'A'), text(' then '), cite('b', 'B'), text(' [4]'))),
    );
    const location = content.typed[0]?.location;
    expect(location?.blockText).toBe(`${OBJECT} then ${OBJECT} [4]`);
    expect(location?.blockText.slice(location.offset, location.offset + location.length)).toBe(
      '[4]',
    );
    expect(content.chips.map((c) => c.location?.offset)).toEqual([0, 7]);
  });

  it('looks inside lists, tables and footnotes, and not inside code or quoted sources', () => {
    const content = readPageContent(
      'p',
      doc(
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [paragraph(text('Item (Lind, 2018)'))] }],
        },
        paragraph(text('Noted'), { type: 'footnoteRef', attrs: { text: 'See (Okafor, 2019).' } }),
        { type: 'codeBlock', content: [text('a (Lind, 2018)')] },
        { type: 'quoteBlock', attrs: { quote: 'As [3] showed.' } },
      ),
    );
    expect(content.typed.map((t) => t.match)).toEqual(['(Lind, 2018)', '(Okafor, 2019)']);
  });

  it('knows the references a document cites', () => {
    expect(citedReferenceIds(problemDraft().pages)).toEqual(['deleted', 'dead-doi', 'no-year']);
  });
});

describe('journal names and dates', () => {
  it('matches full, abbreviated and differently cased names', () => {
    expect(sameJournal('Journal of Biological Chemistry', 'J. Biol. Chem.')).toBe(true);
    expect(sameJournal('Journal of Biological Chemistry', 'J Biol Chem')).toBe(true);
    expect(sameJournal('Physical Review A', 'Phys. Rev. A')).toBe(true);
    expect(sameJournal('Nature', 'nature')).toBe(true);
    expect(sameJournal('Science', 'Sci.')).toBe(true);
  });

  it('keeps different journals apart', () => {
    expect(sameJournal('Cell', 'Cells')).toBe(false);
    expect(sameJournal('Nature', 'Nature Physics')).toBe(false);
    expect(sameJournal('Physical Review A', 'Physical Review Applied')).toBe(false);
    expect(sameJournal('Physical Review B', 'Physical Review E')).toBe(false);
    expect(journalForms(['Nature', 'Science', 'Cell'])).toEqual([]);
  });

  it('reports one journal written two ways, naming a reference with the rarer form', () => {
    const report = runChecklist(
      input({
        pages: [{ pageId: 'p', doc: doc(paragraph(cite('a'), cite('b'), cite('c'))) }],
        references: new Map([
          reference('a', { containerTitle: 'Journal of Biological Chemistry' }),
          reference('b', { containerTitle: 'Journal of Biological Chemistry' }),
          reference('c', { containerTitle: 'J. Biol. Chem.' }),
        ]),
      }),
    );
    const [item] = check(report, 'inconsistent_styles').items;
    expect(item?.code).toBe('journal_forms');
    expect(item?.referenceId).toBe('c');
    expect(item?.detail).toEqual(['J. Biol. Chem.', 'Journal of Biological Chemistry']);
  });

  it('reports dates written in different ways, and not a year beside a full date', () => {
    expect(dateForm('2020')).toBeNull();
    expect(dateForm('2020-03-14')).toBe('numbers');
    expect(dateForm('14 March 2020')).toBe('words');
    expect(dateForm('03/14/2020')).toBe('slashes');
    const draft = (second: string) =>
      runChecklist(
        input({
          pages: [{ pageId: 'p', doc: doc(paragraph(cite('a'), cite('b'))) }],
          references: new Map([
            reference('a', { date: '2020-03-14' }),
            reference('b', { date: second }),
          ]),
        }),
      );
    expect(codes(draft('2020'), 'inconsistent_styles')).toEqual([]);
    expect(codes(draft('March 2020'), 'inconsistent_styles')).toEqual(['date_forms']);
  });

  it('flags a bibliography block fixed to another style', () => {
    const report = runChecklist(
      input({
        pages: [{ pageId: 'p', doc: doc({ type: 'bibliographyBlock', attrs: { style: 'ieee' } }) }],
      }),
    );
    expect(codes(report, 'inconsistent_styles')).toEqual(['bibliography_style']);
  });
});

describe('links', () => {
  const linked = input({
    pages: [
      {
        pageId: 'p',
        doc: doc(
          paragraph(cite('a'), text(' and '), {
            type: 'text',
            text: 'a page',
            marks: [{ type: 'link', attrs: { href: 'https://example.org/page' } }],
          }),
          paragraph({
            type: 'text',
            text: 'the paper',
            marks: [{ type: 'link', attrs: { href: 'https://doi.org/10.5555/A1' } }],
          }),
          { type: 'bookmarkBlock', attrs: { url: 'https://example.org/saved', title: 'Saved' } },
          paragraph({
            type: 'text',
            text: 'mail',
            marks: [{ type: 'link', attrs: { href: 'mailto:a@example.org' } }],
          }),
        ),
      },
    ],
    references: new Map([
      reference('a', { doi: '10.5555/a1', url: 'https://publisher.example/a' }),
    ]),
  });

  it('takes DOIs of cited references and web addresses, each once', () => {
    expect(linkTargets(linked).map((t) => [t.kind, t.value])).toEqual([
      ['doi', '10.5555/a1'],
      ['web', 'https://publisher.example/a'],
      ['web', 'https://example.org/page'],
      ['web', 'https://example.org/saved'],
    ]);
  });

  it('keeps web addresses that differ only in case apart, and DOIs together', () => {
    const cased = input({
      pages: [
        {
          pageId: 'p',
          doc: doc(
            paragraph(
              {
                type: 'text',
                text: 'one',
                marks: [{ type: 'link', attrs: { href: 'https://example.org/Files/Paper.pdf' } }],
              },
              {
                type: 'text',
                text: 'two',
                marks: [{ type: 'link', attrs: { href: 'https://example.org/files/paper.pdf' } }],
              },
              {
                type: 'text',
                text: 'three',
                marks: [{ type: 'link', attrs: { href: 'https://doi.org/10.5555/A1' } }],
              },
              {
                type: 'text',
                text: 'four',
                marks: [{ type: 'link', attrs: { href: 'https://doi.org/10.5555/a1' } }],
              },
            ),
          ),
        },
      ],
    });
    expect(linkTargets(cased).map((t) => [t.kind, t.value])).toEqual([
      ['web', 'https://example.org/Files/Paper.pdf'],
      ['web', 'https://example.org/files/paper.pdf'],
      ['doi', '10.5555/A1'],
    ]);
  });

  it('words a refusal, a failure and a move differently from a dead address', () => {
    const result = (value: string, status: 'blocked' | 'error' | 'redirect', finalUrl = '') => ({
      target: value,
      kind: 'web' as const,
      status,
      httpStatus: null,
      finalUrl: finalUrl || null,
    });
    const report = runChecklist({
      ...linked,
      linkResults: [
        result('https://publisher.example/a', 'blocked'),
        result('https://example.org/page', 'error'),
        result('https://example.org/saved', 'redirect', 'https://example.org/new'),
      ],
    });
    expect(codes(report, 'dead_links')).toEqual(['link_blocked', 'link_error', 'link_moved']);
    expect(report.unchecked).toEqual({ dois: 1, addresses: 0 });
  });
});

describe('quotations and merged duplicates', () => {
  it('counts a quoted source as cited', () => {
    const quote = { type: 'quoteBlock', attrs: { referenceId: 'quoted', quote: 'As written.' } };
    const report = runChecklist(
      input({
        pages: [{ pageId: 'page-1', doc: doc(quote) }],
        references: new Map([reference('quoted', { doi: undefined })]),
        readingList: { state: 'chosen', references: [{ id: 'quoted', title: 'Quoted' }] },
      }),
    );
    expect(check(report, 'unused_references').items).toEqual([]);
    expect([report.citations, report.references]).toEqual([1, 1]);
  });

  it('lists a merged work once for missing details', () => {
    const [, kept] = reference('kept', { year: null, date: '' });
    const report = runChecklist(
      input({
        pages: [{ pageId: 'page-1', doc: doc(paragraph(cite('kept'), cite('old'))) }],
        references: new Map([
          ['kept', kept],
          ['old', kept],
        ]),
      }),
    );
    expect(check(report, 'missing_fields').items.map((i) => i.referenceId)).toEqual(['kept']);
    expect(report.references).toBe(1);
  });
});

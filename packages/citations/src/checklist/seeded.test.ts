// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The checks over a test library with one of every problem. The data is what the app's database
 * gives for that library: `src-tauri/src/integrity/checklist/tests.rs` writes and guards it.
 */
import { describe, expect, it } from 'vitest';
import type { CheckDocNode } from './document';
import { type CheckId, type CheckState, runChecklist } from './run';
import seeded from './seeded.fixture.json';

const report = runChecklist({
  style: 'apa',
  pages: [{ pageId: 'page-1', doc: seeded.doc as CheckDocNode }],
  references: new Map(
    seeded.data.references.map((r) => [
      r.id,
      {
        date: r.date,
        workId: r.workId,
        checkState: r.checkState as CheckState,
        retracted: r.retracted,
        source: {
          id: r.id,
          itemType: r.itemType,
          title: r.title,
          authors: r.creators,
          year: r.date,
          containerTitle: r.publicationTitle,
          volume: r.volume,
          pages: r.pages,
          doi: r.doi,
        },
      },
    ]),
  ),
  duplicates: seeded.data.duplicates,
  readingList: { state: 'chosen', references: seeded.data.readingList },
  linkResults: [],
});

const found = (check: CheckId) =>
  (report.checks.find((c) => c.check === check)?.items ?? []).map((i) => [
    i.code,
    i.referenceId ?? i.detail[0],
  ]);

describe('the seeded test library', () => {
  it('finds the citations missing from the bibliography', () => {
    expect(found('missing_citations')).toEqual([
      ['source_gone', 'deleted'],
      ['typed_citation', '(Lind, 2018)'],
      ['placeholder', '[citation needed]'],
    ]);
  });

  it('finds the entry that is never cited, and not the one cited through a merge', () => {
    expect(found('unused_references')).toEqual([['unused_reference', 'unread']]);
  });

  it('finds the work saved twice', () => {
    const [item, ...rest] = report.checks.find((c) => c.check === 'duplicate_entries')?.items ?? [];
    expect(rest).toEqual([]);
    expect(item?.code).toBe('duplicate_entry');
    expect(item?.identity).toEqual(['copy-a', 'copy-b']);
    expect(item?.location).not.toBeNull();
  });

  it('finds the retracted, the altered and the not found', () => {
    expect(found('reference_status')).toEqual([
      ['status_retracted', 'retracted'],
      ['status_altered', 'altered'],
      ['status_not_found', 'invented'],
      ['status_not_found', 'unfound'],
    ]);
  });

  it('says how many cited works have not been looked up, and counts a merged work once', () => {
    // retracted, concern, unchecked, copy-a, copy-b and the merged pair.
    expect(report.unverified).toBe(6);
    expect(report.references).toBe(11);
    expect(report.citations).toBe(12);
  });
});

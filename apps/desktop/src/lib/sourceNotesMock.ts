// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  DoajDownloadPlan,
  ImportedJournalList,
  JournalList,
  JournalMatchedBy,
  PublishedLookup,
  SourceNote,
  SourceNoteDetails,
  SourceNoteKind,
  SourceNotes,
} from '@notebarn/core';

/**
 * Source notes in the browser (no Tauri, no network, no real list). A small stand-in for the Rust
 * rules, only so the screens can be tested: a journal is on a list when its name is, a reference
 * of type preprint is a preprint, "Look for a published version" finds one for a title that
 * contains "Published later", and the downloaded "DOAJ" list holds one journal. The Rust tests
 * prove the real rules.
 */

export interface NoteSubject {
  id: string;
  title: string;
  itemType: string;
  venue: string | null;
}

export interface TitleTwin {
  id: string;
  title: string;
}

export interface SourceNotesHost {
  reference(id: string): NoteSubject | null;
  /** Another reference with this DOI. */
  idForDoi(doi: string): string | null;
  otherWithTitle(id: string, title: string): TitleTwin | null;
}

const MOCK_PUBLISHED_DOI = '10.5555/published.1';
const DOAJ_JOURNAL = 'journal of open results';

const key = (name: string) =>
  name
    .toLowerCase()
    .replace(/^the /, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const now = () => new Date().toISOString();

const NO_DETAILS: SourceNoteDetails = {
  listName: null,
  listDate: null,
  listSource: null,
  matchedBy: null,
  server: null,
  because: null,
  publishedDoi: null,
  journalRef: null,
  service: null,
  otherReferenceId: null,
  otherTitle: null,
  matchDetails: null,
  lookedUpFor: null,
};

export function createMockSourceNotes(host: SourceNotesHost) {
  let lists: (JournalList & { names: Set<string> })[] = [];
  const published = new Set<string>();
  const links = new Set<string>();
  const dismissals = new Map<string, string>();
  let nextId = 1;
  const id = (prefix: string) => `${prefix}-${nextId++}`;

  const notesOn = (ref: NoteSubject, other: TitleTwin | null): SourceNotes => {
    const referenceId = ref.id;
    const notes: SourceNote[] = [];
    const add = (kind: SourceNoteKind, noteKey: string, details: Partial<SourceNoteDetails>) => {
      const dismissalId = dismissals.get(`${referenceId}|${kind}|${noteKey}`) ?? null;
      const publishedId = details.publishedDoi ? host.idForDoi(details.publishedDoi) : null;
      notes.push({
        kind,
        key: noteKey,
        details: { ...NO_DETAILS, ...details },
        foundAt: now(),
        dismissed: dismissalId !== null,
        dismissalId,
        publishedReferenceId: publishedId,
        linked: publishedId !== null && links.has(`${referenceId}|${publishedId}`),
      });
    };
    const isPreprint = ref.itemType === 'preprint';
    const matched: JournalMatchedBy = 'name';
    const venue = key(ref.venue ?? '');
    for (const list of lists.filter((l) => venue && l.names.has(venue))) {
      add(
        list.kind === 'doaj' ? 'doaj' : 'imported_list',
        list.kind === 'doaj' ? 'doaj' : key(list.name),
        {
          listName: list.name,
          listDate: list.listDate,
          listSource: list.sourceUrl || null,
          matchedBy: matched,
        },
      );
    }
    if (isPreprint) add('preprint', '', { because: 'itemType' });
    if (published.has(referenceId)) {
      add('published_version', MOCK_PUBLISHED_DOI, {
        publishedDoi: MOCK_PUBLISHED_DOI,
        service: 'Crossref',
      });
    }
    if (other) {
      add('duplicate', other.id, {
        otherReferenceId: other.id,
        otherTitle: other.title,
        matchDetails: 'Identical title',
      });
    }
    return { referenceId, notes, isPreprint };
  };

  const view = (referenceId: string): SourceNotes => {
    const ref = host.reference(referenceId);
    if (!ref) return { referenceId, notes: [], isPreprint: false };
    return notesOn(ref, host.otherWithTitle(referenceId, ref.title));
  };

  const save = (list: Omit<JournalList, 'id' | 'addedAt'>, names: string[]): JournalList => {
    const saved = { ...list, id: id('list'), addedAt: now() };
    lists = [...lists, { ...saved, names: new Set(names.map(key)) }];
    return saved;
  };

  const withoutNames = ({ names: _names, ...list }: (typeof lists)[number]): JournalList => list;

  return {
    view,
    /**
     * For a row of a list. The caller passes what it already holds, so a library of 20,000 is not
     * searched once per row.
     */
    hasNotes: (ref: NoteSubject, other: TitleTwin | null): string | null =>
      notesOn(ref, other).notes.some((n) => !n.dismissed) ? 'has_notes' : null,
    lists: (): JournalList[] => lists.map(withoutNames),
    planDoaj: (): DoajDownloadPlan => ({
      host: 'doaj.org',
      fileHost: 'doaj-live-journal-csv.s3.amazonaws.com',
      sizeBytes: 26_097_161,
    }),
    downloadDoaj: (): JournalList => {
      lists = lists.filter((l) => l.kind !== 'doaj');
      return save(
        {
          kind: 'doaj',
          name: 'DOAJ journal list',
          sourceUrl: 'https://doaj.org/csv',
          listDate: '2026-11-07',
          rowCount: 1,
          rowsWithIssn: 1,
        },
        [DOAJ_JOURNAL],
      );
    },
    importList: (input: {
      name: string;
      sourceUrl: string;
      listDate: string;
      content: string;
    }): ImportedJournalList => {
      if (lists.some((l) => key(l.name) === key(input.name))) {
        throw new Error(
          'You already have a list with this name. Remove it first, or use another name.',
        );
      }
      const lines = input.content
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        throw new Error('No journal names or ISSNs were found in that file.');
      }
      const list = save(
        {
          kind: 'imported',
          name: input.name.trim(),
          sourceUrl: input.sourceUrl.trim(),
          listDate: input.listDate,
          rowCount: lines.length,
          rowsWithIssn: lines.filter((l) => /\d{4}-?\d{3}[\dXx]/.test(l)).length,
        },
        lines,
      );
      return { list, skipped: 0 };
    },
    removeList: (listId: string): void => {
      lists = lists.filter((l) => l.id !== listId);
    },
    lookForPublished: (referenceId: string): PublishedLookup => {
      const found = /published later/i.test(host.reference(referenceId)?.title ?? '');
      if (found) published.add(referenceId);
      return { found, asked: [{ service: 'Crossref', answer: found ? 'found' : 'nothing' }] };
    },
    link: (preprintId: string, publishedId: string): void => {
      links.add(`${preprintId}|${publishedId}`);
    },
    unlink: (preprintId: string, publishedId: string): void => {
      links.delete(`${preprintId}|${publishedId}`);
    },
    dismiss: (referenceId: string, kind: SourceNoteKind, noteKey: string): string => {
      const dismissalId = id('source-dismissal');
      dismissals.set(`${referenceId}|${kind}|${noteKey}`, dismissalId);
      return dismissalId;
    },
    /** Returns whether the id was one of these dismissals. */
    undoDismissal: (dismissalId: string): boolean => {
      for (const [k, v] of dismissals) {
        if (v === dismissalId) return dismissals.delete(k);
      }
      return false;
    },
  };
}

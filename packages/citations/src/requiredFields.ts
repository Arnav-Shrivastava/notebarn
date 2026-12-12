// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Which fields of a reference each style needs in its bibliography entry.
 *
 * A stop-gap for the pre-submission checklist: Phase 8 replaces the formatter and this table with
 * CSL. `required` means the entry cannot be written properly without the field, so the checklist
 * lists a reference that lacks it. `recommended` means the style includes it when it exists; the
 * checklist does not list it, because many works have no issue number, page range or DOI.
 *
 * Sources of the rules (each list below names its own):
 * - APA: Publication Manual of the American Psychological Association, 7th edition, chapter 9
 *   (reference list) and chapter 10 (reference examples).
 * - IEEE: IEEE Reference Guide, the section for each kind of source.
 * - Chicago: The Chicago Manual of Style, 17th edition, chapters 14 and 15 (author-date).
 * - Nature: Nature's formatting guide for authors, "References".
 *
 * These were written from knowledge of those manuals. Their text was NOT re-read (2026-12-09): the
 * public pages were empty to an automatic reader or behind a sign-in. The same day the table was
 * compared with library guides that quote the manuals, which agree with it on APA (the section
 * numbers below, 10.1 to 10.8 and 10.16), on the elements of a Chicago author-date, IEEE and Nature
 * journal article, and on a Nature book needing its publisher. That is a second-hand check, not the
 * manuals. Treat an entry as a reminder to look, not as the manual's own words.
 *
 * Two places where a style is looser than "required" says, so the checklist can flag a reference
 * that is fine: APA allows "n.d." for a missing date and a title in place of a missing author, and
 * IEEE and Nature journals that number articles instead of paging them have no page range to find.
 */

import type { CitationSource, CitationStyleId } from './formatter';

export type RequiredFieldId =
  | 'authors'
  | 'year'
  | 'title'
  | 'containerTitle'
  | 'volume'
  | 'issue'
  | 'pages'
  | 'publisher'
  | 'repository'
  | 'doi'
  | 'url';

export type FieldLevel = 'required' | 'recommended';

export interface FieldRule {
  field: RequiredFieldId;
  level: FieldLevel;
}

/** The item types with rules. A reference of another type is not checked. */
export const CHECKED_ITEM_TYPES = [
  'journalArticle',
  'book',
  'bookChapter',
  'conferencePaper',
  'preprint',
  'thesis',
  'report',
  'webpage',
] as const;

export type CheckedItemType = (typeof CHECKED_ITEM_TYPES)[number];

type Row = { required: RequiredFieldId[]; recommended: RequiredFieldId[] };

const row = (required: RequiredFieldId[], recommended: RequiredFieldId[] = []): Row => ({
  required,
  recommended,
});

// APA 7th: Publication Manual ch. 9 (elements: author, date, title, source) and ch. 10.
const APA: Record<CheckedItemType, Row> = {
  // 10.1 Periodicals
  journalArticle: row(
    ['authors', 'year', 'title', 'containerTitle'],
    ['volume', 'issue', 'pages', 'doi'],
  ),
  // 10.2 Books and reference works
  book: row(['authors', 'year', 'title', 'publisher'], ['doi']),
  // 10.3 Edited book chapters
  bookChapter: row(['authors', 'year', 'title', 'containerTitle', 'publisher'], ['pages', 'doi']),
  // 10.5 Conference sessions and presentations
  conferencePaper: row(['authors', 'year', 'title', 'containerTitle'], ['pages', 'doi']),
  // 10.8 Unpublished and informally published works
  preprint: row(['authors', 'year', 'title', 'repository'], ['doi', 'url']),
  // 10.6 Dissertations and theses
  thesis: row(['authors', 'year', 'title', 'publisher'], ['url']),
  // 10.4 Reports and gray literature
  report: row(['authors', 'year', 'title', 'publisher'], ['doi', 'url']),
  // 10.16 Webpages and websites ("n.d." and a title in the author's place are allowed)
  webpage: row(['title', 'url'], ['authors', 'year']),
};

// IEEE Reference Guide: the section for each kind of source.
const IEEE: Record<CheckedItemType, Row> = {
  // "Periodicals"
  journalArticle: row(
    ['authors', 'title', 'containerTitle', 'volume', 'pages', 'year'],
    ['issue', 'doi'],
  ),
  // "Books"
  book: row(['authors', 'title', 'publisher', 'year'], ['doi']),
  // "Books" (chapter in a book)
  bookChapter: row(['authors', 'title', 'containerTitle', 'publisher', 'year'], ['pages', 'doi']),
  // "Conference Proceedings"
  conferencePaper: row(['authors', 'title', 'containerTitle', 'year'], ['pages', 'doi']),
  // "Preprints"
  preprint: row(['authors', 'title', 'repository', 'year'], ['doi', 'url']),
  // "Theses and Dissertations"
  thesis: row(['authors', 'title', 'publisher', 'year'], ['url']),
  // "Reports"
  report: row(['authors', 'title', 'publisher', 'year'], ['doi', 'url']),
  // "Websites"
  webpage: row(['title', 'url'], ['authors', 'year']),
};

// The Chicago Manual of Style 17th ed., ch. 15 (author-date), with the examples of ch. 14. No
// paragraph numbers are given: they were not confirmed.
const CHICAGO: Record<CheckedItemType, Row> = {
  // Journal articles
  journalArticle: row(
    ['authors', 'year', 'title', 'containerTitle', 'volume'],
    ['issue', 'pages', 'doi'],
  ),
  // Books
  book: row(['authors', 'year', 'title', 'publisher'], ['doi', 'url']),
  // Chapters and other parts of a book
  bookChapter: row(['authors', 'year', 'title', 'containerTitle', 'publisher'], ['pages', 'doi']),
  // Papers in proceedings
  conferencePaper: row(['authors', 'year', 'title', 'containerTitle'], ['pages', 'doi']),
  // Preprints
  preprint: row(['authors', 'year', 'title', 'repository'], ['doi', 'url']),
  // Theses and dissertations
  thesis: row(['authors', 'year', 'title', 'publisher'], ['url']),
  // Reports
  report: row(['authors', 'year', 'title', 'publisher'], ['doi', 'url']),
  // Website content
  webpage: row(['title', 'url'], ['authors', 'year']),
};

// Nature formatting guide, "References". It describes journal articles, books and online sources;
// the other types below follow the nearest of those.
const NATURE: Record<CheckedItemType, Row> = {
  journalArticle: row(
    ['authors', 'title', 'containerTitle', 'volume', 'pages', 'year'],
    ['issue', 'doi'],
  ),
  book: row(['authors', 'title', 'publisher', 'year']),
  bookChapter: row(['authors', 'title', 'containerTitle', 'publisher', 'year'], ['pages']),
  conferencePaper: row(['authors', 'title', 'containerTitle', 'year'], ['pages', 'doi']),
  preprint: row(['authors', 'title', 'repository', 'year'], ['doi', 'url']),
  thesis: row(['authors', 'title', 'publisher', 'year'], ['url']),
  report: row(['authors', 'title', 'publisher', 'year'], ['url']),
  webpage: row(['title', 'url'], ['authors', 'year']),
};

const TABLE: Record<CitationStyleId, Record<CheckedItemType, Row>> = {
  apa: APA,
  ieee: IEEE,
  chicago: CHICAGO,
  nature: NATURE,
};

function isCheckedItemType(value: string): value is CheckedItemType {
  return (CHECKED_ITEM_TYPES as readonly string[]).includes(value);
}

/** The fields of one style and item type, or `null` when there are no rules for that type. */
export function requiredFields(style: CitationStyleId, itemType: string): FieldRule[] | null {
  if (!isCheckedItemType(itemType)) return null;
  const rules = TABLE[style][itemType];
  return [
    ...rules.required.map((field) => ({ field, level: 'required' as const })),
    ...rules.recommended.map((field) => ({ field, level: 'recommended' as const })),
  ];
}

const filled = (value: string | null | undefined) => Boolean(value?.trim());

function has(source: CitationSource, field: RequiredFieldId): boolean {
  switch (field) {
    case 'authors':
      return source.authors.some((a) => filled(a.family) || filled(a.literal) || filled(a.given));
    // A preprint's repository can be written as its container or publisher, or follows from an
    // arXiv identifier.
    case 'repository':
      return filled(source.containerTitle) || filled(source.publisher) || filled(source.arxivId);
    default:
      return filled(source[field]);
  }
}

/** The required fields the reference does not have. Empty for a type with no rules. */
export function missingFields(source: CitationSource, style: CitationStyleId): RequiredFieldId[] {
  return (requiredFields(style, source.itemType ?? '') ?? [])
    .filter((rule) => rule.level === 'required' && !has(source, rule.field))
    .map((rule) => rule.field);
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Every pattern the checklist treats as a citation that was typed by hand, in one place.
 *
 * A match is a "maybe": the text looks like a citation, and only the writer knows whether it is one.
 * The patterns lean towards missing a rare form rather than flagging ordinary writing; what they
 * leave alone is listed in docs/integrity.md and tested in typedCitations.test.ts.
 *
 * Not matched on purpose: "Smith (2020)" in running text, and author-year without a comma unless it
 * has "et al." or two authors ("(Windows 2000)" and "(Vienna 1900)" are not citations).
 */

export type TypedCitationKind = 'author_year' | 'numeric' | 'placeholder';

export interface TypedCitation {
  kind: TypedCitationKind;
  start: number;
  length: number;
  match: string;
}

const PLACEHOLDERS: RegExp[] = [
  /\[\s*citations?\s+needed\s*\]/gi,
  /\[\s*cite\s*(?:needed|this)?\s*\]/gi,
  /\bTODO\s*:?\s*cite\b/gi,
];

/** A bracketed number or list of numbers: `[3]`, `[3, 4]`, `[3-5]`. */
const NUMERIC = /\[\s*(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\s*\]/g;

const PARENTHESES = /\(([^()]{3,200})\)/g;

const NAME = "(?:(?:van|von|de|del|der|da|di|le|la)\\s+)*\\p{Lu}[\\p{L}'’.-]*\\p{L}";
const JOINER = '(?:\\s*,\\s*(?:and\\s+|&\\s*)?|\\s+and\\s+|\\s*&\\s*)';
const AUTHORS = `(?<authors>${NAME}(?:${JOINER}${NAME})*)(?<etal>\\s+et\\s+al\\.?)?`;
const YEAR = '(?:1[5-9]|20)\\d{2}[a-z]?';
const LEAD_IN = '(?:(?:see\\s+also|see|cf\\.|e\\.g\\.,?|i\\.e\\.,?)\\s+)?';
const LOCATOR = '(?:\\s*,\\s*(?:pp?\\.\\s*)?\\d+(?:\\s*[-–]\\s*\\d+)?)?';
const AUTHOR_YEAR = new RegExp(
  `^${LEAD_IN}${AUTHORS}(?<comma>\\s*,)?\\s+${YEAR}(?:\\s*,\\s*${YEAR})*${LOCATOR}$`,
  'u',
);

/** Capitalised words that start a bracket with a year in it without being an author. */
const NOT_AN_AUTHOR = new Set(
  [
    'january february march april may june july august september october november december',
    'jan feb mar apr jun jul aug sep sept oct nov dec',
    'spring summer autumn fall winter',
    'monday tuesday wednesday thursday friday saturday sunday',
    'figure fig table section chapter appendix equation eq volume vol phase stage version release',
    'part page line note box step wave round week day year',
    'in since until from after before between during circa around by as on at the and or since',
    'copyright updated accessed retrieved published founded born died est census',
  ]
    .join(' ')
    .split(' '),
);

function isAuthorYearPart(part: string): boolean {
  const found = AUTHOR_YEAR.exec(part.trim());
  const groups = found?.groups;
  if (!groups) return false;
  const authors = groups.authors ?? '';
  const first = authors.split(/[\s,&]+/u)[0]?.toLowerCase() ?? '';
  if (NOT_AN_AUTHOR.has(first.replace(/\.$/, ''))) return false;
  const severalAuthors = /(\s+and\s+|&)/u.test(authors);
  return Boolean(groups.comma) || Boolean(groups.etal) || severalAuthors;
}

/** `[0, 1]` is an interval and `[5-3]` is not a range of sources. */
function isCitationNumberList(inside: string): boolean {
  return inside.split(',').every((part) => {
    const ends = part.split(/[-–]/).map((n) => Number(n.trim()));
    if (ends.some((n) => !Number.isInteger(n) || n < 1)) return false;
    return ends.length === 1 || (ends.length === 2 && (ends[0] ?? 0) < (ends[1] ?? 0));
  });
}

/**
 * The typed citations in the text of one block, in order. A number in brackets at the very start of
 * the block is taken as the label of a hand-written reference list, and one stuck to a word as an
 * index such as `x[3]`.
 */
export function findTypedCitations(text: string): TypedCitation[] {
  const found: TypedCitation[] = [];
  const add = (kind: TypedCitationKind, start: number, match: string) => {
    const overlaps = found.some(
      (f) => start < f.start + f.length && f.start < start + match.length,
    );
    if (!overlaps) found.push({ kind, start, length: match.length, match });
  };

  for (const pattern of PLACEHOLDERS) {
    for (const hit of text.matchAll(pattern)) add('placeholder', hit.index, hit[0]);
  }

  for (const hit of text.matchAll(NUMERIC)) {
    const before = text.slice(0, hit.index);
    const previous = before.slice(-1);
    const after = text.slice(hit.index + hit[0].length, hit.index + hit[0].length + 1);
    if (before.trim() === '') continue;
    if (/[\p{L}\p{N}_\][]/u.test(previous)) continue;
    if (after === '(' || after === '[') continue;
    if (!isCitationNumberList(hit[1] ?? '')) continue;
    add('numeric', hit.index, hit[0]);
  }

  for (const hit of text.matchAll(PARENTHESES)) {
    const parts = (hit[1] ?? '').split(';');
    if (parts.some(isAuthorYearPart)) add('author_year', hit.index, hit[0]);
  }

  return found.sort((a, b) => a.start - b.start);
}

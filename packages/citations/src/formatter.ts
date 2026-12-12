// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lightweight citation formatting for editor chips and bibliography blocks.
 *
 * This is intentionally a small, dependency-free formatter covering APA 7, IEEE,
 * Chicago (author-date) and Nature. Full CSL processing via citeproc-rs arrives in
 * Phase 8 and will implement the same `CitationFormatter` interface.
 */

export type CitationStyleId = 'apa' | 'ieee' | 'chicago' | 'nature';

export const DEFAULT_CITATION_STYLE: CitationStyleId = 'apa';

export const CITATION_STYLES: ReadonlyArray<{ id: CitationStyleId; label: string }> = [
  { id: 'apa', label: 'APA 7th' },
  { id: 'ieee', label: 'IEEE' },
  { id: 'chicago', label: 'Chicago (author-date)' },
  { id: 'nature', label: 'Nature' },
];

export function isCitationStyleId(value: unknown): value is CitationStyleId {
  return CITATION_STYLES.some((s) => s.id === value);
}

export interface CitationName {
  family?: string | null;
  given?: string | null;
  /** Institutional or single-field names, used verbatim. */
  literal?: string | null;
}

export interface CitationSource {
  id: string;
  /** The kind of work, such as `journalArticle`. The checklist's field rules depend on it. */
  itemType?: string;
  title: string;
  authors: CitationName[];
  /** Four-digit year when known. */
  year: string | null;
  containerTitle?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  publisher?: string | null;
  doi?: string | null;
  url?: string | null;
  arxivId?: string | null;
}

export interface InlineCitationOptions {
  /** Page locator such as "p. 14" or "pp. 14–16". */
  locator?: string | null;
  /** One-based citation number (order of first appearance on the page) for numeric styles. */
  number?: number;
}

export interface FormattedSegment {
  text: string;
  italic?: boolean;
}

export interface CitationFormatter {
  readonly style: CitationStyleId;
  /** Numeric styles number entries in order of first citation; author-date styles sort by author. */
  readonly numeric: boolean;
  formatInline(source: CitationSource, options?: InlineCitationOptions): string;
  formatBibliographyEntry(source: CitationSource, number: number): FormattedSegment[];
}

export function segmentsToText(segments: FormattedSegment[]): string {
  return segments.map((s) => s.text).join('');
}

/** Normalises free text like "14", "p14", "pp 14-16" to "p. 14" / "pp. 14–16". */
export function parseLocator(input: string, requirePrefix = false): string | null {
  const match = input.trim().match(/^(?:(pp?)\.?\s*)?(\d+(?:\s*[-–]\s*\d+)?)$/i);
  if (!match) return null;
  if (requirePrefix && !match[1]) return null;
  const range = (match[2] ?? '').replace(/\s*[-–]\s*/, '–');
  const isRange = range.includes('–');
  const explicitPlural = (match[1] ?? '').toLowerCase() === 'pp';
  return isRange || explicitPlural ? `pp. ${range}` : `p. ${range}`;
}

/** What someone has typed of a page locator so far: nothing, `p`, `pp`, `p.`, `pp.`. */
const LOCATOR_IN_PROGRESS = /^\s*(?:pp?\.?)?\s*$/i;

/**
 * Splits "shannon, p. 14" into the search text and a normalised locator. A bare number after
 * the comma is treated as search text (it is more likely a year than a page). While a locator is
 * still being typed ("shannon,", "shannon, p", "shannon, pp."), the search text stays "shannon",
 * so typing the locator does not change what is searched and the results do not flicker.
 */
export function splitQueryAndLocator(query: string): { text: string; locator: string | null } {
  const commaIndex = query.lastIndexOf(',');
  if (commaIndex === -1) return { text: query.trim(), locator: null };
  if (LOCATOR_IN_PROGRESS.test(query.slice(commaIndex + 1))) {
    return { text: query.slice(0, commaIndex).trim(), locator: null };
  }
  const locator = parseLocator(query.slice(commaIndex + 1), true);
  if (!locator) return { text: query.trim(), locator: null };
  return { text: query.slice(0, commaIndex).trim(), locator };
}

function familyOf(name: CitationName): string {
  return (name.family ?? name.literal ?? '').trim();
}

function initialsOf(given: string | null | undefined, withPeriods: boolean): string {
  const parts = (given ?? '').split(/[\s-]+/).filter(Boolean);
  return parts
    .map((p) => {
      const first = p.charAt(0).toUpperCase();
      return withPeriods ? `${first}.` : first;
    })
    .join(withPeriods ? ' ' : '');
}

function fullGiven(name: CitationName): string {
  return (name.given ?? '').trim();
}

function isLiteral(name: CitationName): boolean {
  return !name.family && !!name.literal;
}

function superscript(n: number): string {
  const map = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  return String(n)
    .split('')
    .map((d) => map.charAt(Number(d)))
    .join('');
}

function enDashPages(pages: string): string {
  return pages.replace(/\s*[-–—]\s*/g, '–');
}

function doiUrl(source: CitationSource): string | null {
  if (source.doi) return `https://doi.org/${source.doi}`;
  return source.url ?? null;
}

function shortTitle(title: string, max = 32): string {
  const trimmed = title.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

function joinWithAnd(parts: string[], conjunction: string, oxford: boolean): string {
  if (parts.length <= 1) return parts[0] ?? '';
  if (parts.length === 2) return `${parts[0]} ${conjunction} ${parts[1]}`;
  const head = parts.slice(0, -1).join(', ');
  return `${head}${oxford ? ',' : ''} ${conjunction} ${parts[parts.length - 1]}`;
}

function inlineAuthors(source: CitationSource, style: 'apa' | 'chicago'): string {
  const families = source.authors.map(familyOf).filter(Boolean);
  if (families.length === 0) return shortTitle(source.title);
  const [first] = families;
  if (style === 'apa') {
    if (families.length === 1) return first ?? '';
    if (families.length === 2) return `${first} & ${families[1]}`;
    return `${first} et al.`;
  }
  if (families.length <= 3) return joinWithAnd(families, 'and', true);
  return `${first} et al.`;
}

function yearOrND(source: CitationSource): string {
  return source.year?.trim() ? source.year.trim() : 'n.d.';
}

class ApaFormatter implements CitationFormatter {
  readonly style = 'apa' as const;
  readonly numeric = false;

  formatInline(source: CitationSource, options: InlineCitationOptions = {}): string {
    const base = `${inlineAuthors(source, 'apa')}, ${yearOrND(source)}`;
    return options.locator ? `${base}, ${options.locator}` : base;
  }

  formatBibliographyEntry(source: CitationSource): FormattedSegment[] {
    const out: FormattedSegment[] = [];
    const names = source.authors.map((a) =>
      isLiteral(a)
        ? familyOf(a)
        : `${familyOf(a)}, ${initialsOf(a.given, true)}`.replace(/, $/, ''),
    );
    let authorText = '';
    if (names.length === 0) {
      authorText = '';
    } else if (names.length <= 20) {
      authorText = joinWithAnd(names, '&', true);
    } else {
      authorText = `${names.slice(0, 19).join(', ')}, … ${names[names.length - 1]}`;
    }
    if (authorText) out.push({ text: `${authorText} ` });
    out.push({ text: `(${yearOrND(source)}). ` });
    out.push({ text: `${source.title.replace(/\.$/, '')}. ` });
    if (source.containerTitle) {
      out.push({ text: source.containerTitle, italic: true });
      if (source.volume) {
        out.push({ text: ', ' });
        out.push({ text: source.volume, italic: true });
        if (source.issue) out.push({ text: `(${source.issue})` });
      }
      if (source.pages) out.push({ text: `, ${enDashPages(source.pages)}` });
      out.push({ text: '. ' });
    }
    const link = doiUrl(source);
    if (link) out.push({ text: link });
    return trimTrailing(out);
  }
}

class IeeeFormatter implements CitationFormatter {
  readonly style = 'ieee' as const;
  readonly numeric = true;

  formatInline(_source: CitationSource, options: InlineCitationOptions = {}): string {
    const n = options.number ?? 1;
    return options.locator ? `[${n}, ${options.locator}]` : `[${n}]`;
  }

  formatBibliographyEntry(source: CitationSource, number: number): FormattedSegment[] {
    const out: FormattedSegment[] = [{ text: `[${number}] ` }];
    const names = source.authors.map((a) =>
      isLiteral(a) ? familyOf(a) : `${initialsOf(a.given, true)} ${familyOf(a)}`.trim(),
    );
    const authorText = names.length > 6 ? `${names[0]} et al.` : joinWithAnd(names, 'and', true);
    if (authorText) out.push({ text: `${authorText}, ` });
    out.push({ text: `“${source.title.replace(/\.$/, '')},” ` });
    const tail: string[] = [];
    if (source.volume) tail.push(`vol. ${source.volume}`);
    if (source.issue) tail.push(`no. ${source.issue}`);
    if (source.pages) {
      tail.push(`${/[-–—]/.test(source.pages) ? 'pp.' : 'p.'} ${enDashPages(source.pages)}`);
    }
    tail.push(yearOrND(source));
    if (source.doi) tail.push(`doi: ${source.doi}`);
    if (source.containerTitle) {
      out.push({ text: source.containerTitle, italic: true });
      out.push({ text: `, ${tail.join(', ')}.` });
    } else {
      out.push({ text: `${tail.join(', ')}.` });
    }
    return out;
  }
}

class ChicagoFormatter implements CitationFormatter {
  readonly style = 'chicago' as const;
  readonly numeric = false;

  formatInline(source: CitationSource, options: InlineCitationOptions = {}): string {
    const base = `${inlineAuthors(source, 'chicago')} ${yearOrND(source)}`;
    if (!options.locator) return base;
    const page = options.locator.replace(/^pp?\.\s*/, '');
    return `${base}, ${page}`;
  }

  formatBibliographyEntry(source: CitationSource): FormattedSegment[] {
    const out: FormattedSegment[] = [];
    const names = source.authors.map((a, i) => {
      if (isLiteral(a)) return familyOf(a);
      return i === 0
        ? `${familyOf(a)}, ${fullGiven(a)}`.replace(/, $/, '')
        : `${fullGiven(a)} ${familyOf(a)}`.trim();
    });
    let authorText = '';
    if (names.length > 10) authorText = `${names.slice(0, 7).join(', ')}, et al.`;
    else authorText = joinWithAnd(names, 'and', true);
    if (authorText) out.push({ text: `${authorText.replace(/\.$/, '')}. ` });
    out.push({ text: `${yearOrND(source)}. ` });
    out.push({ text: `“${toTitleCase(source.title.replace(/\.$/, ''))}.” ` });
    if (source.containerTitle) {
      out.push({ text: source.containerTitle, italic: true });
      let tail = '';
      if (source.volume) tail += ` ${source.volume}`;
      if (source.issue) tail += ` (${source.issue})`;
      if (source.pages) tail += `: ${enDashPages(source.pages)}`;
      out.push({ text: `${tail}. ` });
    }
    const link = doiUrl(source);
    if (link) out.push({ text: `${link}.` });
    return trimTrailing(out);
  }
}

class NatureFormatter implements CitationFormatter {
  readonly style = 'nature' as const;
  readonly numeric = true;

  formatInline(_source: CitationSource, options: InlineCitationOptions = {}): string {
    return superscript(options.number ?? 1);
  }

  formatBibliographyEntry(source: CitationSource, number: number): FormattedSegment[] {
    const out: FormattedSegment[] = [{ text: `${number}. ` }];
    const names = source.authors.map((a) =>
      isLiteral(a)
        ? familyOf(a)
        : `${familyOf(a)}, ${initialsOf(a.given, true)}`.replace(/, $/, ''),
    );
    let authorText = '';
    if (names.length > 5) authorText = `${names[0]} et al.`;
    else authorText = joinWithAnd(names, '&', false);
    if (authorText) out.push({ text: `${authorText} ` });
    out.push({ text: `${source.title.replace(/\.$/, '')}. ` });
    if (source.containerTitle) {
      out.push({ text: source.containerTitle, italic: true });
      const tail: string[] = [];
      if (source.volume) tail.push(source.volume);
      if (source.pages) tail.push(enDashPages(source.pages));
      out.push({ text: ` ${tail.join(', ')}`.trimEnd() });
    }
    out.push({ text: ` (${yearOrND(source)}).` });
    return out;
  }
}

const SMALL_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'but',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

function toTitleCase(title: string): string {
  return title
    .split(' ')
    .map((word, i) => {
      if (i > 0 && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
      if (/^[A-Z0-9]/.test(word) && word !== word.toLowerCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function trimTrailing(segments: FormattedSegment[]): FormattedSegment[] {
  const last = segments[segments.length - 1];
  if (last && !last.italic) {
    last.text = last.text.trimEnd();
  }
  return segments;
}

const FORMATTERS: Record<CitationStyleId, CitationFormatter> = {
  apa: new ApaFormatter(),
  ieee: new IeeeFormatter(),
  chicago: new ChicagoFormatter(),
  nature: new NatureFormatter(),
};

export function getCitationFormatter(style: CitationStyleId): CitationFormatter {
  return FORMATTERS[style];
}

/** Orders sources for a bibliography according to the style's conventions. */
export function orderForBibliography(
  sources: CitationSource[],
  formatter: CitationFormatter,
): CitationSource[] {
  if (formatter.numeric) return sources.slice();
  return sources.slice().sort((a, b) => {
    const fa = familyOf(a.authors[0] ?? {}) || a.title;
    const fb = familyOf(b.authors[0] ?? {}) || b.title;
    const byAuthor = fa.localeCompare(fb);
    if (byAuthor !== 0) return byAuthor;
    return yearOrND(a).localeCompare(yearOrND(b));
  });
}

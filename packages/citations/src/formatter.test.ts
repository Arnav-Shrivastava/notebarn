// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  type CitationSource,
  getCitationFormatter,
  isCitationStyleId,
  orderForBibliography,
  parseLocator,
  segmentsToText,
  splitQueryAndLocator,
} from './formatter';

const shannon: CitationSource = {
  id: 'ref-shannon',
  title: 'A mathematical theory of communication',
  authors: [{ family: 'Shannon', given: 'Claude E.' }],
  year: '1948',
  containerTitle: 'Bell System Technical Journal',
  volume: '27',
  issue: '3',
  pages: '379-423',
  doi: '10.1002/j.1538-7305.1948.tb01338.x',
};

const shannonWeaver: CitationSource = {
  id: 'ref-sw',
  title: 'The mathematical theory of communication',
  authors: [
    { family: 'Shannon', given: 'Claude E.' },
    { family: 'Weaver', given: 'Warren' },
  ],
  year: '1949',
  publisher: 'University of Illinois Press',
};

const threeAuthors: CitationSource = {
  id: 'ref-three',
  title: 'Fault-tolerant quantum computation with surface codes',
  authors: [
    { family: 'Fowler', given: 'Austin G.' },
    { family: 'Mariantoni', given: 'Matteo' },
    { family: 'Martinis', given: 'John M.' },
  ],
  year: '2012',
  containerTitle: 'Physical Review A',
  volume: '86',
  pages: '032324',
};

describe('inline citations', () => {
  it('formats APA author-year chips', () => {
    const apa = getCitationFormatter('apa');
    expect(apa.formatInline(shannon)).toBe('Shannon, 1948');
    expect(apa.formatInline(shannonWeaver)).toBe('Shannon & Weaver, 1949');
    expect(apa.formatInline(threeAuthors)).toBe('Fowler et al., 2012');
    expect(apa.formatInline(shannon, { locator: 'p. 14' })).toBe('Shannon, 1948, p. 14');
  });

  it('falls back to n.d. and a short title when metadata is missing', () => {
    const apa = getCitationFormatter('apa');
    expect(
      apa.formatInline({ id: 'x', title: 'Untitled working paper', authors: [], year: null }),
    ).toBe('Untitled working paper, n.d.');
  });

  it('formats Chicago author-date chips with a bare page locator', () => {
    const chicago = getCitationFormatter('chicago');
    expect(chicago.formatInline(shannon)).toBe('Shannon 1948');
    expect(chicago.formatInline(shannonWeaver)).toBe('Shannon and Weaver 1949');
    expect(chicago.formatInline(threeAuthors)).toBe('Fowler, Mariantoni, and Martinis 2012');
    expect(chicago.formatInline(shannon, { locator: 'p. 14' })).toBe('Shannon 1948, 14');
  });

  it('formats numeric styles from the supplied citation number', () => {
    expect(getCitationFormatter('ieee').formatInline(shannon, { number: 3 })).toBe('[3]');
    expect(
      getCitationFormatter('ieee').formatInline(shannon, { number: 3, locator: 'p. 14' }),
    ).toBe('[3, p. 14]');
    expect(getCitationFormatter('nature').formatInline(shannon, { number: 12 })).toBe('¹²');
  });
});

describe('bibliography entries', () => {
  it('formats APA 7 with italic container and volume', () => {
    const entry = getCitationFormatter('apa').formatBibliographyEntry(shannon, 1);
    expect(segmentsToText(entry)).toBe(
      'Shannon, C. E. (1948). A mathematical theory of communication. Bell System Technical Journal, 27(3), 379–423. https://doi.org/10.1002/j.1538-7305.1948.tb01338.x',
    );
    expect(entry.filter((s) => s.italic).map((s) => s.text)).toEqual([
      'Bell System Technical Journal',
      '27',
    ]);
  });

  it('formats IEEE with a leading bracket number', () => {
    const entry = getCitationFormatter('ieee').formatBibliographyEntry(shannon, 2);
    expect(segmentsToText(entry)).toBe(
      '[2] C. E. Shannon, “A mathematical theory of communication,” Bell System Technical Journal, vol. 27, no. 3, pp. 379–423, 1948, doi: 10.1002/j.1538-7305.1948.tb01338.x.',
    );
  });

  it('formats Chicago author-date', () => {
    const entry = getCitationFormatter('chicago').formatBibliographyEntry(shannon, 1);
    expect(segmentsToText(entry)).toBe(
      'Shannon, Claude E. 1948. “A Mathematical Theory of Communication.” Bell System Technical Journal 27 (3): 379–423. https://doi.org/10.1002/j.1538-7305.1948.tb01338.x.',
    );
  });

  it('formats Nature with numbered entries', () => {
    const entry = getCitationFormatter('nature').formatBibliographyEntry(threeAuthors, 4);
    expect(segmentsToText(entry)).toBe(
      '4. Fowler, A. G., Mariantoni, M. & Martinis, J. M. Fault-tolerant quantum computation with surface codes. Physical Review A 86, 032324 (2012).',
    );
  });

  it('truncates long author lists per style', () => {
    const many: CitationSource = {
      ...shannon,
      authors: Array.from({ length: 8 }, (_, i) => ({ family: `Author${i}`, given: 'A.' })),
    };
    expect(segmentsToText(getCitationFormatter('ieee').formatBibliographyEntry(many, 1))).toContain(
      'A. Author0 et al.,',
    );
    expect(
      segmentsToText(getCitationFormatter('nature').formatBibliographyEntry(many, 1)),
    ).toContain('Author0, A. et al.');
  });
});

describe('ordering and parsing', () => {
  it('sorts author-date styles alphabetically and keeps numeric styles in citation order', () => {
    const sources = [threeAuthors, shannon];
    expect(orderForBibliography(sources, getCitationFormatter('apa')).map((s) => s.id)).toEqual([
      'ref-three',
      'ref-shannon',
    ]);
    expect(orderForBibliography(sources, getCitationFormatter('ieee')).map((s) => s.id)).toEqual([
      'ref-three',
      'ref-shannon',
    ]);
    expect(
      orderForBibliography([shannon, threeAuthors], getCitationFormatter('apa')).map((s) => s.id),
    ).toEqual(['ref-three', 'ref-shannon']);
  });

  it('normalises locators', () => {
    expect(parseLocator('14')).toBe('p. 14');
    expect(parseLocator('p14')).toBe('p. 14');
    expect(parseLocator('pp. 14-16')).toBe('pp. 14–16');
    expect(parseLocator('chapter 2')).toBeNull();
  });

  it('splits a citation query from its trailing page locator', () => {
    expect(splitQueryAndLocator('shannon, p. 14')).toEqual({ text: 'shannon', locator: 'p. 14' });
    expect(splitQueryAndLocator('shannon, 1948')).toEqual({ text: 'shannon, 1948', locator: null });
    expect(splitQueryAndLocator('surface codes')).toEqual({ text: 'surface codes', locator: null });
    expect(splitQueryAndLocator('smith, john')).toEqual({ text: 'smith, john', locator: null });
  });

  it('keeps the search text steady while a locator is being typed', () => {
    // Typing "shannon, p. 14" one character at a time must not change what is searched, or the
    // results would flicker empty and a quick Enter would find nothing to choose.
    const typed = [
      'shannon,',
      'shannon, ',
      'shannon, p',
      'shannon, p.',
      'shannon, p. ',
      'shannon, pp',
    ];
    for (const partial of typed) {
      expect(splitQueryAndLocator(partial)).toEqual({ text: 'shannon', locator: null });
    }
    expect(splitQueryAndLocator('shannon, p. 1')).toEqual({ text: 'shannon', locator: 'p. 1' });
    expect(splitQueryAndLocator('shannon, p. 14')).toEqual({ text: 'shannon', locator: 'p. 14' });
    // A name that merely starts with p is still searched in full once it is clearly not a page.
    expect(splitQueryAndLocator('smith, pe')).toEqual({ text: 'smith, pe', locator: null });
    expect(splitQueryAndLocator('smith, peter')).toEqual({ text: 'smith, peter', locator: null });
  });

  it('recognises valid style ids', () => {
    expect(isCitationStyleId('apa')).toBe(true);
    expect(isCitationStyleId('mla')).toBe(false);
  });
});

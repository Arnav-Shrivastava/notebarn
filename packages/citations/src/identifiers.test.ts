// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isbn10ToIsbn13, parseIdentifier, validateIsbn10, validateIsbn13 } from './identifiers';

describe('identifiers parser (TypeScript)', () => {
  it('parses DOIs in various URL and raw string forms', () => {
    const cases: ReadonlyArray<[string, string]> = [
      ['10.1038/nature12373', '10.1038/nature12373'],
      ['doi:10.1038/nature12373', '10.1038/nature12373'],
      ['DOI:10.1038/NATURE12373', '10.1038/nature12373'],
      ['https://doi.org/10.1038/nature12373', '10.1038/nature12373'],
      ['http://dx.doi.org/10.1038/nature12373', '10.1038/nature12373'],
      ['https://doi.org/10.1000%2F182', '10.1000/182'],
      ['10.1145/3359591.3359737.', '10.1145/3359591.3359737'],
      ['https://doi.org/10.1038/s41586-020-2649-2?utm_source=feed', '10.1038/s41586-020-2649-2'],
    ];

    for (const [input, expected] of cases) {
      const parsed = parseIdentifier(input);
      expect(parsed).not.toBeNull();
      expect(parsed?.kind).toBe('doi');
      expect(parsed?.normalized).toBe(expected);
      expect(parsed?.canonicalUrl).toBe(`https://doi.org/${expected}`);
    }
  });

  it('parses arXiv IDs in new and legacy formats', () => {
    const cases: ReadonlyArray<[string, string]> = [
      ['2301.12345', '2301.12345'],
      ['arXiv:2301.12345v2', '2301.12345v2'],
      ['https://arxiv.org/abs/2301.12345', '2301.12345'],
      ['https://arxiv.org/pdf/2301.12345.pdf', '2301.12345'],
      ['hep-th/9912001', 'hep-th/9912001'],
      ['arxiv:math.RT/0309136', 'math.rt/0309136'],
      ['https://arxiv.org/abs/quant-ph/0612012v1', 'quant-ph/0612012v1'],
    ];

    for (const [input, expected] of cases) {
      const parsed = parseIdentifier(input);
      expect(parsed).not.toBeNull();
      expect(parsed?.kind).toBe('arxiv');
      expect(parsed?.normalized).toBe(expected);
    }
  });

  it('parses PubMed PMID and PMCID identifiers', () => {
    const cases: Array<[string, string, string]> = [
      ['33242416', 'pmid', '33242416'],
      ['PMID: 33242416', 'pmid', '33242416'],
      ['https://pubmed.ncbi.nlm.nih.gov/33242416/', 'pmid', '33242416'],
      ['PMC7686884', 'pmcid', 'PMC7686884'],
      ['https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7686884/', 'pmcid', 'PMC7686884'],
    ];

    for (const [input, kind, expected] of cases) {
      const parsed = parseIdentifier(input);
      expect(parsed).not.toBeNull();
      expect(parsed?.kind).toBe(kind);
      expect(parsed?.normalized).toBe(expected);
    }
  });

  it('validates ISBN checksums and converts ISBN-10 to ISBN-13', () => {
    expect(validateIsbn10('0-306-40615-2')).toBe(true);
    expect(validateIsbn10('0-8044-2957-X')).toBe(true);
    expect(validateIsbn10('0-306-40615-3')).toBe(false);

    expect(validateIsbn13('978-0-306-40615-7')).toBe(true);
    expect(validateIsbn13('978-3-16-148410-0')).toBe(true);
    expect(validateIsbn13('978-3-16-148410-1')).toBe(false);

    expect(isbn10ToIsbn13('0-306-40615-2')).toBe('9780306406157');

    const parsed13 = parseIdentifier('ISBN 978-0-306-40615-7');
    expect(parsed13?.kind).toBe('isbn');
    expect(parsed13?.normalized).toBe('9780306406157');

    const parsed10 = parseIdentifier('0-8044-2957-X');
    expect(parsed10?.kind).toBe('isbn');
    expect(parsed10?.normalized).toBe('9780804429573');
  });

  it('falls back to generic URL for regular web links', () => {
    const parsed = parseIdentifier('https://example.com/some-article');
    expect(parsed?.kind).toBe('url');
    expect(parsed?.normalized).toBe('https://example.com/some-article');
  });
});

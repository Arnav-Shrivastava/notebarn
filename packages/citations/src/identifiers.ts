// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export type IdentifierKind = 'doi' | 'arxiv' | 'pmid' | 'pmcid' | 'isbn' | 'url';

export interface ParsedIdentifier {
  kind: IdentifierKind;
  raw: string;
  normalized: string;
  canonicalUrl?: string;
}

/**
 * Validates ISBN-10 checksum using modulo-11 arithmetic.
 */
export function validateIsbn10(raw: string): boolean {
  const clean = raw.replace(/[^0-9Xx]/g, '');
  if (clean.length !== 10) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const char = clean[i];
    if (!char) return false;
    const digit = Number.parseInt(char, 10);
    if (Number.isNaN(digit)) return false;
    sum += (10 - i) * digit;
  }

  const checkChar = clean[9]?.toUpperCase();
  if (!checkChar) return false;
  const checkVal = checkChar === 'X' ? 10 : Number.parseInt(checkChar, 10);
  if (Number.isNaN(checkVal)) return false;

  sum += checkVal;
  return sum % 11 === 0;
}

/**
 * Validates ISBN-13 checksum using EAN modulo-10 arithmetic.
 */
export function validateIsbn13(raw: string): boolean {
  const clean = raw.replace(/[^0-9]/g, '');
  if (clean.length !== 13) return false;
  if (!clean.startsWith('978') && !clean.startsWith('979')) return false;

  let sum = 0;
  for (let i = 0; i < 13; i++) {
    const char = clean[i];
    if (!char) return false;
    const digit = Number.parseInt(char, 10);
    if (Number.isNaN(digit)) return false;
    const weight = i % 2 === 0 ? 1 : 3;
    sum += weight * digit;
  }

  return sum % 10 === 0;
}

/**
 * Converts a valid ISBN-10 to an ISBN-13.
 */
export function isbn10ToIsbn13(isbn10: string): string | null {
  if (!validateIsbn10(isbn10)) return null;
  const clean = isbn10.replace(/[^0-9Xx]/g, '');
  const prefix = `978${clean.slice(0, 9)}`;

  let sum = 0;
  for (let i = 0; i < prefix.length; i++) {
    const char = prefix[i];
    if (!char) return null;
    const digit = Number.parseInt(char, 10);
    if (Number.isNaN(digit)) return null;
    const weight = i % 2 === 0 ? 1 : 3;
    sum += weight * digit;
  }

  const remainder = sum % 10;
  const checkDigit = remainder === 0 ? 0 : 10 - remainder;
  return `${prefix}${checkDigit}`;
}

function cleanTrailingPunctuation(s: string): string {
  return s.replace(/[.,;)>\]]+$/, '');
}

/**
 * Parse a potential DOI.
 */
export function parseDoi(raw: string): ParsedIdentifier | null {
  const trimmed = cleanTrailingPunctuation(raw.trim());
  let candidate = decodeURIComponent(trimmed);

  const prefixes = [
    'https://doi.org/',
    'http://doi.org/',
    'https://dx.doi.org/',
    'http://dx.doi.org/',
    'http://handle.net/',
    'https://handle.net/',
    'doi:',
    'DOI:',
  ];

  for (const prefix of prefixes) {
    if (candidate.startsWith(prefix)) {
      candidate = candidate.slice(prefix.length).trim();
      break;
    }
  }

  // Strip query/hash
  candidate = (candidate.split('?')[0] ?? '').split('#')[0]?.trim() ?? '';

  const doiIdx = candidate.indexOf('10.');
  if (doiIdx !== -1) {
    const sub = candidate.slice(doiIdx);
    const slashIdx = sub.indexOf('/');
    if (slashIdx !== -1) {
      const registrant = sub.slice(0, slashIdx);
      const suffix = cleanTrailingPunctuation(sub.slice(slashIdx + 1).trim());
      if (registrant.length >= 6 && /^\d+$/.test(registrant.slice(3)) && suffix.length > 0) {
        const normalized = `${registrant.toLowerCase()}/${suffix.toLowerCase()}`;
        return {
          kind: 'doi',
          raw: raw.trim(),
          normalized,
          canonicalUrl: `https://doi.org/${normalized}`,
        };
      }
    }
  }

  return null;
}

/**
 * Parse a potential arXiv ID.
 */
export function parseArxiv(raw: string): ParsedIdentifier | null {
  const trimmed = cleanTrailingPunctuation(raw.trim());
  let candidate = trimmed;

  const prefixes = [
    'https://arxiv.org/abs/',
    'http://arxiv.org/abs/',
    'https://arxiv.org/pdf/',
    'http://arxiv.org/pdf/',
    'arxiv:',
    'arXiv:',
    'ARXIV:',
  ];

  for (const prefix of prefixes) {
    if (candidate.startsWith(prefix)) {
      candidate = candidate.slice(prefix.length).trim();
      break;
    }
  }

  if (candidate.endsWith('.pdf')) {
    candidate = candidate.slice(0, -4).trim();
  }

  candidate = (candidate.split('?')[0] ?? '').split('#')[0]?.trim() ?? '';

  // 1. New format: YYMM.NNNNN[vV]
  const newFormatMatch = candidate.match(/^(\d{4,5})\.(\d{4,5})(v\d+)?$/i);
  if (newFormatMatch) {
    const normalized = candidate.toLowerCase();
    return {
      kind: 'arxiv',
      raw: raw.trim(),
      normalized,
      canonicalUrl: `https://arxiv.org/abs/${normalized}`,
    };
  }

  // 2. Legacy format: archive/YYMMNNN or archive.sub/YYMMNNN
  const oldFormatMatch = candidate.match(/^([a-z-]+(?:\.[a-z]{2})?)\/(\d{7}(?:v\d+)?)$/i);
  if (oldFormatMatch) {
    const normalized = candidate.toLowerCase();
    return {
      kind: 'arxiv',
      raw: raw.trim(),
      normalized,
      canonicalUrl: `https://arxiv.org/abs/${normalized}`,
    };
  }

  return null;
}

/**
 * Parse a potential PubMed ID or PMC ID.
 */
export function parsePubmed(raw: string): ParsedIdentifier | null {
  const trimmed = cleanTrailingPunctuation(raw.trim());
  let candidate = trimmed;

  const prefixes = [
    'https://pubmed.ncbi.nlm.nih.gov/',
    'http://pubmed.ncbi.nlm.nih.gov/',
    'https://www.ncbi.nlm.nih.gov/pmc/articles/',
    'http://www.ncbi.nlm.nih.gov/pmc/articles/',
    'pmid:',
    'PMID:',
    'pmcid:',
    'PMCID:',
    'PMC:',
    'pmc:',
  ];

  for (const prefix of prefixes) {
    if (candidate.startsWith(prefix)) {
      candidate = candidate.slice(prefix.length).trim();
      break;
    }
  }

  candidate = (candidate.replace(/\/+$/, '').split('?')[0] ?? '').replace(/\/+$/, '');

  if (/^PMC\d+$/i.test(candidate)) {
    const digits = candidate.slice(3).replace(/\D/g, '');
    const normalized = `PMC${digits}`;
    return {
      kind: 'pmcid',
      raw: raw.trim(),
      normalized,
      canonicalUrl: `https://www.ncbi.nlm.nih.gov/pmc/articles/${normalized}/`,
    };
  }

  if (
    /^\d{1,9}$/.test(candidate) &&
    (/pmid/i.test(raw) || /pubmed\.ncbi/i.test(raw) || /^\d{7,8}$/.test(candidate))
  ) {
    return {
      kind: 'pmid',
      raw: raw.trim(),
      normalized: candidate,
      canonicalUrl: `https://pubmed.ncbi.nlm.nih.gov/${candidate}/`,
    };
  }

  return null;
}

/**
 * Parse a potential ISBN (10 or 13).
 */
export function parseIsbn(raw: string): ParsedIdentifier | null {
  const trimmed = cleanTrailingPunctuation(raw.trim());
  let candidate = trimmed;

  const prefixes = [
    'isbn-13:',
    'isbn-10:',
    'isbn13:',
    'isbn10:',
    'isbn:',
    'ISBN:',
    'ISBN-13:',
    'ISBN-10:',
  ];
  for (const prefix of prefixes) {
    if (candidate.startsWith(prefix)) {
      candidate = candidate.slice(prefix.length).trim();
      break;
    }
  }

  const clean = candidate.replace(/[^0-9Xx]/g, '');
  if (clean.length === 13 && validateIsbn13(clean)) {
    return {
      kind: 'isbn',
      raw: raw.trim(),
      normalized: clean,
    };
  }

  if (clean.length === 10 && validateIsbn10(clean)) {
    const isbn13 = isbn10ToIsbn13(clean) ?? clean.toUpperCase();
    return {
      kind: 'isbn',
      raw: raw.trim(),
      normalized: isbn13,
    };
  }

  return null;
}

/**
 * Parses any identifier or URL from user input.
 */
export function parseIdentifier(input: string): ParsedIdentifier | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const doi = parseDoi(trimmed);
  if (doi) return doi;

  const arxiv = parseArxiv(trimmed);
  if (arxiv) return arxiv;

  const pubmed = parsePubmed(trimmed);
  if (pubmed) return pubmed;

  const isbn = parseIsbn(trimmed);
  if (isbn) return isbn;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      return {
        kind: 'url',
        raw: trimmed,
        normalized: url.toString(),
        canonicalUrl: url.toString(),
      };
    } catch {
      return null;
    }
  }

  return null;
}

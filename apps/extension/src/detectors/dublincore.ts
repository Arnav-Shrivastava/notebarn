// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, DetectedItemType, DetectedMetadata } from '../types';
import { parseAuthorString } from './author';
import { getMetaValue, getMetaValues } from './highwire';

export function detectDublinCore(doc: Document, url: string): DetectedMetadata | null {
  const title =
    getMetaValue(doc, 'dc.title') ||
    getMetaValue(doc, 'dcterms.title') ||
    getMetaValue(doc, 'dc.relation.ispartof');

  if (!title) {
    return null;
  }

  const rawCreators = [
    ...getMetaValues(doc, 'dc.creator'),
    ...getMetaValues(doc, 'dcterms.creator'),
    ...getMetaValues(doc, 'dc.contributor'),
  ];
  const creators: Creator[] = rawCreators.map((c) => parseAuthorString(c, 'author'));

  const date =
    getMetaValue(doc, 'dc.date') ||
    getMetaValue(doc, 'dcterms.date') ||
    getMetaValue(doc, 'dc.date.issued') ||
    getMetaValue(doc, 'dcterms.issued') ||
    getMetaValue(doc, 'prism.publicationdate');

  let year: number | undefined;
  if (date) {
    const match = date.match(/\b(19\d{2}|20\d{2})\b/);
    if (match?.[1]) {
      year = parseInt(match[1], 10);
    }
  }

  // Identifiers: look for DOI or ISBN
  let doi = getMetaValue(doc, 'prism.doi');
  let isbn: string | undefined;

  const identifiers = [
    ...getMetaValues(doc, 'dc.identifier'),
    ...getMetaValues(doc, 'dcterms.identifier'),
  ];
  for (const id of identifiers) {
    if (!doi && (id.startsWith('10.') || id.includes('doi.org/10.'))) {
      const match = id.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/);
      if (match) doi = match[0];
    } else if (!isbn && id.toLowerCase().includes('isbn')) {
      const match = id.match(/(?:ISBN(?:-1[03])?:?\s*)?([0-9Xx-]{10,17})/i);
      if (match?.[1]) isbn = match[1].replace(/[- ]/g, '');
    }
  }

  const publicationTitle =
    getMetaValue(doc, 'prism.publicationname') ||
    getMetaValue(doc, 'dc.source') ||
    getMetaValue(doc, 'dcterms.ispartof');

  const publisher = getMetaValue(doc, 'dc.publisher') || getMetaValue(doc, 'dcterms.publisher');
  const abstractText =
    getMetaValue(doc, 'dc.description') ||
    getMetaValue(doc, 'dcterms.abstract') ||
    getMetaValue(doc, 'dc.description.abstract');

  const volume = getMetaValue(doc, 'prism.volume');
  const issue = getMetaValue(doc, 'prism.number') || getMetaValue(doc, 'prism.issueidentifier');
  const startPage = getMetaValue(doc, 'prism.startingpage');
  const endPage = getMetaValue(doc, 'prism.endingpage');
  const pages = startPage ? (endPage ? `${startPage}-${endPage}` : startPage) : undefined;

  let itemType: DetectedItemType = 'journalArticle';
  const typeMeta = getMetaValue(doc, 'dc.type')?.toLowerCase();
  if (typeMeta) {
    if (typeMeta.includes('book')) itemType = 'book';
    else if (typeMeta.includes('report')) itemType = 'report';
    else if (typeMeta.includes('thesis')) itemType = 'report';
  } else if (!publicationTitle && !doi) {
    itemType = 'webpage';
  }

  return {
    itemType,
    title,
    abstractText,
    publicationTitle,
    date,
    year,
    creators,
    doi,
    isbn,
    volume,
    issue,
    pages,
    publisher,
    url,
    confidence: doi || publicationTitle ? 'high' : 'medium',
    detectorName: 'dublincore',
  };
}

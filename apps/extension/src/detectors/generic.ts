// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, DetectedItemType, DetectedMetadata } from '../types';
import { parseMultipleAuthors } from './author';
import { getMetaValue, getMetaValues } from './highwire';

export function detectGenericWebpage(doc: Document, url: string): DetectedMetadata {
  const ogTitle = getMetaValue(doc, 'og:title');
  const twitterTitle = getMetaValue(doc, 'twitter:title');
  const docTitle = doc.title?.trim() || '';

  let title = ogTitle || twitterTitle || docTitle || url;
  // Clean trailing website names from document title: "Title | The New York Times"
  if (!ogTitle && title.includes('|')) {
    title = title.split('|')[0]?.trim() || '';
  } else if (!ogTitle && title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length > 1) {
      title = parts.slice(0, -1).join(' - ').trim();
    }
  }

  // Description / abstract
  const abstractText =
    getMetaValue(doc, 'og:description') ||
    getMetaValue(doc, 'twitter:description') ||
    getMetaValue(doc, 'description');

  // Publication / site name
  const publicationTitle =
    getMetaValue(doc, 'og:site_name') || getMetaValue(doc, 'twitter:site') || undefined;

  // Authors
  const creators: Creator[] = [];
  const articleAuthors = getMetaValues(doc, 'article:author');
  if (articleAuthors.length > 0) {
    for (const a of articleAuthors) {
      creators.push(...parseMultipleAuthors(a, 'author'));
    }
  }

  const metaAuthor = getMetaValue(doc, 'author') || getMetaValue(doc, 'byl');
  if (metaAuthor && creators.length === 0) {
    // Strip "By " prefix if present
    const cleaned = metaAuthor.replace(/^by\s+/i, '').trim();
    creators.push(...parseMultipleAuthors(cleaned, 'author'));
  }

  // Publication date
  const date =
    getMetaValue(doc, 'article:published_time') ||
    getMetaValue(doc, 'date') ||
    getMetaValue(doc, 'pubdate') ||
    getMetaValue(doc, 'article:modified_time');

  let year: number | undefined;
  if (date) {
    const match = date.match(/\b(19\d{2}|20\d{2})\b/);
    if (match?.[1]) {
      year = parseInt(match[1], 10);
    }
  }

  // Type heuristic: newspaperArticle if news site, or generic webpage
  let itemType: DetectedItemType = 'webpage';
  const ogType = getMetaValue(doc, 'og:type');
  if (ogType === 'article') {
    // If news publication or blog article
    if (publicationTitle?.toLowerCase().match(/times|post|guardian|journal|news|reuters|bbc/)) {
      itemType = 'newspaperArticle';
    } else {
      itemType = 'magazineArticle';
    }
  }

  // Check if DOI is embedded in page
  let doi: string | undefined;
  const doiRegex = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+\b/;
  const doiMeta = getMetaValue(doc, 'doi');
  if (doiMeta) {
    const match = doiMeta.match(doiRegex);
    if (match) doi = match[0];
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
    url,
    confidence: 'low',
    detectorName: 'generic',
  };
}

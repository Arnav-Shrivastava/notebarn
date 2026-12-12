// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, DetectedItemType, DetectedMetadata } from '../types';
import { parseAuthorString } from './author';

export function getMetaValues(doc: Document, name: string): string[] {
  const lowerName = name.toLowerCase();
  const metas = doc.querySelectorAll(`meta[name], meta[property]`);
  const values: string[] = [];

  for (const meta of metas) {
    const attrName = (
      meta.getAttribute('name') ||
      meta.getAttribute('property') ||
      ''
    ).toLowerCase();
    if (attrName === lowerName) {
      const content = meta.getAttribute('content');
      if (content?.trim()) {
        values.push(content.trim());
      }
    }
  }

  return values;
}

export function getMetaValue(doc: Document, name: string): string | undefined {
  const vals = getMetaValues(doc, name);
  return vals.length > 0 ? vals[0] : undefined;
}

export function detectHighwire(doc: Document, url: string): DetectedMetadata | null {
  const title = getMetaValue(doc, 'citation_title');
  if (!title) {
    return null;
  }

  const rawAuthors = getMetaValues(doc, 'citation_author');
  const creators: Creator[] = rawAuthors.map((a) => parseAuthorString(a, 'author'));

  const journalTitle =
    getMetaValue(doc, 'citation_journal_title') ||
    getMetaValue(doc, 'citation_journal_abbrev') ||
    getMetaValue(doc, 'citation_conference_title');

  const pubDate =
    getMetaValue(doc, 'citation_publication_date') ||
    getMetaValue(doc, 'citation_date') ||
    getMetaValue(doc, 'citation_online_date');

  let year: number | undefined;
  if (pubDate) {
    const match = pubDate.match(/\b(19\d{2}|20\d{2})\b/);
    if (match?.[1]) {
      year = parseInt(match[1], 10);
    }
  }

  const doi = getMetaValue(doc, 'citation_doi');
  const volume = getMetaValue(doc, 'citation_volume');
  const issue = getMetaValue(doc, 'citation_issue');
  const firstPage = getMetaValue(doc, 'citation_firstpage');
  const lastPage = getMetaValue(doc, 'citation_lastpage');
  const pages = firstPage ? (lastPage ? `${firstPage}-${lastPage}` : firstPage) : undefined;
  const publisher = getMetaValue(doc, 'citation_publisher');
  const pdfUrl = getMetaValue(doc, 'citation_pdf_url');
  const arxivId = getMetaValue(doc, 'citation_arxiv_id');
  const pmid = getMetaValue(doc, 'citation_pmid');
  const isbn = getMetaValue(doc, 'citation_isbn');
  const language = getMetaValue(doc, 'citation_language');
  const abstractText = getMetaValue(doc, 'citation_abstract');

  let itemType: DetectedItemType = 'journalArticle';
  if (arxivId) {
    itemType = 'preprint';
  } else if (getMetaValue(doc, 'citation_conference_title')) {
    itemType = 'conferencePaper';
  } else if (getMetaValue(doc, 'citation_technical_report_number')) {
    itemType = 'report';
  } else if (isbn && !journalTitle) {
    itemType = 'book';
  }

  return {
    itemType,
    title,
    abstractText,
    publicationTitle: journalTitle,
    date: pubDate,
    year,
    creators,
    doi,
    arxivId,
    pmid,
    isbn,
    url,
    pdfUrl,
    volume,
    issue,
    pages,
    publisher,
    language,
    confidence: 'high',
    detectorName: 'highwire',
  };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, DetectedMetadata } from '../types';
import { parseAuthorString } from './author';

export function isPubmedUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr);
    return (
      url.hostname === 'pubmed.ncbi.nlm.nih.gov' ||
      (url.hostname.includes('ncbi.nlm.nih.gov') && url.pathname.includes('/pmc/'))
    );
  } catch {
    return false;
  }
}

export function extractPmidFromUrl(urlStr: string): string | undefined {
  const match = urlStr.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i);
  return match ? match[1] : undefined;
}

export function detectPubmed(doc: Document, url: string): DetectedMetadata | null {
  if (!isPubmedUrl(url)) {
    return null;
  }

  const pmid =
    extractPmidFromUrl(url) || doc.querySelector('strong.current-id')?.textContent?.trim();

  // Extract title
  let title = '';
  const titleEl = doc.querySelector('h1.heading-title, .content-title');
  if (titleEl) {
    title = titleEl.textContent?.trim() || '';
  }

  // Extract authors
  const creators: Creator[] = [];
  const authorEls = doc.querySelectorAll(
    '.authors-list-item .full-name, .authors-list a.full-name',
  );
  for (const el of authorEls) {
    const name = el.textContent?.trim();
    if (name) {
      creators.push(parseAuthorString(name, 'author'));
    }
  }

  // Extract journal
  const journalEl = doc.querySelector('#full-view-journal-trigger, .journal-actions button');
  const publicationTitle = journalEl?.textContent?.trim();

  // Extract citation date
  const citationDateEl = doc.querySelector('.cit');
  const citText = citationDateEl?.textContent?.trim() || '';
  let year: number | undefined;
  const yearMatch = citText.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch?.[1]) {
    year = parseInt(yearMatch[1], 10);
  }

  // Extract DOI
  let doi: string | undefined;
  const doiEl = doc.querySelector('.citation-doi, span.citation-doi');
  if (doiEl) {
    const doiMatch = doiEl.textContent?.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/);
    if (doiMatch) {
      doi = doiMatch[0].replace(/[.,;]$/, '');
    }
  }

  // Extract abstract
  const abstractEl = doc.querySelector('#eng-abstract, .abstract-content');
  const abstractText = abstractEl?.textContent?.replace(/\s+/g, ' ').trim();

  // Extract free full text / PMC link if available
  let pdfUrl: string | undefined;
  const pmcLinkEl = doc.querySelector('a.link-item.pmc, a[href*="ncbi.nlm.nih.gov/pmc/articles/"]');
  if (pmcLinkEl) {
    const href = pmcLinkEl.getAttribute('href');
    if (href) {
      const pmcMatch = href.match(/PMC\d+/i);
      if (pmcMatch) {
        pdfUrl = `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmcMatch[0]}/pdf/`;
      }
    }
  }

  return {
    itemType: 'journalArticle',
    title: title || (pmid ? `PubMed ${pmid}` : 'PubMed article'),
    abstractText,
    publicationTitle,
    date: citText || (year ? String(year) : undefined),
    year,
    creators,
    pmid,
    doi,
    url,
    pdfUrl,
    confidence: 'high',
    detectorName: 'pubmed',
  };
}

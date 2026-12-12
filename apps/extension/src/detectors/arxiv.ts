// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, DetectedMetadata } from '../types';
import { parseAuthorString } from './author';

export function isArxivUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr);
    return (
      url.hostname === 'arxiv.org' ||
      url.hostname === 'www.arxiv.org' ||
      url.hostname === 'ar5iv.labs.arxiv.org'
    );
  } catch {
    return false;
  }
}

export function extractArxivIdFromUrl(urlStr: string): string | undefined {
  const match = urlStr.match(
    /arxiv\.org\/(?:abs|pdf|html)\/([a-zA-Z0-9.\-_/]+?)(?:\.pdf)?(?:\?.*)?$/i,
  );
  return match ? match[1] : undefined;
}

export function detectArxiv(doc: Document, url: string): DetectedMetadata | null {
  if (!isArxivUrl(url)) {
    return null;
  }

  const arxivId = extractArxivIdFromUrl(url);

  // Extract title
  let title = '';
  const titleEl = doc.querySelector('h1.title, .title');
  if (titleEl) {
    title = titleEl.textContent?.replace(/^Title:\s*/i, '').trim() || '';
  }
  if (!title) {
    const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute('content');
    if (ogTitle) {
      title = ogTitle.replace(/^\[[^\]]+\]\s*/, '').trim();
    }
  }
  if (!title) {
    title = doc.title
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(/\s*-\s*arXiv.*$/i, '')
      .trim();
  }

  // Extract authors
  const creators: Creator[] = [];
  const authorEls = doc.querySelectorAll('.authors a');
  if (authorEls.length > 0) {
    for (const a of authorEls) {
      const name = a.textContent?.trim();
      if (name) {
        creators.push(parseAuthorString(name, 'author'));
      }
    }
  }

  // Extract abstract
  let abstractText: string | undefined;
  const abstractEl = doc.querySelector('blockquote.abstract, .abstract');
  if (abstractEl) {
    abstractText = abstractEl.textContent?.replace(/^Abstract:\s*/i, '').trim();
  }

  // Extract DOI if present on arXiv page
  let doi: string | undefined;
  const doiEl = doc.querySelector('td.arxivid a[href*="doi.org"], .doi a, a[href*="doi.org"]');
  if (doiEl) {
    const doiHref = doiEl.getAttribute('href') || '';
    const doiMatch = doiHref.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/);
    if (doiMatch) {
      doi = doiMatch[0];
    }
  }

  // Extract submission date / year
  let date: string | undefined;
  let year: number | undefined;
  const dateEl = doc.querySelector('.dateline');
  if (dateEl) {
    const dateText = dateEl.textContent || '';
    const dateMatch = dateText.match(/Submitted on (\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
    if (dateMatch?.[1]) {
      date = dateMatch[1];
      const yearMatch = date.match(/\b(19\d{2}|20\d{2})\b/);
      if (yearMatch?.[1]) {
        year = parseInt(yearMatch[1], 10);
      }
    }
  }

  // Construct PDF URL
  let pdfUrl: string | undefined;
  if (arxivId) {
    // Standard arXiv PDF path
    const cleanId = arxivId.replace(/v\d+$/, '');
    pdfUrl = `https://arxiv.org/pdf/${cleanId}.pdf`;
  }

  return {
    itemType: 'preprint',
    title: title || (arxivId ? `arXiv:${arxivId}` : 'arXiv paper'),
    abstractText,
    publicationTitle: 'arXiv',
    date,
    year,
    creators,
    arxivId,
    doi,
    url,
    pdfUrl,
    publisher: 'arXiv',
    confidence: 'high',
    detectorName: 'arxiv',
  };
}

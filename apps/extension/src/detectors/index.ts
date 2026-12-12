// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DetectedMetadata } from '../types';
import { detectArxiv } from './arxiv';
import { detectDublinCore } from './dublincore';
import { detectGenericWebpage } from './generic';
import { detectHighwire } from './highwire';
import { detectPubmed } from './pubmed';

export * from './arxiv';
export * from './author';
export * from './dublincore';
export * from './generic';
export * from './highwire';
export * from './pubmed';

export function detectPageMetadata(doc: Document, url: string): DetectedMetadata {
  // 1. Specialized repository checks
  const arxiv = detectArxiv(doc, url);
  if (arxiv) return arxiv;

  const pubmed = detectPubmed(doc, url);
  if (pubmed) return pubmed;

  // 2. Highwire & Google Scholar metadata (most authoritative for journals)
  const highwire = detectHighwire(doc, url);
  if (highwire) return highwire;

  // 3. Dublin Core / PRISM metadata
  const dublincore = detectDublinCore(doc, url);
  if (dublincore) return dublincore;

  // 4. Generic Webpage fallback
  return detectGenericWebpage(doc, url);
}

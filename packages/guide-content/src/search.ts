// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { GUIDE_ARTICLES } from './articles';
import type { GuideKey } from './messages';

export interface GuideHit {
  articleId: string;
  sectionId: string;
  articleTitle: string;
  heading: string;
  /** The paragraph that matched best, to show under the heading. */
  snippet: string;
  score: number;
}

const normalise = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

const words = (text: string) =>
  normalise(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Searches the guide: every word of the query must start a word of the section, and a match in a
 * title or heading counts for more than one in the text. `text` turns a key into words of the
 * language on screen, so a translation is searched, not only English.
 */
export function searchGuide(query: string, text: (key: GuideKey) => string): GuideHit[] {
  const terms = words(query);
  if (terms.length === 0) return [];
  const hits: GuideHit[] = [];
  for (const article of GUIDE_ARTICLES) {
    const articleTitle = text(article.titleKey);
    for (const section of article.sections) {
      const heading = text(section.headingKey);
      const paragraphs = [...section.paragraphKeys, ...(section.stepKeys ?? [])].map((key) =>
        text(key),
      );
      const inTitles = words(`${articleTitle} ${heading}`);
      const inBody = paragraphs.flatMap(words);
      let score = 0;
      let matchedAll = true;
      for (const term of terms) {
        const title = inTitles.filter((w) => w.startsWith(term)).length;
        const body = inBody.filter((w) => w.startsWith(term)).length;
        if (title + body === 0) {
          matchedAll = false;
          break;
        }
        score += title * 5 + Math.min(body, 3);
      }
      if (!matchedAll) continue;
      const best =
        paragraphs.find((p) => terms.every((term) => words(p).some((w) => w.startsWith(term)))) ??
        paragraphs.find((p) => terms.some((term) => words(p).some((w) => w.startsWith(term)))) ??
        paragraphs[0] ??
        '';
      hits.push({
        articleId: article.id,
        sectionId: section.id,
        articleTitle,
        heading,
        snippet: best,
        score,
      });
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}

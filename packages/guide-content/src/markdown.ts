// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { GUIDE_ARTICLES, type GuideArticle } from './articles';
import type { GuideKey } from './messages';

/** One article as Markdown: a title, then each section's heading and paragraphs. */
export function articleToMarkdown(article: GuideArticle, text: (key: GuideKey) => string): string {
  const lines = [`# ${text(article.titleKey)}`, ''];
  for (const section of article.sections) {
    lines.push(`## ${text(section.headingKey)}`, '');
    for (const key of section.paragraphKeys) lines.push(text(key), '');
    for (const [i, key] of (section.stepKeys ?? []).entries()) lines.push(`${i + 1}. ${text(key)}`);
    if (section.stepKeys?.length) lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** The whole guide as Markdown files named by article, for the website to build its pages from. */
export function guideToMarkdownFiles(text: (key: GuideKey) => string): Record<string, string> {
  return Object.fromEntries(
    GUIDE_ARTICLES.map((article) => [`${article.id}.md`, articleToMarkdown(article, text)]),
  );
}

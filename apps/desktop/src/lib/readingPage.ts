// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode, ReadingPart } from '@notebarn/core';
import { t } from './i18n';
import { bullets, heading, italic, paperLink, paragraph, text } from './templates/docBuilder';

/** The note every saved page starts with: the output is the model's, not the person's. */
export const AI_NOTE = t('reading.label');

/** One saved item: its words, then a link for each page it rests on. */
function itemInline(item: ReadingPart['items'][number], part: ReadingPart): DocNode[] {
  const cited = item.passageIds
    .map((id) => part.passages.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.referenceId));
  if (cited.length === 0) return [text(`${item.text} `), text(t('readingPage.no_source_found'))];
  const nodes: DocNode[] = [text(`${item.text} `)];
  cited.forEach((passage, i) => {
    if (i > 0) nodes.push(text(' '));
    nodes.push(paperLink(passage.referenceId ?? '', passage.item, passage.pageNumber));
  });
  return nodes;
}

/**
 * The document of a saved reading-help page: the AI note first, a link back to the paper, then
 * the items with their cited pages as links. After it is saved it is an ordinary page.
 */
export function buildReadingPageDoc(
  referenceId: string | null,
  itemTitle: string,
  parts: ReadingPart[],
  sourceLabel: string,
): DocNode {
  const blocks: DocNode[] = [paragraph(italic(AI_NOTE))];
  if (referenceId) blocks.push(paragraph(sourceLabel, paperLink(referenceId, itemTitle, null)));
  const multi = parts.length > 1;
  for (const part of parts) {
    if (multi)
      blocks.push(
        heading(
          3,
          t('readingPage.pages_to', { firstPage: part.firstPage, lastPage: part.lastPage }),
        ),
      );
    if (part.items.length > 0) {
      blocks.push(bullets(part.items.map((item) => itemInline(item, part))));
    }
  }
  return { type: 'doc', content: blocks };
}

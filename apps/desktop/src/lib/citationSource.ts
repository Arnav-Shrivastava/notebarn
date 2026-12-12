// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CitationSource } from '@notebarn/citations';
import type { ItemDetail } from '@notebarn/core';

/** The few fields of a library item that the checks and the browser stand-in format. */
export function toCitationSource(detail: ItemDetail): CitationSource {
  const ref = detail.reference;
  const authors = detail.creators
    .filter((c) => c.creatorType === 'author' || c.creatorType === 'editor')
    .sort((a, b) => a.position - b.position)
    .map((c) => ({ family: c.lastName, given: c.firstName, literal: c.literalName }));
  const yearMatch = ref.date?.match(/\d{4}/);
  return {
    id: ref.id,
    itemType: ref.itemType,
    title: ref.title,
    authors,
    year: yearMatch ? yearMatch[0] : null,
    containerTitle: ref.publicationTitle,
    volume: ref.volume,
    issue: ref.issue,
    pages: ref.pages,
    publisher: ref.publisher,
    doi: ref.doi,
    url: ref.url,
    arxivId: ref.arxivId,
  };
}

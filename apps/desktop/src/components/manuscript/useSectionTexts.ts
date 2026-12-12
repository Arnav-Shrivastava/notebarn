// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode } from '@notebarn/core';
import * as React from 'react';
import { citedIds, countWords, type Heading, headings } from '../../lib/manuscriptDocument';
import { openPageEditor } from '../../lib/openPageEditors';
import { readPageDocument } from '../../lib/pageDocument';

export interface SectionText {
  words: number;
  headings: Heading[];
  cited: string[];
}

const REFRESH_MS = 1000;

const measure = (doc: DocNode): SectionText => ({
  words: countWords(doc),
  headings: headings(doc),
  cited: citedIds(doc),
});

/**
 * Words, headings and citations of each section, kept up to date while the person writes. A page is
 * read again only when its text has changed, at most once a second, so that typing stays smooth.
 */
export function useSectionTexts(pageIds: string[]): ReadonlyMap<string, SectionText> {
  const [texts, setTexts] = React.useState<ReadonlyMap<string, SectionText>>(new Map());
  // What was last measured: the open editor's document, or null for the saved copy.
  const seen = React.useRef(new Map<string, unknown>());
  const key = pageIds.join(' ');

  React.useEffect(() => {
    let live = true;
    const put = (pageId: string, text: SectionText) => {
      if (live) setTexts((before) => new Map(before).set(pageId, text));
    };
    const look = () => {
      for (const pageId of key ? key.split(' ') : []) {
        const editor = openPageEditor(pageId);
        const now = editor ? editor.state.doc : null;
        if (seen.current.has(pageId) && seen.current.get(pageId) === now) continue;
        seen.current.set(pageId, now);
        if (editor) {
          put(pageId, measure(editor.getJSON() as DocNode));
        } else {
          void readPageDocument(pageId).then(
            (doc) => put(pageId, measure(doc)),
            // Read again on the next change.
            () => seen.current.delete(pageId),
          );
        }
      }
    };
    look();
    const timer = window.setInterval(look, REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
      // A later run of this effect must read the pages again.
      seen.current.clear();
    };
  }, [key]);

  return texts;
}

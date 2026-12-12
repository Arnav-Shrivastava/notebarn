// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { useResearchIndex } from './researchIndex';
import { scrollToPos } from './scrollToPos';

function TableOfContentsView({ editor }: NodeViewProps) {
  const index = useResearchIndex(editor);
  // Deferring keeps typing responsive: the list may lag a frame behind the document.
  const headings = React.useDeferredValue(index.headings);

  return (
    <NodeViewWrapper
      as="nav"
      aria-label={t('tableOfContents.table_of_contents')}
      data-testid="toc-block"
      className="toc-block my-3 rounded-md border border-border bg-surface/60 px-4 py-3 text-sm"
    >
      <div contentEditable={false}>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-text-tertiary">
          {t('tableOfContents.contents')}
        </p>
        {headings.length === 0 ? (
          <p className="text-text-tertiary">{t('tableOfContents.add_headings_to_this_page_and')}</p>
        ) : (
          <ul className="space-y-0.5">
            {headings.map((heading) => (
              <li key={heading.pos} style={{ paddingLeft: `${(heading.level - 1) * 14}px` }}>
                <button
                  type="button"
                  data-testid="toc-entry"
                  onClick={() => scrollToPos(editor, heading.pos)}
                  className="text-left text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {heading.text || t('tableOfContents.untitled_heading')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const TableOfContents = Node.create({
  name: 'tocBlock',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'nav[data-type="toc-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['nav', mergeAttributes(HTMLAttributes, { 'data-type': 'toc-block' })];
  },

  renderText() {
    return t('tableOfContents.table_of_contents_2');
  },

  addNodeView() {
    return ReactNodeViewRenderer(TableOfContentsView);
  },
});

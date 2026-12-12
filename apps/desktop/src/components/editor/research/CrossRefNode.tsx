// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { AlertTriangle } from 'lucide-react';
import { t } from '../../../lib/i18n';
import { type LabelEntry, useResearchIndex } from './researchIndex';
import { scrollToPos } from './scrollToPos';

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatCrossRef(entry: LabelEntry): string {
  if (entry.kind === 'equation') return t('crossRefNode.eq', { number: entry.number });
  if (entry.kind === 'figure') return t('crossRefNode.figure', { number: entry.number });
  return `${capitalize(entry.detail ?? 'theorem')} ${entry.number}`;
}

function CrossRefView({ node, editor }: NodeViewProps) {
  const label = String(node.attrs.label ?? '');
  const index = useResearchIndex(editor);
  const entry = index.labels.get(label);

  return (
    <NodeViewWrapper as="span" className="cross-ref">
      {entry ? (
        <button
          type="button"
          data-testid="cross-ref"
          data-label={label}
          onClick={() => scrollToPos(editor, entry.pos)}
          className="rounded px-0.5 text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {formatCrossRef(entry)}
        </button>
      ) : (
        <span
          data-testid="cross-ref"
          data-label={label}
          data-unresolved="true"
          title={t('crossRefNode.no_block_is_labelled_add_the', { label })}
          className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1 text-amber-800 dark:text-amber-300"
        >
          <AlertTriangle className="h-3 w-3" aria-hidden /> {label}?
        </span>
      )}
    </NodeViewWrapper>
  );
}

export const CrossRefNode = Node.create({
  name: 'crossRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      label: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-label') ?? '',
        renderHTML: (attrs) => ({ 'data-label': attrs.label }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="cross-ref"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'cross-ref' }),
      `@${node.attrs.label}`,
    ];
  },

  renderText({ node }) {
    return `@${node.attrs.label}`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(CrossRefView, { as: 'span' });
  },
});

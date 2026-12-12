// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import { InputRule, mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { type FootnoteEntry, useResearchIndex } from './researchIndex';
import { scrollToPos } from './scrollToPos';

const FOCUS_WINDOW_MS = 1500;
let lastFootnoteInsertedAt = 0;

export function markFootnoteInserted(): void {
  lastFootnoteInsertedAt = Date.now();
}

function FootnoteRefView({ node, editor, getPos }: NodeViewProps) {
  const index = useResearchIndex(editor);
  const pos = getPos();
  const number = pos === undefined ? undefined : index.numbersByPos.get(pos);
  const text = String(node.attrs.text ?? '');

  return (
    <NodeViewWrapper as="span" className="footnote-ref">
      <button
        type="button"
        data-testid="footnote-ref"
        aria-label={t('footnotes.footnote', {
          value: number ?? '',
          value2: text ? `: ${text}` : '',
        })}
        title={text || t('footnotes.empty_footnote')}
        onClick={() => {
          document
            .querySelector<HTMLInputElement>(`[data-footnote-entry="${number}"] input`)
            ?.focus();
        }}
        className="align-super text-[0.75em] font-semibold text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {number ?? '?'}
      </button>
    </NodeViewWrapper>
  );
}

export const FootnoteRef = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      text: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-text') ?? '',
        renderHTML: (attrs) => ({ 'data-text': attrs.text }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'sup[data-type="footnote-ref"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'sup',
      mergeAttributes(HTMLAttributes, { 'data-type': 'footnote-ref' }),
      node.attrs.text || '*',
    ];
  },

  renderText({ node }) {
    return node.attrs.text ? `[^${node.attrs.text}]` : '[^]';
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteRefView, { as: 'span' });
  },

  addInputRules() {
    const type = this.type;
    return [
      new InputRule({
        find: /\[\^([^\]\n]*)\]$/,
        handler: ({ state, range, match }) => {
          const raw = match[1] ?? '';
          // "[^1]" is a numbered marker, not footnote text; only free text becomes the note.
          const text = /^\d*$/.test(raw) ? '' : raw;
          state.tr.replaceWith(range.from, range.to, type.create({ text }));
          markFootnoteInserted();
        },
      }),
    ];
  },
});

interface FootnoteAreaProps {
  editor: Editor;
}

/** The compiled footnotes shown beneath the page body, one editable line per footnote. */
export function FootnoteArea({ editor }: FootnoteAreaProps) {
  const index = useResearchIndex(editor);
  const { footnotes } = index;
  const previousCount = React.useRef(footnotes.length);

  React.useEffect(() => {
    if (
      footnotes.length > previousCount.current &&
      Date.now() - lastFootnoteInsertedAt < FOCUS_WINDOW_MS
    ) {
      const caret = editor.state.selection.from;
      const inserted = footnotes.find((f) => f.pos === caret - 1);
      if (inserted) {
        document
          .querySelector<HTMLInputElement>(`[data-footnote-entry="${inserted.number}"] input`)
          ?.focus();
      }
    }
    previousCount.current = footnotes.length;
  }, [footnotes, editor]);

  if (footnotes.length === 0) return null;

  const setText = (entry: FootnoteEntry, text: string) => {
    const { state, view } = editor;
    const node = state.doc.nodeAt(entry.pos);
    if (node?.type.name !== 'footnoteRef') return;
    view.dispatch(state.tr.setNodeMarkup(entry.pos, undefined, { ...node.attrs, text }));
  };

  return (
    <section
      aria-label={t('footnotes.footnotes')}
      data-testid="footnote-area"
      className="mt-8 border-t border-border pt-3 text-sm"
    >
      <ol className="space-y-1.5">
        {footnotes.map((entry) => (
          <li
            key={entry.pos}
            data-footnote-entry={entry.number}
            className="flex items-baseline gap-2"
          >
            <button
              type="button"
              onClick={() => scrollToPos(editor, entry.pos)}
              aria-label={t('footnotes.go_to_footnote_in_the_text', { number: entry.number })}
              className="w-5 shrink-0 text-right text-xs font-semibold text-accent hover:underline"
            >
              {entry.number}
            </button>
            <input
              value={entry.text}
              readOnly={!editor.isEditable}
              placeholder={t('footnotes.write_the_footnote')}
              aria-label={t('footnotes.footnote_text', { number: entry.number })}
              onChange={(e) => setText(entry, e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-text-secondary placeholder:text-text-tertiary focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

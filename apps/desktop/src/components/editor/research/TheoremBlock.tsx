// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { t } from '../../../lib/i18n';
import { THEOREM_NUMBERED_KINDS, useResearchIndex } from './researchIndex';

export const THEOREM_KINDS = [
  { id: 'theorem', label: t('theoremBlock.theorem') },
  { id: 'lemma', label: t('theoremBlock.lemma') },
  { id: 'corollary', label: t('theoremBlock.corollary') },
  { id: 'proposition', label: t('theoremBlock.proposition') },
  { id: 'definition', label: t('theoremBlock.definition') },
  { id: 'proof', label: t('theoremBlock.proof') },
  { id: 'remark', label: t('theoremBlock.remark') },
] as const;

const ITALIC_BODY_KINDS = new Set(['theorem', 'lemma', 'corollary', 'proposition']);

function TheoremView({ node, editor, updateAttributes, getPos }: NodeViewProps) {
  const kind = String(node.attrs.kind ?? 'theorem');
  const title = String(node.attrs.title ?? '');
  const label = String(node.attrs.label ?? '');
  const index = useResearchIndex(editor);
  const pos = getPos();
  const number = pos === undefined ? undefined : index.numbersByPos.get(pos);
  const kindLabel = THEOREM_KINDS.find((k) => k.id === kind)?.label ?? t('theoremBlock.theorem_2');
  const numbered = THEOREM_NUMBERED_KINDS.has(kind);
  const isProof = kind === 'proof';

  return (
    <NodeViewWrapper
      data-testid="theorem-block"
      data-kind={kind}
      className="theorem-block group my-3 rounded-r-md border-l-2 border-accent/50 bg-surface/60 py-2 pl-3 pr-3"
    >
      <div className="flex flex-wrap items-baseline gap-2" contentEditable={false}>
        <span data-testid="theorem-heading" className="font-semibold text-text-primary">
          {kindLabel}
          {numbered && number !== undefined ? ` ${number}` : ''}
          {title ? <span className="ml-1 font-normal">({title})</span> : null}
          {isProof || !numbered ? '.' : ''}
        </span>
        {editor.isEditable && (
          <span className="ml-auto flex items-center gap-1.5 text-[11px] opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <select
              aria-label={t('theoremBlock.block_kind')}
              data-testid="theorem-kind"
              value={kind}
              onChange={(e) => updateAttributes({ kind: e.target.value })}
              className="rounded border border-border bg-page px-1 py-0.5"
            >
              {THEOREM_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            <input
              aria-label={t('theoremBlock.block_title')}
              value={title}
              placeholder={t('theoremBlock.title')}
              onChange={(e) => updateAttributes({ title: e.target.value })}
              className="w-24 rounded border border-border bg-page px-1 py-0.5"
            />
            {numbered && (
              <input
                aria-label={t('theoremBlock.label_for_thm_cross_references')}
                data-testid="theorem-label"
                value={label}
                placeholder={t('theoremBlock.label_placeholder')}
                onChange={(e) =>
                  updateAttributes({ label: e.target.value.replace(/[^\w-]/g, '') || null })
                }
                className="w-20 rounded border border-border bg-page px-1 py-0.5 font-mono"
              />
            )}
          </span>
        )}
      </div>
      <NodeViewContent
        className={`theorem-content min-h-[1.5em] ${ITALIC_BODY_KINDS.has(kind) ? 'italic' : ''}`}
      />
      {isProof && (
        <div className="text-right text-text-secondary" contentEditable={false} aria-hidden>
          ∎
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const TheoremBlock = Node.create({
  name: 'theoremBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: 'theorem',
        parseHTML: (el) => el.getAttribute('data-kind') ?? 'theorem',
        renderHTML: (attrs) => ({ 'data-kind': attrs.kind }),
      },
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') ?? '',
        renderHTML: (attrs) => (attrs.title ? { 'data-title': attrs.title } : {}),
      },
      label: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-label'),
        renderHTML: (attrs) => (attrs.label ? { 'data-label': attrs.label } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="theorem-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'theorem-block' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TheoremView);
  },
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { RefreshCw, Unlink } from 'lucide-react';
import { t } from '../../../lib/i18n';

function SyncedBlockComponent({ node, editor, getPos }: NodeViewProps) {
  const { sourceBlockId, isOriginal } = node.attrs;

  const handleUnlink = () => {
    if (typeof getPos !== 'function') return;
    const pos = getPos();
    if (typeof pos !== 'number') return;

    // Replace synced block wrapper with its inner content
    const children: unknown[] = [];
    node.content.forEach((child) => {
      children.push(child.toJSON());
    });

    editor
      .chain()
      .focus()
      .deleteRange({ from: pos, to: pos + node.nodeSize })
      .insertContentAt(pos, children)
      .run();
  };

  return (
    <NodeViewWrapper className="synced-block relative my-3 rounded-lg border-2 border-dashed border-rose-500/40 bg-rose-500/5 p-3 text-xs">
      {/* Top Banner Indicator */}
      <div className="mb-2 flex items-center justify-between select-none">
        <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium">
          <RefreshCw className="h-3.5 w-3.5 animate-spin-slow" />
          <span>
            {t('syncedBlock.synced_block')}{' '}
            {isOriginal ? t('syncedBlock.original') : t('syncedBlock.linked_copy')}
          </span>
          {sourceBlockId && (
            <span className="font-mono text-[10px] text-rose-500/70">
              #{sourceBlockId.slice(0, 6)}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleUnlink}
          className="flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-[11px] text-text-secondary hover:text-text-primary border border-border shadow-2xs"
          title={t('syncedBlock.unlink_and_make_independent')}
        >
          <Unlink className="h-3 w-3" />
          <span>{t('syncedBlock.unlink')}</span>
        </button>
      </div>

      <div className="synced-content min-h-[1.5em] text-text-primary">
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
}

export const SyncedBlock = Node.create({
  name: 'syncedBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      sourceBlockId: {
        default: '',
      },
      isOriginal: {
        default: false,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="synced-block"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'synced-block' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SyncedBlockComponent);
  },
});

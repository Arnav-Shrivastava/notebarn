// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { t } from '../../../lib/i18n';

function ToggleBlockComponent({ node, updateAttributes }: NodeViewProps) {
  const isOpen = node.attrs.isOpen ?? true;
  const title = node.attrs.title || '';

  const toggleOpen = () => {
    updateAttributes({ isOpen: !isOpen });
  };

  return (
    <NodeViewWrapper className="toggle-block my-2 rounded border border-border/50 bg-surface/30 p-2">
      <div className="toggle-header flex items-center gap-1.5 select-none">
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={isOpen}
          className="flex h-5 w-5 items-center justify-center rounded text-text-tertiary hover:bg-hover hover:text-text-primary transition-transform"
        >
          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <input
          type="text"
          value={title}
          placeholder={t('toggleBlock.toggle_heading')}
          onChange={(e) => updateAttributes({ title: e.target.value })}
          className="flex-1 bg-transparent text-sm font-medium text-text-primary placeholder:text-text-tertiary focus:outline-none"
        />
      </div>

      <div className={`mt-2 pl-6 ${isOpen ? 'block' : 'hidden'}`}>
        <NodeViewContent className="toggle-content min-h-[1.5em]" />
      </div>
    </NodeViewWrapper>
  );
}

export const ToggleBlock = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      title: {
        default: t('toggleBlock.toggle'),
      },
      isOpen: {
        default: true,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="toggle"]',
      },
      {
        tag: 'details',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toggle' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleBlockComponent);
  },
});

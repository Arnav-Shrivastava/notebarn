// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

const CALLOUT_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  blue: {
    bg: 'bg-blue-500/10 dark:bg-blue-950/30',
    border: 'border-blue-500/30 dark:border-blue-500/40',
    text: 'text-blue-900 dark:text-blue-200',
  },
  amber: {
    bg: 'bg-amber-500/10 dark:bg-amber-950/30',
    border: 'border-amber-500/30 dark:border-amber-500/40',
    text: 'text-amber-900 dark:text-amber-200',
  },
  green: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-950/30',
    border: 'border-emerald-500/30 dark:border-emerald-500/40',
    text: 'text-emerald-900 dark:text-emerald-200',
  },
  red: {
    bg: 'bg-rose-500/10 dark:bg-rose-950/30',
    border: 'border-rose-500/30 dark:border-rose-500/40',
    text: 'text-rose-900 dark:text-rose-200',
  },
  purple: {
    bg: 'bg-purple-500/10 dark:bg-purple-950/30',
    border: 'border-purple-500/30 dark:border-purple-500/40',
    text: 'text-purple-900 dark:text-purple-200',
  },
  gray: {
    bg: 'bg-surface dark:bg-surface',
    border: 'border-border dark:border-border',
    text: 'text-text-primary',
  },
};

const COMMON_ICONS = ['💡', '⚠️', 'ℹ️', '✅', '🔥', '📌', '📝', '⭐', '🚀', '🧠'];

function CalloutComponent({ node, updateAttributes }: NodeViewProps) {
  const [showColorPicker, setShowColorPicker] = React.useState(false);
  const color = node.attrs.color || 'blue';
  const icon = node.attrs.icon || '💡';

  const defaultStyle = CALLOUT_COLORS.blue ?? {
    bg: 'bg-blue-500/10 dark:bg-blue-950/30',
    border: 'border-blue-500/30 dark:border-blue-500/40',
    text: 'text-blue-900 dark:text-blue-200',
  };
  const styleConfig = CALLOUT_COLORS[color] ?? defaultStyle;

  const cycleIcon = () => {
    const currentIndex = COMMON_ICONS.indexOf(icon);
    const nextIndex = (currentIndex + 1) % COMMON_ICONS.length;
    updateAttributes({ icon: COMMON_ICONS[nextIndex] });
  };

  return (
    <NodeViewWrapper
      className={`callout-block relative my-3 flex items-start gap-3 rounded-lg border p-3 text-sm transition-colors ${styleConfig.bg} ${styleConfig.border} ${styleConfig.text}`}
    >
      <div className="relative shrink-0 select-none">
        <button
          type="button"
          onClick={cycleIcon}
          onContextMenu={(e) => {
            e.preventDefault();
            setShowColorPicker((prev) => !prev);
          }}
          className="flex h-7 w-7 items-center justify-center rounded hover:scale-110 hover:bg-hover/40 transition-transform text-lg"
          title={t('calloutBlock.click_to_cycle_icon_right_click')}
        >
          {icon}
        </button>

        {showColorPicker && (
          <div
            className="absolute left-0 top-8 z-30 flex items-center gap-1 rounded-md border border-border bg-surface p-1.5 shadow-lg"
            onMouseLeave={() => setShowColorPicker(false)}
          >
            {Object.keys(CALLOUT_COLORS).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  updateAttributes({ color: c });
                  setShowColorPicker(false);
                }}
                className={`h-4 w-4 rounded-full border border-border transition-transform hover:scale-125 ${
                  c === 'blue'
                    ? 'bg-blue-500'
                    : c === 'amber'
                      ? 'bg-amber-500'
                      : c === 'green'
                        ? 'bg-emerald-500'
                        : c === 'red'
                          ? 'bg-rose-500'
                          : c === 'purple'
                            ? 'bg-purple-500'
                            : 'bg-gray-400'
                }`}
                title={c}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <NodeViewContent className="callout-content min-h-[1.5em]" />
      </div>
    </NodeViewWrapper>
  );
}

export const CalloutBlock = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      icon: {
        default: '💡',
      },
      color: {
        default: 'blue',
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="callout"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutComponent);
  },
});

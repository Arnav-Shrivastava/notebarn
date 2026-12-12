// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export interface SlashMenuState {
  isOpen: boolean;
  query: string;
  range: { from: number; to: number };
  position: { top: number; left: number };
}

export const SlashCommandPluginKey = new PluginKey('slashCommand');

export interface SlashCommandOptions {
  onStateChange: (state: SlashMenuState | null) => void;
}

export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: 'slashCommand',

  addOptions() {
    return {
      onStateChange: () => {},
    };
  },

  addProseMirrorPlugins() {
    const { onStateChange } = this.options;

    return [
      new Plugin({
        key: SlashCommandPluginKey,
        props: {
          handleKeyDown(_view, event) {
            if (event.key === 'Escape') {
              onStateChange(null);
            }
            return false;
          },
        },
        view() {
          return {
            update(view) {
              const { state } = view;
              const { selection } = state;
              const { empty, from } = selection;

              if (!empty) {
                onStateChange(null);
                return;
              }

              // Get text before cursor in current block
              const resolved = state.doc.resolve(from);
              const textBefore = resolved.parent.textBetween(
                0,
                resolved.parentOffset,
                undefined,
                '\ufffc',
              );

              const slashIndex = textBefore.lastIndexOf('/');
              if (slashIndex === -1) {
                onStateChange(null);
                return;
              }

              // Ensure slash is at start of block or preceded by whitespace
              if (slashIndex > 0 && textBefore[slashIndex - 1] !== ' ') {
                onStateChange(null);
                return;
              }

              const query = textBefore.slice(slashIndex + 1);
              // Avoid triggering if query contains spaces (e.g. regular text)
              if (query.includes(' ')) {
                onStateChange(null);
                return;
              }

              const rangeFrom = from - query.length - 1;
              const rangeTo = from;

              try {
                const coords = view.coordsAtPos(rangeFrom);
                onStateChange({
                  isOpen: true,
                  query,
                  range: { from: rangeFrom, to: rangeTo },
                  position: { top: coords.bottom, left: coords.left },
                });
              } catch {
                onStateChange(null);
              }
            },
            destroy() {
              onStateChange(null);
            },
          };
        },
      }),
    ];
  },
});

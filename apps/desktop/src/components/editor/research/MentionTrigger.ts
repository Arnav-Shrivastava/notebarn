// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { SlashMenuState } from '../extensions/SlashCommand';

export type MentionMenuState = SlashMenuState;

export const MentionTriggerPluginKey = new PluginKey('mentionTrigger');

const MAX_QUERY_LENGTH = 60;

export interface MentionTriggerOptions {
  onStateChange: (state: MentionMenuState | null) => void;
}

/** Opens the mention menu when the user types `@` at the start of a block or after a space. */
export const MentionTrigger = Extension.create<MentionTriggerOptions>({
  name: 'mentionTrigger',

  addOptions() {
    return { onStateChange: () => {} };
  },

  addProseMirrorPlugins() {
    const { onStateChange } = this.options;

    return [
      new Plugin({
        key: MentionTriggerPluginKey,
        view() {
          return {
            update(view) {
              const { state } = view;
              const { empty, from } = state.selection;
              if (!empty) {
                onStateChange(null);
                return;
              }

              const resolved = state.doc.resolve(from);
              if (!resolved.parent.isTextblock) {
                onStateChange(null);
                return;
              }
              const textBefore = resolved.parent.textBetween(
                0,
                resolved.parentOffset,
                undefined,
                '￼',
              );

              const atIndex = textBefore.lastIndexOf('@');
              if (atIndex === -1) {
                onStateChange(null);
                return;
              }
              if (atIndex > 0 && !/\s/.test(textBefore.charAt(atIndex - 1))) {
                onStateChange(null);
                return;
              }

              const query = textBefore.slice(atIndex + 1);
              if (query.length > MAX_QUERY_LENGTH || query.includes('￼')) {
                onStateChange(null);
                return;
              }

              const rangeFrom = from - query.length - 1;
              try {
                const coords = view.coordsAtPos(rangeFrom);
                onStateChange({
                  isOpen: true,
                  query,
                  range: { from: rangeFrom, to: from },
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

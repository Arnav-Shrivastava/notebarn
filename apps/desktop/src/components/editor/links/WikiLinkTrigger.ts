// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { MentionMenuState } from '../research/MentionTrigger';

export const WikiLinkTriggerPluginKey = new PluginKey('wikiLinkTrigger');

const MAX_QUERY_LENGTH = 80;

export interface WikiLinkTriggerOptions {
  onStateChange: (state: MentionMenuState | null) => void;
}

/** Opens the link picker when the user types `[[`. */
export const WikiLinkTrigger = Extension.create<WikiLinkTriggerOptions>({
  name: 'wikiLinkTrigger',

  addOptions() {
    return { onStateChange: () => {} };
  },

  addProseMirrorPlugins() {
    const { onStateChange } = this.options;

    return [
      new Plugin({
        key: WikiLinkTriggerPluginKey,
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
              const openIndex = textBefore.lastIndexOf('[[');
              if (openIndex === -1) {
                onStateChange(null);
                return;
              }
              const query = textBefore.slice(openIndex + 2);
              if (query.length > MAX_QUERY_LENGTH || query.includes(']') || query.includes('￼')) {
                onStateChange(null);
                return;
              }
              const rangeFrom = from - query.length - 2;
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

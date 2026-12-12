// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import { createResearchIndexPlugin } from './researchIndex';

/** Keeps citation order, equation/figure numbers, labels, footnotes and headings in sync with the document. */
export const ResearchIndexExtension = Extension.create({
  name: 'researchIndex',
  addProseMirrorPlugins() {
    return [createResearchIndexPlugin()];
  },
});

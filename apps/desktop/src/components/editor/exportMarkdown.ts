// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DocNode, docToMarkdown } from '@notebarn/core';
import type { Editor } from '@tiptap/core';

/** The page's content as Markdown, for copying. The same converter the exports use. */
export function exportPageToMarkdown(editor: Editor | null, pageTitle?: string): string {
  if (!editor)
    return pageTitle
      ? `# ${pageTitle}

`
      : '';
  return docToMarkdown(editor.getJSON() as DocNode, { title: pageTitle });
}

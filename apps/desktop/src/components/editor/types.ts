// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';

export type EditorFont = 'sans' | 'serif' | 'mono';
export type EditorWidth = 'default' | 'wide' | 'full';

export interface BlockEditorProps {
  pageId: string;
  workspaceId: string;
  isLocked?: boolean;
  pageFont?: EditorFont | string;
  width?: EditorWidth | string;
  onFocus?: () => void;
  onBlur?: () => void;
  onEditorReady?: (editor: Editor) => void;
  onOpenPdf?: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
  onOpenItem?: (referenceId: string) => void;
  onOpenPage?: (pageId: string) => void;
}

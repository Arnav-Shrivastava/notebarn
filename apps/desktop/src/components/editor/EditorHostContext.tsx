// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';

/** App-level actions that editor blocks (citations, quotes, wikilinks) can trigger. */
export interface EditorHost {
  workspaceId: string;
  pageId: string;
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

const DEFAULT_HOST: EditorHost = { workspaceId: '', pageId: '' };

export const EditorHostContext = React.createContext<EditorHost>(DEFAULT_HOST);

export function useEditorHost(): EditorHost {
  return React.useContext(EditorHostContext);
}

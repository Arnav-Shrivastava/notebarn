// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GraphNode } from '@notebarn/core';
import { ipc } from '../../lib/ipc';

export interface GraphNavigation {
  onOpenPage: (pageId: string) => void;
  onOpenItem: (referenceId: string) => void;
  onOpenPdf: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
}

/** Pages open in the editor, references in the peek panel, highlight cards at their PDF spot. */
export async function openGraphNode(node: GraphNode, nav: GraphNavigation): Promise<void> {
  if (node.nodeType === 'page') {
    nav.onOpenPage(node.id);
  } else if (node.nodeType === 'reference') {
    nav.onOpenItem(node.id);
  } else if (node.nodeType === 'highlight_card') {
    try {
      const card = await ipc.getCard(node.id);
      if (card.attachmentId && card.referenceId) {
        nav.onOpenPdf(
          card.attachmentId,
          card.referenceId,
          card.quote.slice(0, 30),
          card.pageNumber,
          card.annotationId ?? undefined,
        );
      } else if (card.pageId) {
        nav.onOpenPage(card.pageId);
      }
    } catch (err) {
      console.error('Failed to open highlight card from the graph:', err);
    }
  }
}

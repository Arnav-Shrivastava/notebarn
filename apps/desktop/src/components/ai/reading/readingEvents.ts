// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ExplainSource } from '@notebarn/core';

const READING_EVENT = 'notebarn-reading-help';

/** What the reading-help panel was opened for. Opening it makes no AI request by itself. */
export type ReadingRequest =
  | {
      mode: 'help';
      referenceId: string;
      attachmentId: string;
      title: string;
    }
  | {
      mode: 'cites';
      referenceId: string;
      /** The paper's PDF, for the AI route. A paper with no file has no AI route. */
      attachmentId: string | null;
      title: string;
    }
  | {
      mode: 'explain';
      source: ExplainSource;
      selection: string;
      /** The paper the selection is from, when it is from one. */
      referenceId: string | null;
      title: string;
    };

/** Opens the reading-help panel from anywhere. */
export function requestReadingHelp(request: ReadingRequest) {
  window.dispatchEvent(new CustomEvent<ReadingRequest>(READING_EVENT, { detail: request }));
}

/** Listens for [`requestReadingHelp`]. Returns the way to stop listening. */
export function onReadingHelp(listener: (request: ReadingRequest) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<ReadingRequest>).detail);
  window.addEventListener(READING_EVENT, handler);
  return () => window.removeEventListener(READING_EVENT, handler);
}

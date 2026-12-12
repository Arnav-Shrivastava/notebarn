// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { WritingAction } from '@notebarn/core';

const WRITING_EVENT = 'notebarn-writing-help';

/**
 * A writing action the person chose from the toolbar or the slash menu. `option` is the tone or
 * the language; without one, the suggestion view asks for it. Choosing makes no AI request by
 * itself: the suggestion view checks the switches and the page, and the preview comes first.
 */
export interface WritingRequest {
  action: WritingAction;
  option: string | null;
}

export function requestWriting(request: WritingRequest) {
  window.dispatchEvent(new CustomEvent<WritingRequest>(WRITING_EVENT, { detail: request }));
}

export function onWriting(listener: (request: WritingRequest) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<WritingRequest>).detail);
  window.addEventListener(WRITING_EVENT, handler);
  return () => window.removeEventListener(WRITING_EVENT, handler);
}

/** The tones and languages offered. The ids are the ones the Rust side accepts. */
export const TONES = ['formal', 'friendly', 'confident', 'plain', 'academic'] as const;
export const LANGUAGES = ['es', 'fr', 'de', 'pt', 'it', 'zh', 'ja', 'ko', 'hi', 'ar'] as const;

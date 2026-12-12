// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ChatScope } from '@notebarn/core';

const ASK_EVENT = 'notebarn-ask-sources';

/** Opens "Ask your sources" from anywhere, starting in this scope. No request is made. */
export function requestAskSources(scope: ChatScope) {
  window.dispatchEvent(new CustomEvent<ChatScope>(ASK_EVENT, { detail: scope }));
}

/** Listens for [`requestAskSources`]. Returns the way to stop listening. */
export function onAskSources(listener: (scope: ChatScope) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<ChatScope>).detail);
  window.addEventListener(ASK_EVENT, handler);
  return () => window.removeEventListener(ASK_EVENT, handler);
}

/** One place a question can look. */
export interface ScopeChoice {
  key: string;
  label: string;
  scope: ChatScope;
}

export function scopeKey(scope: ChatScope): string {
  return `${scope.scopeType}:${scope.scopeId ?? ''}`;
}

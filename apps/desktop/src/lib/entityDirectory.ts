// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@notebarn/core';
import * as React from 'react';

type Listener = () => void;

let pages: Page[] = [];
const listeners = new Set<Listener>();

/** Keeps the live list of pages so wikilinks can show current titles after renames. */
export function setPageDirectory(next: Page[]): void {
  pages = next;
  for (const listener of listeners) listener();
}

export function getPageDirectory(): Page[] {
  return pages;
}

export function getPageById(id: string): Page | null {
  return pages.find((p) => p.id === id) ?? null;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePageDirectory(): Page[] {
  return React.useSyncExternalStore(subscribe, getPageDirectory, getPageDirectory);
}

/** The current page with this id, or null when it was deleted or never existed. */
export function usePage(id: string): Page | null {
  const getSnapshot = React.useCallback(() => getPageById(id), [id]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Pages whose titles resemble `text`, best matches first (used to suggest link repairs). */
export function suggestPages(text: string, excludeId?: string, limit = 3): Page[] {
  const needle = text.trim().toLowerCase();
  if (needle.length < 2) return [];
  return pages
    .filter((p) => p.id !== excludeId && !p.deletedAt)
    .filter((p) => {
      const title = p.title.toLowerCase();
      return title.includes(needle) || needle.includes(title);
    })
    .sort((a, b) => a.title.length - b.title.length)
    .slice(0, limit);
}

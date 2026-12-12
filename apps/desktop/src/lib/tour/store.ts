// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  initialProgress,
  parseProgress,
  serializeProgress,
  type TourProgress,
} from '@notebarn/guide-content';
import * as React from 'react';

/** A small store that React can follow: a value, a way to change it, and who to tell. */
function createStore<T>(initial: T, onChange?: (value: T) => void) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((current: T) => T)) {
      const resolved = typeof next === 'function' ? (next as (current: T) => T)(value) : next;
      if (Object.is(resolved, value)) return;
      value = resolved;
      onChange?.(value);
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const KEY = 'notebarn_tour';

function readStored(): TourProgress {
  try {
    return parseProgress(localStorage.getItem(KEY));
  } catch {
    return initialProgress();
  }
}

/**
 * Where the person is with the tour. It lives in this computer's local settings and nowhere else:
 * the tour sends nothing and records nothing about anyone.
 */
export const tourProgress = createStore<TourProgress>(readStored(), (value) => {
  try {
    localStorage.setItem(KEY, serializeProgress(value));
  } catch {
    // Without storage the tour still works; it just forgets its place next time.
  }
});

/** What is on screen for the tour and help right now. Not remembered. */
export interface TourUi {
  /** The card that asks "Take a 3 minute tour?", and whether it is the last time we ask. */
  offer: 'first' | 'last' | null;
  /** Asks before the tour moves a person with their own work into the sample workspace. */
  confirmStart: boolean;
  /** The "You're set" card. */
  finished: boolean;
  /** Setting the sample workspace up. */
  busy: boolean;
  problem: string | null;
  help: boolean;
  /** The guide, open at an article and a section. */
  guide: { article: string; section: string | null } | null;
  shortcuts: boolean;
  /** The workspace to go back to after the tour. */
  returnWorkspaceId: string | null;
}

export const tourUi = createStore<TourUi>({
  offer: null,
  confirmStart: false,
  finished: false,
  busy: false,
  problem: null,
  help: false,
  guide: null,
  shortcuts: false,
  returnWorkspaceId: null,
});

export function patchTourUi(patch: Partial<TourUi>): void {
  tourUi.set((current) => ({ ...current, ...patch }));
}

export function useTourProgress(): TourProgress {
  return React.useSyncExternalStore(tourProgress.subscribe, tourProgress.get);
}

export function useTourUi(): TourUi {
  return React.useSyncExternalStore(tourUi.subscribe, tourUi.get);
}

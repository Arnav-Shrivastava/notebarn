// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Things a person can do that the tour notices. The app raises one when it happens (from the
 * database call that made it, or from the screen that showed it), and a step is done when all of
 * its goals have been seen.
 */
export const TOUR_SIGNALS = [
  'paper-added',
  'highlight-noted',
  'page-written',
  'page-linked',
  'card-added',
  'paper-on-canvas',
  'cards-connected',
  'citation-inserted',
  'bibliography-shown',
  'style-switched',
  'references-checked',
  'result-read',
  'backup-made',
  'ai-settings-opened',
] as const;

export type TourSignal = (typeof TOUR_SIGNALS)[number];

export function isTourSignal(value: unknown): value is TourSignal {
  return typeof value === 'string' && (TOUR_SIGNALS as readonly string[]).includes(value);
}

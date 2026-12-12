// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * What the rest of the app can ask of the tour: open the help, start or resume the tour, show the
 * offer. The tour host fills these in when it mounts; until then each one does nothing.
 */
export interface TourController {
  openHelp(): void;
  openGuide(article?: string, section?: string | null): void;
  openShortcuts(): void;
  startTour(): void;
  resumeTour(): void;
  /** Shows the "Take a 3 minute tour?" card, for the first run. */
  offerTour(): void;
  restoreSample(): void;
  deleteSample(): void;
  /** Moves the keyboard to the tour card, from wherever it is. */
  focusCard(): void;
}

const none = () => undefined;

export const tourController: TourController = {
  openHelp: none,
  openGuide: none,
  openShortcuts: none,
  startTour: none,
  resumeTour: none,
  offerTour: none,
  restoreSample: none,
  deleteSample: none,
  focusCard: none,
};

export function installTourController(actions: TourController): () => void {
  Object.assign(tourController, actions);
  return () =>
    Object.assign(tourController, {
      ...Object.fromEntries(Object.keys(actions).map((k) => [k, none])),
    });
}

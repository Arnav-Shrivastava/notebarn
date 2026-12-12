// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Whether the person has seen what a single-paper lookup sends. It is asked once per session
 * (before the first request) and never again if they chose "Don't ask again for single papers".
 * A run over the library or several papers always asks, whatever is remembered here.
 */
const KEY = 'notebarn.discovery.skip_single_paper_notice';

let seenThisSession = false;

export function singlePaperNoticeDue(): boolean {
  if (seenThisSession) return false;
  try {
    return window.localStorage.getItem(KEY) !== 'yes';
  } catch {
    return true;
  }
}

export function noteSinglePaperNoticeSeen(dontAskAgain: boolean): void {
  seenThisSession = true;
  if (!dontAskAgain) return;
  try {
    window.localStorage.setItem(KEY, 'yes');
  } catch {
    // Not remembered; it will ask again next session, which is the safe direction.
  }
}

/** For tests: forget that the notice was seen. */
export function resetSinglePaperNotice(): void {
  seenThisSession = false;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

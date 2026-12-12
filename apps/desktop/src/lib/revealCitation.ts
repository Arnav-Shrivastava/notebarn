// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

const WAIT_MS = 4000;
const STEP_MS = 100;

/**
 * Scrolls the page that just opened to the first citation of a reference and puts focus on it. A
 * page loads a moment after it opens, so this looks for the citation for a few seconds and then
 * gives up quietly: the page is open either way.
 */
export function revealCitation(referenceId: string): void {
  const started = Date.now();
  const look = () => {
    const chips = document.querySelectorAll<HTMLElement>('[data-testid="citation-chip"]');
    const chip = [...chips].find((c) => c.dataset.referenceId === referenceId);
    if (chip) {
      chip.scrollIntoView({ block: 'center' });
      chip.focus({ preventScroll: true });
      return;
    }
    if (Date.now() - started < WAIT_MS) window.setTimeout(look, STEP_MS);
  };
  window.setTimeout(look, STEP_MS);
}

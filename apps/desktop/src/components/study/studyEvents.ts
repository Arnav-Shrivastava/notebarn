// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

const STUDY_CHANGED = 'notebarn:study-changed';

/** Tells the study screens that a deck or a card changed somewhere else. */
export function notifyStudyChanged() {
  window.dispatchEvent(new CustomEvent(STUDY_CHANGED));
}

export function onStudyChanged(listener: () => void): () => void {
  window.addEventListener(STUDY_CHANGED, listener);
  return () => window.removeEventListener(STUDY_CHANGED, listener);
}

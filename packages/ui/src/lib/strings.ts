// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The few words these components say themselves. English by default; the app replaces them with
 * the ones from its message catalogue when it starts.
 */
export const uiStrings = {
  close: 'Close',
  closeToast: 'Close toast',
  breadcrumb: 'Breadcrumb',
  /** Radix puts the keys that reach the list where `{hotkey}` is. */
  notifications: 'Notifications ({hotkey})',
  notification: 'Notification',
};

export function setUiStrings(strings: Partial<typeof uiStrings>): void {
  Object.assign(uiStrings, strings);
}

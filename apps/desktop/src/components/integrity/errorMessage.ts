// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from '../../lib/i18n';

/**
 * The words to show for a failed call. In the app a failure arrives as a plain `{ code, message }`
 * object that the Rust side wrote to say what happened and what to do next; in the browser preview
 * it is an `Error`. A bare `String(error)` shows "[object Object]" for the first, so it is not used.
 */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return t('integrity.error_generic');
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { importMessages } from '@notebarn/core';
import { setUiStrings } from '@notebarn/ui';
import { t } from './i18n';

/**
 * Hands the shared packages their words from the catalogue. They have English of their own, so
 * this only matters once there is a translation.
 */
export function installPackageText(): void {
  setUiStrings({
    close: t('shared.close'),
    closeToast: t('shared.close_toast'),
    breadcrumb: t('shared.breadcrumb'),
    // `{hotkey}` is left for the component to fill.
    notifications: t('shared.notifications'),
    notification: t('shared.notification'),
  });
  importMessages.emptyTable = (title) => t('shared.import_empty_table', { title });
  importMessages.unreadProperties = (title, names) =>
    t('shared.import_unread_properties', { title, names });
  importMessages.unmatchedPages = (count, title) =>
    t('shared.import_unmatched_pages', { count, title });
}

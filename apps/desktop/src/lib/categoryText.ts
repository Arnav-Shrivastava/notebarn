// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type MessageKey, t } from './i18n';

/**
 * The heading for a group of commands, blocks or templates. The group itself is named in English
 * in the code, because it is also how the items are sorted.
 */
export const categoryText = (category: string) => t(`category.${category}` as MessageKey);

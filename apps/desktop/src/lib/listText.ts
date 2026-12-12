// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { language, PSEUDO_LANGUAGE } from './i18n';

const joiner = new Intl.ListFormat(language === PSEUDO_LANGUAGE ? 'en' : language, {
  type: 'conjunction',
});

/** Names joined as the language joins them: "a, b, and c". */
export const listText = (names: string[]) => joiner.format(names);

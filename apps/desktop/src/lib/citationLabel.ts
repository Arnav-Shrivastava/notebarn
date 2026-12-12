// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type CitationSource, getCitationFormatter } from '@notebarn/citations';

/**
 * "Shannon, 1948": names a source on a chip that is not a citation, and is kept inside a citation
 * so that it stays readable if its source is deleted.
 */
export const shortLabel = (source: CitationSource, locator: string | null = null) =>
  getCitationFormatter('apa').formatInline(source, { locator });

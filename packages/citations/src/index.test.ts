// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CITATIONS_PACKAGE_NAME, getCitationsVersion } from './index';

describe('@notebarn/citations', () => {
  it('returns citations package metadata', () => {
    expect(CITATIONS_PACKAGE_NAME).toBe('@notebarn/citations');
    expect(getCitationsVersion()).toBe('0.1.0');
  });
});

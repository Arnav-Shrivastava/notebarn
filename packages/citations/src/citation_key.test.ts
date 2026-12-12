// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { generateBaseKey, generateCollisionSafeCitationKey } from './citation_key';

describe('citation_key generator', () => {
  it('generates authorYYYYtitleword by default', () => {
    const key = generateCollisionSafeCitationKey(
      'authorYYYYtitleword',
      [{ lastName: 'Fowler', firstName: 'Austin G.' }],
      '2012-10-15',
      'Surface codes: Towards practical large-scale quantum computation',
    );
    expect(key).toBe('fowler2012surface');
  });

  it('avoids collisions deterministically by appending a, b, c', () => {
    const existing = new Set(['lamport1978time']);
    const key1 = generateCollisionSafeCitationKey(
      'authorYYYYtitleword',
      [{ lastName: 'Lamport', firstName: 'Leslie' }],
      '1978',
      'Time, Clocks, and the Ordering of Events in a Distributed System',
      existing,
    );
    expect(key1).toBe('lamport1978timea');

    existing.add(key1);
    const key2 = generateCollisionSafeCitationKey(
      'authorYYYYtitleword',
      [{ lastName: 'Lamport', firstName: 'Leslie' }],
      '1978',
      'Time, Clocks, and the Ordering of Events in a Distributed System',
      existing,
    );
    expect(key2).toBe('lamport1978timeb');
  });

  it('supports authorYYYY and authorTitleYYYY patterns', () => {
    const creators = [{ lastName: 'Castro', firstName: 'Miguel' }];
    expect(
      generateBaseKey('authorYYYY', creators, '1999', 'Practical Byzantine Fault Tolerance'),
    ).toBe('castro1999');
    expect(
      generateBaseKey('authorTitleYYYY', creators, '1999', 'Practical Byzantine Fault Tolerance'),
    ).toBe('castropractical1999');
  });
});

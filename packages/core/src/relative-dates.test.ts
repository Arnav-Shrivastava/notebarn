// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isDateToken, localDay, resolveDateToken, resolveDateValue } from './relative-dates';

describe('relative dates', () => {
  const friday = '2026-11-20';

  it('resolves days and offsets from today', () => {
    expect(resolveDateToken('@today', friday)).toBe('2026-11-20');
    expect(resolveDateToken('@yesterday', friday)).toBe('2026-11-19');
    expect(resolveDateToken('@tomorrow', friday)).toBe('2026-11-21');
    expect(resolveDateToken('@today+10', friday)).toBe('2026-11-30');
    expect(resolveDateToken('@today-20', friday)).toBe('2026-10-31');
  });

  it('runs the week from Monday to Sunday', () => {
    expect(resolveDateToken('@week_start', friday)).toBe('2026-11-16');
    expect(resolveDateToken('@week_end', friday)).toBe('2026-11-22');
    expect(resolveDateToken('@week_start', '2026-11-16')).toBe('2026-11-16');
    expect(resolveDateToken('@week_end', '2026-11-16')).toBe('2026-11-22');
    expect(resolveDateToken('@week_start', '2026-11-22')).toBe('2026-11-16');
    expect(resolveDateToken('@week_end', '2026-11-22')).toBe('2026-11-22');
  });

  it('handles month ends, December and leap years', () => {
    expect(resolveDateToken('@month_end', '2026-12-05')).toBe('2026-12-31');
    expect(resolveDateToken('@month_end', '2028-02-10')).toBe('2028-02-29');
    expect(resolveDateToken('@month_start', friday)).toBe('2026-11-01');
  });

  it('does not resolve fixed dates or unknown tokens', () => {
    expect(resolveDateToken('2026-11-20', friday)).toBeNull();
    expect(resolveDateToken('@someday', friday)).toBeNull();
    expect(resolveDateToken('@today+', friday)).toBeNull();
    expect(resolveDateToken('@today5', friday)).toBeNull();
    expect(resolveDateValue('2026-11-20', friday)).toBe('2026-11-20');
    expect(resolveDateValue('@today', friday)).toBe('2026-11-20');
  });

  it('recognises tokens and reads the local day', () => {
    expect(isDateToken('@today')).toBe(true);
    expect(isDateToken('2026-11-20')).toBe(false);
    expect(localDay(new Date(2026, 10, 5, 23, 59))).toBe('2026-11-05');
  });
});

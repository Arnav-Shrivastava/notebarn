// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads plain rows and drops a trailing blank line', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('reads quoted cells with commas, doubled quotes and line breaks', () => {
    const csv = 'Name,Notes\r\n"Smith, J.","He said ""hi""\nthen left"\r\n';
    expect(parseCsv(csv)).toEqual([
      ['Name', 'Notes'],
      ['Smith, J.', 'He said "hi"\nthen left'],
    ]);
  });

  it('ignores a byte-order mark and keeps empty cells', () => {
    expect(parseCsv('﻿a,b,c\n1,,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ]);
  });

  it('handles an empty input', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { splitFrontmatter } from './frontmatter';

describe('splitFrontmatter', () => {
  it('returns the note unchanged when there is no frontmatter', () => {
    const result = splitFrontmatter('# Title\n\nBody');
    expect(result.data).toEqual({});
    expect(result.body).toBe('# Title\n\nBody');
  });

  it('reads values, quoted values, inline lists and dash lists', () => {
    const note = [
      '---',
      'title: Notes on attention',
      'author: "Ada Lovelace"',
      "status: 'draft'",
      'tags: [ml, reading]',
      'aliases:',
      '  - Transformers',
      '  - Attention',
      '---',
      'Body text',
    ].join('\n');
    const result = splitFrontmatter(note);
    expect(result.data).toEqual({
      title: 'Notes on attention',
      author: 'Ada Lovelace',
      status: 'draft',
      tags: ['ml', 'reading'],
      aliases: ['Transformers', 'Attention'],
    });
    expect(result.body).toBe('Body text');
    expect(result.unparsed).toEqual([]);
  });

  it('keeps the text of values it cannot read and says which keys', () => {
    const note = [
      '---',
      'meta:',
      '  nested: 1',
      '  other: 2',
      'summary: |',
      '  line one',
      '  line two',
      '---',
      'x',
    ].join('\n');
    const result = splitFrontmatter(note);
    expect(result.unparsed).toEqual(['meta', 'summary']);
    expect(result.data.summary).toBe('line one\nline two');
    expect(String(result.data.meta)).toContain('nested: 1');
  });

  it('does not treat a horizontal rule in the body as frontmatter', () => {
    const result = splitFrontmatter('Intro\n\n---\n\nMore');
    expect(result.data).toEqual({});
    expect(result.body).toBe('Intro\n\n---\n\nMore');
  });

  it('copes with Windows line endings and an unclosed block', () => {
    expect(splitFrontmatter('---\r\ntitle: A\r\n---\r\nBody').data.title).toBe('A');
    const unclosed = splitFrontmatter('---\ntitle: A\nBody');
    expect(unclosed.data).toEqual({});
  });
});

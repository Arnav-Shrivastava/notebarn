// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findings } from './check-public.mjs';

// Written in pieces so that this file holds none of the things it tests for.
const join = (...parts) => parts.join('');
const rules = (text) => findings('x', text).map((f) => f.rule);

test('finds home folders, personal addresses and private host names', () => {
  for (const text of [
    join('C:', '\\Users\\', 'jsmith\\Documents'),
    join('file:///c:/Users/', 'jsmith/x.md'),
    join('"/home/', 'jsmith/project"'),
    join('jane.roe@', 'gmail.com'),
    join('https://api.', 'notebarn.in/v1'),
    join('team.', 'cloudflareaccess.com'),
    join('app.example.', 'workers.dev'),
  ]) {
    assert.equal(rules(text).length, 1, text);
  }
});

test('allows placeholders and the public addresses', () => {
  for (const text of [
    'C:/Users/someone/secret.txt',
    'C:\\\\Users\\\\Name\\\\Zotero',
    'C:\\Users\\<name>\\x',
    'https://notebarn.in and https://www.notebarn.in',
    'hello@notebarn.in, reader@example.org',
    'https://your-project.pages.dev',
    '*.cloudflareaccess.com',
    'apps/desktop/home/page.tsx',
  ]) {
    assert.deepEqual(rules(text), [], text);
  }
});

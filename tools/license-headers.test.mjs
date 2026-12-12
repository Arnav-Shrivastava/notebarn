// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addHeader, hasHeader, needsHeader } from './license-headers.mjs';

test('adds the header in the comment style of the language', () => {
  for (const path of ['a.rs', 'a.ts', 'a.css', 'a.sql', 'a.py', 'a.html']) {
    const text = addHeader(path, 'body\n');
    assert.ok(hasHeader(text), path);
    assert.ok(text.endsWith('\nbody\n'), path);
  }
  assert.ok(addHeader('a.css', '').startsWith('/* SPDX-FileCopyrightText'));
  assert.ok(addHeader('a.sql', '').startsWith('-- SPDX-FileCopyrightText'));
});

test('keeps a shebang or doctype on the first line', () => {
  for (const first of ['#!/usr/bin/env node', '<!doctype html>']) {
    const path = first.startsWith('#!') ? 'a.mjs' : 'a.html';
    const text = addHeader(path, `${first}\nbody\n`);
    assert.equal(text.split('\n')[0], first);
    assert.ok(hasHeader(text));
  }
});

test('does not count a header that only appears further down', () => {
  assert.equal(hasHeader(`${'\n'.repeat(10)}${addHeader('a.ts', '')}`), false);
});

test('covers our source and leaves other people’s and generated files alone', () => {
  assert.ok(needsHeader('apps/desktop/src/App.tsx'));
  assert.ok(needsHeader('apps/desktop/src-tauri/migrations/0001_initial_schema.sql'));
  assert.equal(needsHeader('apps/desktop/public/pdf.worker.min.mjs'), false);
  assert.equal(needsHeader('apps/landing/assets/css/tailwind.css'), false);
  assert.equal(needsHeader('packages/core/src/generated/types.ts'), false);
  assert.equal(needsHeader('apps/desktop/src-tauri/resources/csl/styles/apa.csl'), false);
  assert.equal(needsHeader('README.md'), false);
});

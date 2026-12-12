// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claims } from './check-release-claims.mjs';

test('finds a claim that the builds are signed or notarised', () => {
  for (const line of [
    'Download the signed installers.',
    'The release builds are notarised.',
    'Notebarn is code-signed.',
    'Our verified publisher name appears.',
    'Trusted by Windows and macOS.',
    'The macOS app is signed and notarized.',
    'We do not track you. Every download is code-signed.',
  ]) {
    assert.equal(claims(line).length, 1, line);
  }
});

test('allows saying that they are not, and the update signature', () => {
  for (const line of [
    'Release builds are not code-signed, so Windows and macOS will warn you the first time.',
    'v1.0 ships unsigned and un-notarised.',
    'Nowhere may the app say the builds are signed.',
    'This is not notarisation: nothing is notarised.',
    'The update signature is signed with a free update key.',
    'It stops working without a code-signed publisher.',
  ]) {
    assert.deepEqual(claims(line), [], line);
  }
});

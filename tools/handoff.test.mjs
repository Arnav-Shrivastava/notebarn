// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The hand-off documents must say what ADR 0012 decided, and must not promise what nobody can keep.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

test('the README says the project is not actively developed, with the license from LICENSE', () => {
  assert.match(read('LICENSE'), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
  const readme = read('README.md');
  assert.match(readme.slice(0, 600), /\*\*Notebarn is not actively developed\.\*\* It is released under GPL-3\.0-or-later; forks and community maintenance are welcome\./);
});

test('ADR 0012 records option B and the code agrees with it', () => {
  const adr = read('docs/adr/0012-handoff.md');
  assert.match(adr, /^\*\*B\.\*\*$/m);
  assert.match(adr, /IN_APP_INSTALL/);
  assert.match(read('apps/desktop/src-tauri/src/update/mod.rs'), /pub const IN_APP_INSTALL: bool = false;/);
  assert.match(read('INSTALL.md'), /Version 1\.0 never installs an update itself/);
});

test('GOVERNANCE.md says there is no active maintainer and that the way on is a fork', () => {
  const governance = read('GOVERNANCE.md');
  assert.match(governance, /no active maintainer/i);
  assert.match(governance, /repository is archived/i);
  assert.match(governance, /## Carrying it on/);
  assert.doesNotMatch(governance, /within \d+ days/i);
});

test('SECURITY.md says nobody reads reports and gives no address', () => {
  const security = read('SECURITY.md');
  assert.match(security, /Nobody reads security reports/);
  assert.doesNotMatch(security, /@notebarn\.in|Report a vulnerability/);
});

test('no page that people read gives a security or contact address', () => {
  for (const file of ['README.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'TRADEMARK.md', 'docs/handoff.md']) {
    assert.doesNotMatch(read(file), /(security|hello)@notebarn/, file);
  }
});

test('CONTRIBUTING.md does not promise a review time', () => {
  assert.doesNotMatch(read('CONTRIBUTING.md'), /reply within|first reply/i);
});

test('docs/handoff.md lists every asset and a survival setup', () => {
  const handoff = read('docs/handoff.md');
  for (const asset of [
    '**GitHub repository**',
    '**The update key**',
    '**The `release` environment**',
    '**The domain `notebarn.in`**',
    '**Cloudflare account**',
    '**The security mailbox route**',
    '**GitHub private vulnerability reporting**',
    '**GitHub Releases**',
  ]) {
    assert.ok(handoff.includes(asset), asset);
  }
  assert.match(handoff, /DNS/);
  assert.match(handoff, /## Transfer the repository/);
  assert.match(handoff, /## The simplest survival setup/);
  assert.match(handoff, /GitHub Pages/);
  assert.match(handoff, /GitHub Releases/);
  // It is public: no key, token, password or private address belongs in it.
  assert.doesNotMatch(handoff, /[A-Za-z0-9+/]{60,}/);
  assert.doesNotMatch(handoff, /@(gmail|outlook|hotmail|yahoo)\./i);
});

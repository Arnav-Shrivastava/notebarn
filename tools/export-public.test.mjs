// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { exportPublic } from './export-public.mjs';

const work = mkdtempSync(join(tmpdir(), 'notebarn-export-'));
after(() => rmSync(work, { recursive: true, force: true }));

const source = join(work, 'source');
const git = (cwd, ...args) => execFileSync('git', args, { cwd }).toString().trim();
// Hooks of the machine running the test must not run in the throwaway repository.
const commit = (message) =>
  git(
    source,
    ...['-c', 'user.name=Private Person', '-c', 'user.email=private@example.org'],
    ...['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=no-hooks'],
    ...['commit', '--quiet', '-m', message],
  );

execFileSync('git', ['init', '--quiet', '--initial-branch=main', source]);
for (const content of ['one', 'two']) {
  writeFileSync(join(source, 'file.txt'), content);
  git(source, 'add', '.');
  commit(content);
}
const email = '1+someone@users.noreply.github.com';

test('exports one parentless commit with the same files and only the noreply author', () => {
  const target = join(work, 'public.git');
  const refsBefore = git(source, 'show-ref');
  exportPublic({ source, target, email, from: 'main' });

  assert.equal(git(target, 'rev-list', '--all', '--count'), '1');
  assert.equal(git(target, 'rev-parse', 'main^{tree}'), git(source, 'rev-parse', 'main^{tree}'));
  assert.equal(git(target, 'log', '--format=%ae %ce %s'), `${email} ${email} Initial public release`);
  assert.equal(git(source, 'show-ref'), refsBefore);
});

test('refuses a personal address and a folder that is not empty', () => {
  assert.throws(
    () => exportPublic({ source, target: join(work, 'a.git'), email: 'private@example.org' }),
    /noreply/,
  );
  assert.throws(() => exportPublic({ source, target: source, email }), /not empty/);
});

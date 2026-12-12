// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findings } from './check-addresses.mjs';
import { REPO_NAME, REPO_OWNER, REPO_SLUG, REPO_URL, UPDATE_ENDPOINT } from './repository.mjs';

// The forbidden strings are assembled here so that this file does not contain them either.
const archiveName = ['note', 'barn', '-', 'arch', 'ive'].join('');
const old = ['arch', 'ive'].join('');
const rules = (text) => findings('x.md', text).map((f) => f.rule);

test('the repository address is accepted in every form the project uses', () => {
  for (const text of [
    REPO_URL,
    `${REPO_URL}/releases/latest`,
    `gh attestation verify f --repo ${REPO_SLUG}`,
    `if: github.repository == '${REPO_OWNER}/${REPO_NAME}'`,
    `/if: github\\.repository == '${REPO_OWNER}\\/${REPO_NAME}'/`,
    `@${REPO_OWNER}`,
    `https://github.com/${REPO_OWNER}`,
  ]) {
    assert.deepEqual(rules(text), [], text);
  }
});

test('the private archive repository is refused by name and by address', () => {
  assert.ok(rules(`the repository was renamed ${archiveName}`).length > 0);
  assert.ok(rules(`${REPO_URL}-${old}`).length > 0);
  assert.ok(rules(`https://github.com/${REPO_OWNER}/${archiveName}/issues`).length > 0);
});

test('another repository of the owner, or a different spelling of this one, is refused', () => {
  assert.ok(rules(`https://github.com/${REPO_OWNER}/other-project`).length > 0);
  assert.ok(rules(`${REPO_OWNER}/${REPO_NAME}.git-backup`).length > 0);
  assert.ok(rules(`https://github.com/${REPO_OWNER}/NoteBarn`).length > 0);
});

test('pull request numbers and commit hashes of the old repository are refused', () => {
  assert.ok(rules(`fixed in ${old} PR 82`).length > 0);
  assert.ok(rules(`merged as ${old} PRs 97, 99`).length > 0);
  assert.ok(rules(`the commit \`${old}@32fe2f0\``).length > 0);
});

test('a report names the file, the line and the rule', () => {
  const [hit] = findings('docs/x.md', `one\ntwo ${archiveName}`);
  assert.equal(hit.path, 'docs/x.md');
  assert.equal(hit.line, 2);
  assert.match(hit.rule, /private archive/);
});

test('the single constant agrees with the files that cannot import it', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const tauri = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'));
  assert.deepEqual(tauri.plugins.updater.endpoints, [UPDATE_ENDPOINT]);
  assert.match(read('apps/desktop/src-tauri/Cargo.toml'), new RegExp(`repository = "${REPO_URL}"`));
  assert.match(read('apps/desktop/src-tauri/src/update/mod.rs'), new RegExp(`"${REPO_URL}/releases"`));
  assert.match(read('.github/workflows/release.yml'), new RegExp(`github.repository == '${REPO_SLUG}'`));
  assert.match(read('.github/CODEOWNERS'), new RegExp(`@${REPO_OWNER}`));
  assert.equal(JSON.parse(read('package.json')).repository.url, `git+${REPO_URL}.git`);
  assert.equal(JSON.parse(read('apps/desktop/package.json')).repository.url, `git+${REPO_URL}.git`);
});

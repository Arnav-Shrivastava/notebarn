// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The release steps, and the rules the release workflow must keep.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkTag,
  compareVersions,
  copyResources,
  installersIn,
  manifest,
  publishPlan,
  releaseNotes,
  sums,
  versionOfTag,
} from './release.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n');

function releaseFolder(version = '1.2.3') {
  const folder = mkdtempSync(join(tmpdir(), 'release-test-'));
  for (const name of [
    `Notebarn_${version}_x64-setup.exe`,
    `Notebarn_${version}_x64-portable.zip`,
    `Notebarn_${version}_universal.dmg`,
  ]) {
    writeFileSync(join(folder, name), `contents of ${name}`);
    writeFileSync(join(folder, `${name}.sig`), `signature-of-${name}\n`);
  }
  return folder;
}

test('only release tags are accepted, and they must match every version field', () => {
  assert.equal(versionOfTag('v1.2.3'), '1.2.3');
  assert.equal(versionOfTag('v1.2.3-beta.1'), '1.2.3-beta.1');
  for (const wrong of ['1.2.3', 'v1.2', 'v1.2.3-nightly', 'update-beta', 'v1.2.3; rm -rf .', undefined]) {
    assert.throws(() => versionOfTag(wrong), /not a release tag/);
  }
  const fields = [['a.json', '1.2.3'], ['b.toml', '1.2.2']];
  assert.throws(() => checkTag('v1.2.3', fields), /b\.toml says 1\.2\.2/);
  assert.equal(checkTag('v1.2.3', [['a.json', '1.2.3']]), '1.2.3');
});

test('the version fields of this repository agree', () => {
  const version = JSON.parse(read('package.json')).version;
  assert.equal(checkTag(`v${version}`), version);
});

test('versions are ordered as releases are', () => {
  const ordered = ['0.9.0', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.10.0'];
  for (let i = 1; i < ordered.length; i += 1) {
    assert.ok(compareVersions(ordered[i - 1], ordered[i]) < 0, `${ordered[i - 1]} < ${ordered[i]}`);
    assert.ok(compareVersions(ordered[i], ordered[i - 1]) > 0);
  }
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
});

test('SHA256SUMS lists every download and not the signatures', () => {
  const folder = releaseFolder();
  const lines = sums(folder).trimEnd().split('\n');
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const [hash, name] = line.split('  ');
    assert.equal(hash, createHash('sha256').update(readFileSync(join(folder, name))).digest('hex'));
    assert.ok(!name.endsWith('.sig'));
  }
});

test('the update manifest names the installers, their signatures and this release', () => {
  const folder = releaseFolder();
  const data = manifest({ folder, tag: 'v1.2.3', date: new Date('2026-01-02T03:04:05Z') });
  assert.equal(data.version, '1.2.3');
  assert.equal(data.pub_date, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(Object.keys(data.platforms).sort(), ['darwin-aarch64', 'darwin-x86_64', 'windows-x86_64']);
  const windows = data.platforms['windows-x86_64'];
  assert.equal(windows.signature, 'signature-of-Notebarn_1.2.3_x64-setup.exe');
  assert.equal(
    windows.url,
    'https://github.com/Arnav-Shrivastava/notebarn/releases/download/v1.2.3/Notebarn_1.2.3_x64-setup.exe',
  );
});

test('a manifest is refused when an installer or its signature is missing or of another version', () => {
  const folder = releaseFolder('1.2.2');
  assert.throws(() => manifest({ folder, tag: 'v1.2.3' }), /Missing/);
  const empty = mkdtempSync(join(tmpdir(), 'release-test-'));
  writeFileSync(join(empty, 'Notebarn_1.2.3_x64-setup.exe'), 'x');
  assert.throws(() => manifest({ folder: empty, tag: 'v1.2.3', allowMissing: true }), /has no signature/);
});

test('a release is made public only after every file is in it', () => {
  const folder = releaseFolder();
  const plan = publishPlan({ folder, tag: 'v1.2.3' });
  const [create, publish, channel] = plan;
  assert.ok(create.includes('--draft') && create.includes('--verify-tag'));
  for (const name of [...installersIn(folder), 'SHA256SUMS', 'latest.json']) {
    assert.ok(create.includes(join(folder, name)), name);
  }
  assert.ok(publish.includes('--draft=false') && publish.includes('--latest'));
  assert.deepEqual(channel.slice(0, 4), ['release', 'upload', 'update-beta', join(folder, 'beta.json')]);
});

test('a pre-release stays off the stable channel and never moves the beta channel back', () => {
  const folder = releaseFolder('1.3.0-beta.1');
  const plan = publishPlan({ folder, tag: 'v1.3.0-beta.1' });
  assert.ok(plan[0].includes('--prerelease'));
  assert.ok(!plan[0].includes(join(folder, 'latest.json')), 'latest.json is the stable channel');
  assert.ok(plan[1].includes('--latest=false'));
  const older = publishPlan({ folder: releaseFolder(), tag: 'v1.2.3', publishedBetaVersion: '1.3.0-beta.1' });
  assert.equal(older.length, 2, 'an older stable release does not replace a newer beta');
});

test('the release notes say the builds are not code-signed and how to check them', () => {
  const notes = releaseNotes('v1.2.3');
  assert.match(notes, /not code-signed/);
  assert.match(notes, /blob\/v1\.2\.3\/INSTALL\.md/);
  assert.match(notes, /certutil -hashfile <file> SHA256/);
  assert.match(notes, /shasum -a 256 <file>/);
});

test('a release and its candidates publish the notes written for that version', () => {
  const root = mkdtempSync(join(tmpdir(), 'release-test-'));
  mkdirSync(join(root, 'docs/release-notes'), { recursive: true });
  writeFileSync(join(root, 'docs/release-notes/v1.2.3.md'), '## Known limitations\r\n');
  for (const tag of ['v1.2.3', 'v1.2.3-rc.1', 'v1.2.3-beta.2']) {
    assert.match(releaseNotes(tag, 'o/r', root), /not code-signed[\s\S]+## Known limitations\n/);
  }
  assert.doesNotMatch(releaseNotes('v1.2.4', 'o/r', root), /Known limitations/);
});

test('the portable copy gets every file the installer bundles', () => {
  const config = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'));
  const from = join(ROOT, 'apps/desktop/src-tauri');
  const to = mkdtempSync(join(tmpdir(), 'release-test-'));
  const withoutModel = structuredClone(config);
  // The model is downloaded at build time, so a clean checkout may not have it.
  delete withoutModel.bundle.resources['resources/models/bge-small-en-v1.5/*'];
  mkdirSync(to, { recursive: true });
  copyResources(withoutModel, from, to);
  assert.ok(existsSync(join(to, 'LICENSE')));
  assert.ok(existsSync(join(to, 'THIRD_PARTY_LICENSES')));
  assert.ok(readdirSync(join(to, 'resources/csl/styles')).length > 0);
});

test('the release workflow runs for tags only, on this repository only', () => {
  const workflow = read('.github/workflows/release.yml');
  const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));
  assert.equal(triggers.replaceAll(/\s+/g, ' ').trim(), "on: push: tags: - 'v*'");
  assert.match(workflow, /if: github\.repository == 'Arnav-Shrivastava\/notebarn'/);
  assert.match(workflow, /needs: check/);
  assert.match(workflow, /needs: build/);
  assert.match(workflow, /merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
});

test('only the signing step can read the update key, and no paid secret is used', () => {
  const workflow = read('.github/workflows/release.yml');
  const secrets = [...workflow.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(secrets, ['GITHUB_TOKEN', 'TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD']);
  const steps = workflow.split('\n      - name: ');
  const holders = steps.filter((step) => step.includes('secrets.TAURI_SIGNING'));
  assert.equal(holders.length, 1);
  assert.match(holders[0], /run: node tools\/release\.mjs sign\n/);
  // The key is not in a job-wide or workflow-wide environment.
  assert.doesNotMatch(workflow, /\n {4}env:|\nenv:/);
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));
  assert.match(publishJob, /\n {4}environment: release\n/);
  assert.match(publishJob, /--ignore-scripts/);
});

test('no other workflow can read a release secret, and every action is pinned to a commit', () => {
  const folder = join(ROOT, '.github/workflows');
  for (const name of readdirSync(folder)) {
    const workflow = read(`.github/workflows/${name}`);
    if (name !== 'release.yml') {
      assert.doesNotMatch(workflow, /secrets\.(TAURI|APPLE|WINDOWS)/, name);
      assert.doesNotMatch(workflow, /pull_request_target/, name);
    }
    for (const [, action] of workflow.matchAll(/uses: ([^\s#]+)/g)) {
      assert.match(action, /@[0-9a-f]{40}$/, `${name}: ${action}`);
    }
  }
});

test('macOS builds use the ad-hoc setting, and no certificate setting exists', () => {
  const config = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'));
  assert.equal(config.bundle.macOS.signingIdentity, '-');
  assert.equal(config.bundle.windows?.certificateThumbprint, undefined);
  assert.equal(config.bundle.windows?.signCommand, undefined);
});

test('the update public key is the one the secret scanner is told about, and no private key is tracked', () => {
  const config = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'));
  const pubkey = Buffer.from(config.plugins.updater.pubkey, 'base64').toString('utf8');
  assert.match(pubkey, /^untrusted comment: minisign public key: [0-9A-F]{16}\n/);
  const id = /public key: ([0-9A-F]{16})/.exec(pubkey)[1];
  assert.match(read('.gitleaks.toml'), new RegExp(`\\^${id}\\$`));

  // A Tauri private key file starts with this text, base64-encoded. No tracked file may.
  const marker = Buffer.from('untrusted comment: rsign encrypted secret key').toString('base64').slice(0, 40);
  let tracked = '';
  try {
    tracked = execFileSync('git', ['grep', '-l', '-F', marker], { cwd: ROOT, encoding: 'utf8' });
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  assert.equal(tracked, '');
});

test('both installer workflows give the pinned toolchain the targets of a universal Mac build', () => {
  // The toolchain action adds targets to "stable"; cargo builds with the version pinned here.
  assert.match(read('rust-toolchain.toml'), /channel = "\d+\.\d+\.\d+"/);
  for (const file of ['.github/workflows/release.yml', '.github/workflows/desktop-build.yml']) {
    assert.match(
      read(file),
      /if: runner\.os == 'macOS'\n\s+run: rustup target add aarch64-apple-darwin x86_64-apple-darwin\n/,
      file,
    );
  }
});

#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The steps of a release, used by `.github/workflows/release.yml` and by a maintainer on their own
// computer when GitHub Actions is not available (docs/releasing.md).
//
//   node tools/release.mjs check-tag v1.2.3     the tag matches every version field
//   node tools/release.mjs build                installers for this operating system
//   node tools/release.mjs sign                 the update signatures (needs the update key)
//   node tools/release.mjs manifest --tag v1.2.3   latest.json or beta.json for the updater
//   node tools/release.mjs sums                 SHA256SUMS
//   node tools/release.mjs publish --tag v1.2.3 [--dry-run]   the GitHub release
//
// Nothing here signs with a code-signing certificate: releases are not code-signed
// (docs/adr/0011-unsigned-releases.md).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_SLUG } from './repository.mjs';

export const REPOSITORY = REPO_SLUG;
/** The release whose only asset says what the newest build of the beta channel is. */
export const BETA_CHANNEL_TAG = 'update-beta';
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TAURI = join(ROOT, 'apps/desktop/src-tauri');
const TAG = /^v(\d+\.\d+\.\d+(?:-(?:beta|rc)\.\d+)?)$/;
const INSTALLERS = /(-setup\.exe|-portable\.zip|\.dmg)$/;

/** The version a release tag names, or an error that says what a tag looks like. */
export function versionOfTag(tag) {
  const match = TAG.exec(tag ?? '');
  if (!match) throw new Error(`"${tag}" is not a release tag: use v1.2.3, v1.2.3-beta.1 or v1.2.3-rc.1`);
  return match[1];
}

export const isPrerelease = (version) => version.includes('-');

/** Semantic version order: negative when `a` comes before `b`. */
export function compareVersions(a, b) {
  const parse = (text) => {
    const [core, ...pre] = text.split('-');
    return { core: core.split('.').map(Number), pre: pre.join('-') };
  };
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i += 1) {
    if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  }
  // A release comes after its own pre-releases.
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre.localeCompare(y.pre, 'en', { numeric: true });
}

/** Every place the version is written, as `[file, version]`. */
export function versionFields(root = ROOT) {
  const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8')).version;
  const cargo = readFileSync(join(root, 'apps/desktop/src-tauri/Cargo.toml'), 'utf8');
  return [
    ['package.json', json('package.json')],
    ['apps/desktop/package.json', json('apps/desktop/package.json')],
    ['apps/desktop/src-tauri/tauri.conf.json', json('apps/desktop/src-tauri/tauri.conf.json')],
    ['apps/desktop/src-tauri/Cargo.toml', /^version = "([^"]+)"/m.exec(cargo)?.[1]],
  ];
}

export function checkTag(tag, fields = versionFields()) {
  const version = versionOfTag(tag);
  const wrong = fields.filter(([, found]) => found !== version);
  if (wrong.length > 0) {
    const list = wrong.map(([file, found]) => `${file} says ${found}`).join(', ');
    throw new Error(`The tag is ${tag}, but ${list}. Change the version and tag again.`);
  }
  return version;
}

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** The files of a release that people download, by name. */
export function installersIn(folder) {
  return readdirSync(folder)
    .filter((name) => INSTALLERS.test(name))
    .sort();
}

/** `SHA256SUMS` in the format `shasum -c` reads. */
export function sums(folder, names = installersIn(folder)) {
  return names.map((name) => `${sha256(join(folder, name))}  ${name}\n`).join('');
}

/**
 * What the app's updater reads. The macOS and Windows entries both name a file and the signature the
 * update key gave it; the app installs in place only on Windows (docs/updater-design.md).
 */
export function manifest({ folder, tag, repository = REPOSITORY, date = new Date(), allowMissing = false }) {
  const version = versionOfTag(tag);
  const names = installersIn(folder);
  const platforms = {};
  const missing = [];
  for (const [keys, suffix] of [
    [['windows-x86_64'], '-setup.exe'],
    [['darwin-aarch64', 'darwin-x86_64'], '.dmg'],
  ]) {
    const name = names.find((candidate) => candidate.endsWith(suffix) && candidate.includes(`_${version}_`));
    if (!name) {
      missing.push(`*_${version}_*${suffix}`);
      continue;
    }
    const signatureFile = join(folder, `${name}.sig`);
    if (!existsSync(signatureFile)) throw new Error(`${name} has no signature: run "sign" first`);
    const entry = {
      signature: readFileSync(signatureFile, 'utf8').trim(),
      url: `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(name)}`,
    };
    for (const key of keys) platforms[key] = entry;
  }
  if (missing.length > 0 && !allowMissing) {
    throw new Error(`Missing ${missing.join(' and ')}. Pass --allow-missing to release without them.`);
  }
  return { version, pub_date: date.toISOString(), platforms };
}

/**
 * What a release page says: how to install and check a download, then what is in this version, from
 * `docs/release-notes/v1.2.3.md`. A beta or release candidate shows the notes of the version it
 * leads to.
 */
export function releaseNotes(tag, repository = REPOSITORY, root = ROOT) {
  const link = `https://github.com/${repository}/blob/${tag}/INSTALL.md`;
  const core = versionOfTag(tag).split('-')[0];
  const written = join(root, `docs/release-notes/v${core}.md`);
  const about = existsSync(written) ? [readFileSync(written, 'utf8').replaceAll('\r\n', '\n')] : [];
  return [
    'Notebarn is free and open source. Release builds are not code-signed, so Windows and macOS',
    'will warn you the first time. Read the install steps before you open a download:',
    '',
    link,
    '',
    'Check your download against `SHA256SUMS`:',
    '',
    '- Windows: `certutil -hashfile <file> SHA256`',
    '- macOS: `shasum -a 256 <file>`',
    '',
    'With the GitHub CLI you can also see which workflow run built a file:',
    '',
    `    gh attestation verify <file> --repo ${repository}`,
    '',
    ...about,
  ].join('\n');
}

/**
 * The `gh` calls that publish a release. It is created as a draft with every file and only then
 * made public, so nobody ever sees a half-uploaded release.
 */
export function publishPlan({ folder, tag, repository = REPOSITORY, publishedBetaVersion = null }) {
  const version = versionOfTag(tag);
  const prerelease = isPrerelease(version);
  const assets = [...installersIn(folder), 'SHA256SUMS'].map((name) => join(folder, name));
  // The stable channel reads `latest.json` from the newest release that is not a pre-release.
  if (!prerelease) assets.push(join(folder, 'latest.json'));
  const repo = ['--repo', repository];
  const plan = [
    [
      'release', 'create', tag, ...assets, ...repo, '--draft', '--verify-tag',
      '--title', `Notebarn ${version}`, '--notes-file', join(folder, 'NOTES.md'),
      ...(prerelease ? ['--prerelease'] : []),
    ],
    ['release', 'edit', tag, ...repo, '--draft=false', prerelease ? '--latest=false' : '--latest'],
  ];
  // The beta channel also gets stable releases, but is never moved back to an older version.
  if (!publishedBetaVersion || compareVersions(version, publishedBetaVersion) > 0) {
    plan.push(['release', 'upload', BETA_CHANNEL_TAG, join(folder, 'beta.json'), ...repo, '--clobber']);
  }
  return plan;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) {
    throw new Error(`${basename(command)} ${args[0] ?? ''} failed (${result.status ?? result.error?.message})`);
  }
}

const tauriCli = () => join(ROOT, 'apps/desktop/node_modules/@tauri-apps/cli/tauri.js');

function targetFolder() {
  return process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(TAURI, 'target');
}

function newest(folder, suffix, version) {
  const name = readdirSync(folder).find((n) => n.endsWith(suffix) && n.includes(`_${version}_`));
  if (!name) throw new Error(`No *_${version}_*${suffix} in ${folder}`);
  return join(folder, name);
}

/** Copies what `tauri.conf.json` bundles to where the installed app would find it. */
export function copyResources(config, from, to) {
  for (const [source, destination] of Object.entries(config.bundle.resources)) {
    if (source.endsWith('/*')) {
      const folder = join(from, source.slice(0, -2));
      mkdirSync(join(to, destination), { recursive: true });
      for (const name of readdirSync(folder)) {
        const file = join(folder, name);
        if (statSync(file).isFile()) cpSync(file, join(to, destination, name));
      }
    } else {
      mkdirSync(resolve(to, destination, '..'), { recursive: true });
      cpSync(join(from, source), join(to, destination));
    }
  }
}

const PORTABLE_NOTE = `Notebarn, portable copy

Run notebarn.exe. There is no installer and nothing is added to the Start menu.
Your library is NOT kept in this folder: it is in %APPDATA%\\Notebarn, the same
place the installed app uses.

Release builds are not code-signed, so Windows will warn you the first time.
Needs the Microsoft Edge WebView2 runtime (part of Windows 11 and of most
Windows 10 computers).

This copy does not update itself. Download the new zip from the release page.
`;

function buildPortable(version, out) {
  const config = JSON.parse(readFileSync(join(TAURI, 'tauri.conf.json'), 'utf8'));
  const name = `Notebarn_${version}_x64-portable`;
  const stage = join(tmpdir(), `notebarn-portable-${process.pid}`);
  const folder = join(stage, name);
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  cpSync(join(targetFolder(), 'release/notebarn.exe'), join(folder, 'notebarn.exe'));
  copyResources(config, TAURI, folder);
  writeFileSync(join(folder, 'PORTABLE.txt'), PORTABLE_NOTE.replaceAll('\n', '\r\n'));
  // Windows' own tar writes zip files; the one in Git for Windows does not.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  run(tar, ['-a', '-c', '-f', join(out, `${name}.zip`), '-C', stage, name]);
  rmSync(stage, { recursive: true, force: true });
}

function build(out) {
  const version = JSON.parse(readFileSync(join(TAURI, 'tauri.conf.json'), 'utf8')).version;
  mkdirSync(out, { recursive: true });
  const env = { ...process.env };
  const args = [tauriCli(), 'build'];
  if (process.platform === 'win32') {
    // The OCR engine is C++. Without this the program needs MSVCP140.dll, which Windows does not
    // have until somebody installs Microsoft's C++ runtime.
    env.RUSTFLAGS = `${env.RUSTFLAGS ?? ''} -C target-feature=+crt-static`.trim();
    args.push('--bundles', 'nsis');
  } else if (process.platform === 'darwin') {
    args.push('--target', 'universal-apple-darwin', '--bundles', 'dmg');
  } else {
    throw new Error('Releases are built on Windows and macOS only');
  }
  args.push('--', '--locked');
  run(process.execPath, args, { cwd: join(ROOT, 'apps/desktop'), env });

  if (process.platform === 'win32') {
    const setup = newest(join(targetFolder(), 'release/bundle/nsis'), '-setup.exe', version);
    cpSync(setup, join(out, basename(setup)));
    buildPortable(version, out);
  } else {
    const dmg = newest(join(targetFolder(), 'universal-apple-darwin/release/bundle/dmg'), '.dmg', version);
    cpSync(dmg, join(out, basename(dmg)));
  }
  console.log(`Built ${installersIn(out).join(', ')} in ${out}`);
}

/** Signs each download with the update key, binding the signature to the version. */
function sign(out) {
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY && !process.env.TAURI_SIGNING_PRIVATE_KEY_PATH) {
    throw new Error(
      'No update key. Set TAURI_SIGNING_PRIVATE_KEY or TAURI_SIGNING_PRIVATE_KEY_PATH, and its password.',
    );
  }
  const version = JSON.parse(readFileSync(join(TAURI, 'tauri.conf.json'), 'utf8')).version;
  // The portable copy never installs an update, so only the installers are signed.
  for (const name of installersIn(out).filter((n) => !n.endsWith('.zip'))) {
    run(process.execPath, [tauriCli(), 'signer', 'sign', '--app-version', version, resolve(out, name)], {
      // CI=true stops the CLI asking for a password on a terminal.
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    console.log(`Signed the update ${name}`);
  }
}

function publishedBetaVersion(repository) {
  const folder = join(tmpdir(), `notebarn-beta-${process.pid}`);
  rmSync(folder, { recursive: true, force: true });
  const found = spawnSync(
    'gh',
    ['release', 'download', BETA_CHANNEL_TAG, '--repo', repository, '--pattern', 'beta.json', '--dir', folder],
    { stdio: 'ignore' },
  );
  if (found.status !== 0) return null;
  const version = JSON.parse(readFileSync(join(folder, 'beta.json'), 'utf8')).version;
  rmSync(folder, { recursive: true, force: true });
  return version;
}

/** The beta channel's release exists before the first file is put in it. */
function ensureBetaChannel(repository) {
  const found = spawnSync('gh', ['release', 'view', BETA_CHANNEL_TAG, '--repo', repository], { stdio: 'ignore' });
  if (found.status === 0) return;
  run('gh', [
    'release', 'create', BETA_CHANNEL_TAG, '--repo', repository, '--prerelease', '--latest=false',
    '--title', 'Update channel: beta',
    '--notes', 'Not a release to download. The app reads beta.json here when the beta channel is chosen.',
  ]);
}

function publish(out, tag, repository, dryRun) {
  writeFileSync(join(out, 'NOTES.md'), releaseNotes(tag, repository));
  const needed = ['SHA256SUMS', 'beta.json', ...(isPrerelease(versionOfTag(tag)) ? [] : ['latest.json'])];
  const missing = needed.filter((name) => !existsSync(join(out, name)));
  if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')} in ${out}`);
  if (dryRun) {
    for (const args of publishPlan({ folder: out, tag, repository })) console.log(`gh ${args.join(' ')}`);
    return;
  }
  ensureBetaChannel(repository);
  const plan = publishPlan({ folder: out, tag, repository, publishedBetaVersion: publishedBetaVersion(repository) });
  for (const args of plan) run('gh', args);
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  const option = (name, fallback) => {
    const at = rest.indexOf(name);
    return at >= 0 ? rest[at + 1] : fallback;
  };
  const out = resolve(option('--out', join(ROOT, 'release-out')));
  const tag = option('--tag', command === 'check-tag' ? rest[0] : undefined);
  const repository = option('--repo', REPOSITORY);
  switch (command) {
    case 'check-tag':
      console.log(`${tag} matches version ${checkTag(tag)}`);
      break;
    case 'build':
      build(out);
      break;
    case 'sign':
      sign(out);
      break;
    case 'manifest': {
      const version = versionOfTag(tag);
      const data = `${JSON.stringify(manifest({ folder: out, tag, repository, allowMissing: rest.includes('--allow-missing') }), null, 2)}\n`;
      writeFileSync(join(out, 'beta.json'), data);
      if (!isPrerelease(version)) writeFileSync(join(out, 'latest.json'), data);
      console.log(`Wrote the update manifest for ${version}`);
      break;
    }
    case 'sums':
      writeFileSync(join(out, 'SHA256SUMS'), sums(out));
      process.stdout.write(sums(out));
      break;
    case 'publish':
      publish(out, tag, repository, rest.includes('--dry-run'));
      break;
    default:
      throw new Error('Use one of: check-tag, build, sign, manifest, sums, publish (see docs/releasing.md)');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  checkDefinitions,
  compareVersions,
  currentIdentity,
  findPersonalText,
  imageFileName,
  manifestEntry,
  namesFor,
  pngSize,
  scanPng,
  staleImages,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const config = JSON.parse(
  fs.readFileSync(path.join(root, 'packages/guide-content/src/images.json'), 'utf8'),
);
const imagesDir = path.join(root, 'docs', 'guide', 'images');

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A tiny valid PNG, with extra chunks when asked. */
function makePng(extraChunks = []) {
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'latin1'), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const idat = zlib.deflateSync(Buffer.from([0, 255, 255]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...extraChunks.map(([type, body]) => chunk(type, Buffer.from(body, 'latin1'))),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const me = currentIdentity();

test('the config lists every picture the guide needs, named by feature', () => {
  assert.deepEqual(checkDefinitions(config), []);
  assert.deepEqual(config.viewport, { width: 1440, height: 900, scale: 2 });
});

test('a picture that carries only pixels passes the scan', () => {
  assert.deepEqual(scanPng(makePng()), []);
  assert.deepEqual(pngSize(makePng()), { width: 2, height: 1 });
});

test('a PNG with a text chunk is refused, and one with the user name is named as such', () => {
  const withText = makePng([['tEXt', 'Author\0Somebody']]);
  assert.match(scanPng(withText).join(), /tEXt is not allowed/);
  const withName = makePng([['tEXt', `Comment\0made by ${me.username}`]]);
  assert.match(scanPng(withName).join(), /contains the user name/);
  assert.deepEqual(scanPng(Buffer.from('not a picture')), ['not a PNG file']);
});

test('personal text is found: the user name, home folder, emails, paths and keys', () => {
  // The fake account is built from pieces so the repository's own scan for real home folders does
  // not mistake the fixture for one.
  const fakeHome = ['C:', 'Users', 'sam-example'].join('\\');
  const found = (text) => findPersonalText(text, { username: 'sam-example', home: fakeHome });
  assert.deepEqual(found(`Backups are in ${fakeHome}\\AppData`).sort(), [
    'home folder',
    'path under a home folder',
    'user name',
  ]);
  assert.deepEqual(found('Hello Sam-Example!'), ['user name']);
  assert.deepEqual(found('write to someone@example.org'), ['email address']);
  assert.deepEqual(found(`/${'Users'}/alex/Library/Application Support`), ['path under a home folder']);
  assert.deepEqual(found('key sk-abcdefghijklmnopqrstuvwx'), ['something shaped like a key']);
  assert.deepEqual(found('Your library, with 7 papers and a sample workspace.'), []);
  // A name inside another word is not the name.
  assert.deepEqual(
    findPersonalText('sampling', { username: 'sam', home: '/home/sam' }),
    [],
  );
});

test('versions compare as numbers, so 0.10.0 is newer than 0.9.0', () => {
  assert.equal(compareVersions('0.9.0', '0.10.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.2.0', '1.1.9'), 1);
});

test('the check lists images from an older version, missing ones and unlisted ones', () => {
  const definitions = [{ name: 'a-b' }, { name: 'c-d' }, { name: 'e-f' }];
  const manifest = [
    { image: 'a-b.png', appVersion: '0.7.0' },
    { image: 'c-d.png', appVersion: '0.6.0' },
    { image: 'e-f.png', appVersion: '0.7.0' },
  ];
  const stale = staleImages({
    manifest,
    definitions,
    themes: ['light'],
    appVersion: '0.7.0',
    exists: (file) => file !== 'e-f.png',
  });
  assert.deepEqual(
    stale.map((s) => [s.image, s.reason]),
    [
      ['c-d.png', 'made for 0.6.0, the app is 0.7.0'],
      ['e-f.png', 'the file is missing'],
    ],
  );
  const none = staleImages({
    manifest: [],
    definitions: [{ name: 'a-b' }],
    themes: ['light', 'dark'],
    appVersion: '0.7.0',
    exists: () => true,
  });
  assert.deepEqual(none.map((s) => s.image), ['a-b.png', 'a-b-dark.png']);
});

test('a manifest entry has what the website needs and nothing personal', () => {
  const definition = config.images.find((image) => image.name === 'backup-restore');
  const entry = manifestEntry({
    definition,
    theme: 'dark',
    appVersion: '0.7.0',
    size: { width: 2880, height: 1800 },
    scale: 2,
  });
  assert.equal(entry.image, 'backup-restore-dark.png');
  assert.equal(imageFileName('backup-restore', 'light'), 'backup-restore.png');
  for (const field of ['image', 'appVersion', 'theme', 'alt', 'caption']) {
    assert.ok(entry[field], field);
  }
  assert.deepEqual(findPersonalText(JSON.stringify(entry), me), []);
});

// These two look at pictures the tool made on this computer, when there are any: a run of
// `pnpm guide:screenshots` leaves them in docs/guide/images. They fail the day a picture or the
// manifest carries the name of the person who made it.
test('no generated picture carries the current user name in its metadata', () => {
  if (!fs.existsSync(imagesDir)) return;
  for (const file of fs.readdirSync(imagesDir).filter((f) => f.endsWith('.png'))) {
    const problems = scanPng(fs.readFileSync(path.join(imagesDir, file)));
    assert.deepEqual(problems, [], `${file}: ${problems.join('; ')}`);
  }
});

test('the manifest of generated pictures never names the current user', () => {
  const manifestPath = path.join(imagesDir, 'images.json');
  if (!fs.existsSync(manifestPath)) return;
  const text = fs.readFileSync(manifestPath, 'utf8');
  assert.deepEqual(findPersonalText(text, me), []);
  const manifest = JSON.parse(text);
  assert.ok(Array.isArray(manifest.images));
  for (const entry of manifest.images) {
    for (const field of ['image', 'appVersion', 'theme', 'alt', 'caption']) {
      assert.ok(entry[field], `${entry.image}: ${field}`);
    }
  }
});

test('every picture comes from the real app unless images.json says web, and each is taken once', () => {
  const app = namesFor('app', config.images, null);
  const web = namesFor('web', config.images, null);
  assert.equal(app.length + web.length, config.images.length);
  assert.deepEqual(web, ['ai-settings']);
  assert.ok(app.includes('verify-results'));
  assert.deepEqual(namesFor('app', config.images, ['ai-settings', 'library-overview']), ['library-overview']);
});

test('a picture with an unknown target is refused', () => {
  const bad = { ...config, images: [...config.images, { name: 'extra-picture', alt: 'x'.repeat(30), caption: 'c', target: 'phone' }] };
  assert.match(checkDefinitions(bad).join('\n'), /target must be/);
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Downloads the openly licensed sample papers for the AI evaluation and checks each file against
// the SHA-256 recorded in apps/desktop/src-tauri/tests/ai_eval/samples.json. The files are never
// committed (P-22): they go to apps/desktop/src-tauri/tests/ai_eval/samples/, which is gitignored.
//
//   node tools/ai-eval/fetch-samples.mjs            download what is missing, verify everything
//   node tools/ai-eval/fetch-samples.mjs --verify   verify only, never download
//
// A file whose checksum differs is deleted and the script exits with an error: a changed file
// would change the evaluation's gold pages. Nothing but the paper's own address is requested, and
// no account, key or personal detail is sent.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const evalDir = join(root, 'apps', 'desktop', 'src-tauri', 'tests', 'ai_eval');
const samplesDir = join(evalDir, 'samples');
const manifest = JSON.parse(readFileSync(join(evalDir, 'samples.json'), 'utf8'));
const verifyOnly = process.argv.includes('--verify');

mkdirSync(samplesDir, { recursive: true });

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
let failed = false;

for (const library of manifest.libraries) {
  for (const paper of library.papers) {
    const file = join(samplesDir, `${paper.id}.pdf`);
    if (!existsSync(file)) {
      if (verifyOnly) {
        console.error(`missing  ${paper.id}`);
        failed = true;
        continue;
      }
      const response = await fetch(paper.url, {
        headers: { 'user-agent': 'notebarn-eval-sample-fetch' },
        redirect: 'follow',
      });
      if (!response.ok) {
        console.error(`failed   ${paper.id}: the server answered ${response.status}`);
        failed = true;
        continue;
      }
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    const bytes = readFileSync(file);
    if (sha256(bytes) !== paper.sha256 || bytes.length !== paper.bytes) {
      rmSync(file);
      console.error(
        `CHANGED  ${paper.id}: the file does not match the manifest, so it was deleted. ` +
          'Read the licence again and update samples.json and the gold pages before using it.',
      );
      failed = true;
      continue;
    }
    console.log(`ok       ${library.id}/${paper.id}  ${paper.licence}`);
  }
}

process.exit(failed ? 1 : 0);

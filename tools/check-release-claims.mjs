#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Release builds are not code-signed and not notarised (docs/adr/0011-unsigned-releases.md). This
// fails when a file says or implies that they are. Saying that they are not is fine.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const THING = '(installers?|builds?|releases?|downloads?|binar(?:y|ies)|apps?|packages?)';
const SIGNED = '(?:code[- ])?(?:signed|notari[sz]ed)';

export const CLAIMS = [
  new RegExp(`\\b${SIGNED} (?:\\w+ )?${THING}\\b`, 'i'),
  new RegExp(`\\b(?:${THING}|notebarn) (?:is|are|will be|comes?) (?:\\w+ )?${SIGNED}\\b`, 'i'),
  /\bcode[- ]signed\b/i,
  /\bnotari[sz]ed\b/i,
  /\bverified (?:publisher|installer|download|build)\b/i,
  /\btrusted by (?:windows|apple|microsoft)\b/i,
];

const DENIAL = /(?:\b(?:not|no|never|nothing|nowhere|neither|nor|without|cannot)\b|n't\b|\bun-?$)/i;

/** The lines that claim it, as `[line number, line]`. */
export function claims(text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const pattern of CLAIMS) {
      const match = pattern.exec(line);
      if (!match) continue;
      // The same sentence, up to the end of the claim: "are not code-signed" denies it.
      const before = line.slice(0, match.index + match[0].length).split(/[.!?;] /).pop();
      const justBefore = line.slice(0, match.index);
      if (!DENIAL.test(before) && !DENIAL.test(justBefore.trimEnd().split(/[.!?;] /).pop())) {
        found.push([index + 1, line.trim()]);
        break;
      }
    }
  });
  return found;
}

/** Records of decisions and of the past, which discuss signing, and this check itself. */
const SKIPPED = [
  /^docs\/adr\//,
  /^docs\/archive\//,
  /^prompts\//,
  /^tools\/check-release-claims(\.test)?\.mjs$/,
  /^tools\/site\/(check|site\.test)\.mjs$/,
  /^THIRD_PARTY_LICENSES$/,
  /(^|\/)(pnpm-lock\.yaml|Cargo\.lock)$/,
  /\.(png|jpg|jpeg|webp|ico|icns|pdf|woff2?|zip|onnx|db|traineddata)$/i,
  /\.min\.(m?js|css)$/,
  /(^|\/)fixtures\//,
];

function main() {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((file) => file && !SKIPPED.some((pattern) => pattern.test(file)));
  const problems = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(resolve(root, file), 'utf8');
    } catch {
      continue; // listed but deleted in the working tree
    }
    for (const [line, content] of claims(text)) problems.push(`${file}:${line}: ${content.slice(0, 160)}`);
  }
  if (problems.length > 0) {
    console.error(
      `Release builds are not code-signed. These lines say or imply that they are:\n${problems.join('\n')}`,
    );
    process.exit(1);
  }
  console.log(`check-release-claims: no signing or notarisation claim in ${files.length} files.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

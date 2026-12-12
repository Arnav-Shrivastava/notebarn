#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Fails when a tracked file points at a repository other than this one, or names something that
 * only existed in the private repository kept before this one: its name, its pull request numbers
 * or its commit hashes. Those cannot be opened from here, so a link or a number that leads
 * nowhere is a mistake. `pnpm check:addresses` runs it, before a push and in CI.
 *
 * The patterns are built from pieces so that this file does not contain what it forbids.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_NAME, REPO_OWNER } from './repository.mjs';

const OWNER = REPO_OWNER.replaceAll('-', '[-]');
const ARCHIVE = ['note', 'barn', '-', 'arch', 'ive'].join('');
const OLD = ['arch', 'ive'].join('');

export const RULES = [
  {
    name: 'the private archive repository',
    pattern: new RegExp(ARCHIVE, 'i'),
  },
  {
    // `Owner/name` or `github.com/Owner/name`, with an optional backslash for slashes escaped in a regex.
    name: `an address other than ${REPO_OWNER}/${REPO_NAME}`,
    pattern: new RegExp(`(?<![\\w-])${OWNER}\\\\?/([\\w.-]+)`, 'i'),
    accept: (match) => match[1].replace(/\.git$/, '').replace(/[.]+$/, '') === REPO_NAME,
  },
  {
    name: 'a pull request of the private archive',
    pattern: new RegExp(`\\b${OLD} PRs? ?#?\\d`, 'i'),
  },
  {
    name: 'a commit of the private archive',
    pattern: new RegExp(`\\b${OLD}@[0-9a-f]{6,40}\\b`, 'i'),
  },
];

/** Third-party files quote other projects' addresses. */
const SKIPPED = [
  /^pnpm-lock\.yaml$/,
  /(^|\/)Cargo\.lock$/,
  /^THIRD_PARTY_LICENSES$/,
  /^tools\/licenses\//,
  /(^|\/)pdf\.worker\.min\.mjs$/,
  /^apps\/desktop\/src-tauri\/resources\/csl\//,
  /\.(png|jpe?g|webp|avif|gif|ico|pdf|woff2?|onnx|gz|zip)$/i,
];

export function findings(path, text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const rule of RULES) {
      const match = rule.pattern.exec(line);
      if (match && !rule.accept?.(match)) found.push({ path, line: index + 1, rule: rule.name, text: match[0] });
    }
  });
  return found;
}

function main() {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
    .split('\0')
    .filter((path) => path && !SKIPPED.some((rule) => rule.test(path)));

  const found = [];
  for (const path of files) {
    let content;
    try {
      content = readFileSync(join(root, path));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (content.includes(0)) continue;
    found.push(...findings(path, content.toString('utf8')));
  }

  if (found.length > 0) {
    for (const f of found) console.error(`${f.path}:${f.line}: ${f.rule}: ${f.text}`);
    console.error(
      `\ncheck-addresses: ${found.length} address${found.length === 1 ? '' : 'es'} to fix. Point at ${REPO_OWNER}/${REPO_NAME} or remove the reference.`,
    );
    process.exit(1);
  }
  console.log(`check-addresses: every repository address is ${REPO_OWNER}/${REPO_NAME}, in ${files.length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

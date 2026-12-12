// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Fails when a tracked file holds something that must not be in a public repository and that a
 * secret scanner does not look for: a person's home folder, a personal mail address, or a host
 * name that is not meant to be known. `pnpm check:public` runs it, before a push and in CI.
 * Secrets themselves are gitleaks' job (docs/maintainers.md).
 *
 * The patterns are general on purpose: this file must not name anyone.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Account names that tests and documents use to mean "somebody". */
const PLACEHOLDER_USERS = '(?:someone|Name|name|me|you|runner|<[^>]*>)';

export const RULES = [
  {
    name: 'a home folder of a real account',
    pattern: new RegExp(
      `(?:\\b[A-Za-z]:(?:\\\\{1,2}|/)Users(?:\\\\{1,2}|/)|file:///[A-Za-z]:/Users/|(?<![\\w.])/(?:Users|home)/)(?!${PLACEHOLDER_USERS}(?![\\w-]))[A-Za-z][\\w.-]*(?:\\\\|/)`,
    ),
  },
  {
    name: 'a personal mail address',
    pattern: /[A-Za-z0-9._%+-]+@(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton|protonmail)\.(com|me|in|co\.uk)\b/i,
  },
  {
    // The website's own address and www are public; any other name under the domain is not.
    name: 'a private host name',
    pattern: /(?<![\w-])(?!www\.)[a-z0-9-]+\.notebarn\.in\b/i,
  },
  {
    name: 'a hosting account host name',
    pattern: /(?<![\w-])(?!your-project\.)[a-z0-9-]+\.(workers\.dev|pages\.dev|r2\.dev|cloudflareaccess\.com)\b/i,
  },
];

/** Third-party files quote their authors' addresses, which their licences require. */
const SKIPPED = [
  /^THIRD_PARTY_LICENSES$/,
  /^tools\/licenses\//,
  /(^|\/)pdf\.worker\.min\.mjs$/,
  // Citation styles are shipped unchanged; each names its authors with the address they published.
  /^apps\/desktop\/src-tauri\/resources\/csl\//,
];

export function findings(path, text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const rule of RULES) {
      const match = rule.pattern.exec(line);
      if (match) found.push({ path, line: index + 1, rule: rule.name, text: match[0] });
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
    // Images, fonts and PDF files hold no text to search this way.
    if (content.subarray(0, 8000).includes(0)) continue;
    found.push(...findings(path, content.toString('utf8')));
  }

  if (found.length === 0) {
    console.log(`check-public: nothing personal or private in ${files.length} files.`);
    return;
  }
  for (const f of found) console.error(`${f.path}:${f.line}  ${f.rule}: ${f.text}`);
  console.error(`check-public: ${found.length} finding(s). See docs/maintainers.md.`);
  process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

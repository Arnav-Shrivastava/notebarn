// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Collects the sentences the Rust side can show a person into
// apps/desktop/src/locales/backend.en.json, so a translation can cover them.
//   node tools/backend-messages.mjs          rewrite the list
//   node tools/backend-messages.mjs --check  fail if the list is out of date
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = 'apps/desktop/src/locales/backend.en.json';
/** Test code, and text that goes to a model or a log and not to the screen. */
const SKIPPED_FILES = /\/tests?\/|tests?\.rs$|_tests\.rs$|testing\.rs$|adversarial|prompt|\/bin\/|\/benches?\//;
const NOT_SHOWN = /(log::\w+!|println!|eprintln!|\.expect\(|panic!|unreachable!|assert\w*!|#\[error)\s*\(?\s*(format!\()?\s*$/;

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'apps/desktop/src-tauri/src'])
  .toString()
  .split('\n')
  .filter((file) => file.endsWith('.rs') && !SKIPPED_FILES.test(file));

const messages = new Set();
for (const file of files) {
  let code = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const tests = code.search(/#\[cfg\((?:all\()?test\b[^\n]*\n(?:\s*#\[[^\n]*\n)*\s*(?:pub(?:\(\w+\))? )?mod /);
  if (tests !== -1) code = code.slice(0, tests);
  // Comments and raw strings (SQL, fixtures) are not messages.
  code = code.replace(/r(#*)"[\s\S]*?"\1/g, '""').replace(/^\s*\/\/.*$/gm, '');
  for (const match of code.matchAll(/"((?:[^"\\\n]|\\[\s\S])*)"/g)) {
    const before = code.slice(Math.max(0, match.index - 80), match.index);
    if (NOT_SHOWN.test(before)) continue;
    const text = match[1]
      .replace(/\\\n\s*/g, '')
      .replace(/\\n/g, '\n')
      .replace(/\\(["'\\])/g, '$1');
    // A sentence: it starts with a capital or a value, has words, and ends like one.
    const sentence = /^[A-Z“"{]/.test(text) && /[a-z]{2,} /.test(text) && /[.?!…]["”)]?$/.test(text);
    // Where a lookup has no server of its own, the list of servers says in words where it goes.
    const place = file.endsWith('net_hosts.rs') && /^\(.* .*\)$/.test(text);
    if (!sentence && !place) continue;
    let unnamed = 0;
    messages.add(
      text.replace(/\{([A-Za-z_]\w*)?(?::[^{}]*)?\}/g, (_, name) => {
        unnamed += name ? 0 : 1;
        return `{${name ?? `value${unnamed}`}}`;
      }),
    );
  }
}

const list = `${JSON.stringify([...messages].sort(), null, 2)}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') !== list) {
    console.error(`${OUT} is out of date. Run: node tools/backend-messages.mjs`);
    process.exit(1);
  }
} else {
  writeFileSync(OUT, list);
}
console.log(`backend-messages: ${messages.size} messages`);

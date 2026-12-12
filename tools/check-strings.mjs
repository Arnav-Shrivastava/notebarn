// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Fails when text that a person reads is written in the code instead of the message catalogue
// (apps/desktop/src/locales/en.ts). See docs/translating.md.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(join(process.cwd(), 'apps/desktop/package.json'));
const { parseSync } = await import(pathToFileURL(require.resolve('vite')).href);

/** Not part of the app a person installs, or not text: mocks, benchmarks and the catalogue. */
const SKIPPED =
  /\.test\.|\/stories\/|\/locales\/|\/bench\/|\/generated\/|lib\/i18n\.ts|lib\/ipc\.ts|\/mock\w*\.ts$|Mock\.ts$|fixtures|vite-env/;
const ATTRS = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'title', 'placeholder', 'alt', 'label', 'description', 'aria-valuetext']);
/** The same in every language: product and format names, keys on the keyboard, search syntax. */
const SAME_EVERYWHERE = new Set(JSON.parse(readFileSync('tools/untranslated.json', 'utf8')));

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'apps/desktop/src'])
  .toString()
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file));

const found = [];
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const { program } = parseSync(file, source);
  // A block between `i18n-ignore-start` and `i18n-ignore-end` is data, not words of the app.
  const ignored = [...source.matchAll(/i18n-ignore-start[\s\S]*?i18n-ignore-end/g)].map((m) => [
    m.index,
    m.index + m[0].length,
  ]);
  const report = (node, text) => {
    if (ignored.some(([from, to]) => node.start >= from && node.start < to)) return;
    const trimmed = text.replace(/\s+/g, ' ').trim();
    if (SAME_EVERYWHERE.has(trimmed)) return;
    const line = source.slice(0, node.start).split('\n').length;
    if (/i18n-ignore/.test(source.split('\n').slice(line - 2, line).join(' '))) return;
    found.push(`${file}:${line}  ${trimmed.slice(0, 90)}`);
  };
  /** Prose: a capital, then at least one lower-case letter. */
  const prose = (text) => /^[^A-Za-z{]*[A-Z][a-z’']+([ ,.:;!?…)"”-]|$)/.test(text.trim());
  const walk = (node, parent, key) => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, parent, key);
      return;
    }
    if (!node || typeof node.type !== 'string') return;
    if (node.type.startsWith('TS') && !node.expression) return;
    if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration') return;
    if (node.type === 'JSXElement' && ['style', 'kbd', 'code'].includes(node.openingElement.name.name)) return;
    if (node.type === 'JSXText' && /[A-Za-z]{2,}/.test(node.value)) report(node, node.value);
    if (node.type === 'JSXAttribute') {
      const name = node.name.name;
      if (ATTRS.has(name) && node.value?.type === 'Literal' && /[A-Za-z]{2,}/.test(node.value.value)) report(node, node.value.value);
      if (!ATTRS.has(name)) return walkInside(node, name);
    }
    if (node.type === 'CallExpression') {
      const callee = node.callee.name ?? node.callee.property?.name;
      // Message keys, log lines and what the page or storage is asked for are not read by people.
      if (callee === 't' || node.callee.object?.name === 'console' || /^(log|warn|querySelector|querySelectorAll|closest|getItem|setItem|addEventListener|removeEventListener|dispatchEvent|matches|startsWith|endsWith|includes|indexOf|split|join|replace|CustomEvent|Event|getPropertyValue|setProperty|getAttribute|setAttribute|execCommand|invoke|isActive|createElement|getModifierState)$/.test(callee ?? '')) {
        for (const arg of node.arguments) if (arg.type === 'ObjectExpression' || arg.type === 'ArrowFunctionExpression') walk(arg, node, 'arguments');
        walk(node.callee, node, 'callee');
        return;
      }
    }
    if (node.type === 'NewExpression' && ['Error', 'CustomEvent', 'Event', 'RegExp'].includes(node.callee.name)) {
      const [first] = node.arguments;
      // An error meant for a person is a sentence; one meant for a developer names a hook or a rule.
      if (node.callee.name === 'Error' && first?.type === 'Literal' && /\s/.test(first.value) && !/Provider|must be|context|IPC/.test(first.value)) report(first, first.value);
      return;
    }
    if (node.type === 'BinaryExpression' && /^[=!]==?$/.test(node.operator)) return;
    // `category` and `kind` name a group in English; `categoryText` translates them on screen.
    if (node.type === 'Property' && /^(category|kind)$/.test(node.key.name ?? '')) return;
    if (node.type === 'SwitchCase') {
      walk(node.consequent, node, 'consequent');
      return;
    }
    const isKey = key === 'key' && (parent?.type === 'Property' || parent?.type === 'PropertyDefinition');
    if (node.type === 'Literal' && typeof node.value === 'string' && !isKey && key !== 'source' && prose(node.value)) report(node, node.value);
    if (node.type === 'TemplateLiteral') {
      const text = node.quasis.map((q) => q.value.cooked).join('{}');
      if (prose(text) && /\s/.test(text)) report(node, text);
    }
    walkInside(node);
  };
  const walkInside = (node, attribute) => {
    // Class names, ids and test ids are not words on screen.
    if (attribute && /^(className|class|id|key|role|type|variant|size|href|src|d|data-.*|aria-.*|htmlFor|name|value|viewBox|fill|stroke|style|autoComplete|inputMode|accept|target|rel|side|align|testId|defaultValue)$/.test(attribute)) return;
    for (const [childKey, child] of Object.entries(node)) {
      if (childKey !== 'type' && child && typeof child === 'object') walk(child, node, childKey);
    }
  };
  walk(program, null, '');
}

if (found.length > 0) {
  console.error(`Text that is not in the message catalogue (docs/translating.md):\n${found.join('\n')}`);
  process.exit(1);
}
console.log(`check-strings: ${files.length} files, all text is in the catalogue`);

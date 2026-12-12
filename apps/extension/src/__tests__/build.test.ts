// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const outDir = mkdtempSync(join(tmpdir(), 'notebarn-extension-'));

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const built = (file: string) => readFileSync(join(outDir, file), 'utf8');

describe('the built extension', () => {
  beforeAll(async () => {
    for (const config of ['vite.config.ts', 'vite.content.config.ts']) {
      await build({
        root,
        configFile: join(root, config),
        logLevel: 'silent',
        build: { outDir, emptyOutDir: config === 'vite.config.ts' },
      });
    }
  }, 60_000);

  afterAll(() => rmSync(outDir, { recursive: true, force: true }));

  it('holds every file the manifest names', () => {
    const named: string[] = [
      manifest.background.service_worker,
      ...manifest.content_scripts.flatMap((entry: { js: string[] }) => entry.js),
      manifest.action.default_popup,
      manifest.options_ui.page,
    ];
    expect(named.filter((file) => !existsSync(join(outDir, file)))).toEqual([]);
  });

  it('asks for a permission for each browser API that needs one', () => {
    const scripts = ['popup', 'options', 'background']
      .map((name) => readFileSync(join(root, 'src', `${name}.ts`), 'utf8'))
      .join('\n');
    for (const api of ['alarms', 'scripting', 'storage']) {
      if (scripts.includes(`chrome.${api}.`)) expect(manifest.permissions).toContain(api);
    }
  });

  it('has content scripts the browser can run, with nothing to import', () => {
    for (const entry of manifest.content_scripts) {
      for (const file of entry.js) {
        expect(built(file)).not.toMatch(/\bimport\b\s*[{("'*]|\bimport\s+\w/);
      }
    }
  });
});

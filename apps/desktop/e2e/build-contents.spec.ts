// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { leaveSamplesOut } from '../vite.samples';

test('a build made for the installed app leaves the sample PDFs out', () => {
  const root = mkdtempSync(join(tmpdir(), 'notebarn-build-'));
  mkdirSync(join(root, 'dist', 'fixtures'), { recursive: true });
  writeFileSync(join(root, 'dist', 'fixtures', 'sample.pdf'), 'sample');
  writeFileSync(join(root, 'dist', 'index.html'), 'app');

  const plugin = leaveSamplesOut();
  const apply = plugin.apply as (config: object, env: { command: string }) => boolean;
  const before = process.env.TAURI_ENV_PLATFORM;
  try {
    delete process.env.TAURI_ENV_PLATFORM;
    expect(apply({}, { command: 'build' })).toBe(false);
    process.env.TAURI_ENV_PLATFORM = 'windows';
    expect(apply({}, { command: 'serve' })).toBe(false);
    expect(apply({}, { command: 'build' })).toBe(true);

    (plugin.configResolved as (config: object) => void)({ root, build: { outDir: 'dist' } });
    (plugin.closeBundle as () => void)();
    expect(existsSync(join(root, 'dist', 'fixtures'))).toBe(false);
    expect(existsSync(join(root, 'dist', 'index.html'))).toBe(true);
  } finally {
    if (before === undefined) delete process.env.TAURI_ENV_PLATFORM;
    else process.env.TAURI_ENV_PLATFORM = before;
    rmSync(root, { recursive: true, force: true });
  }
});

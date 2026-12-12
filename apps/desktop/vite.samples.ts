// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * The sample PDFs in public/fixtures stand in for real files in the browser preview and its tests.
 * An installed app has no use for them, so a build started by Tauri leaves them out.
 */
export function leaveSamplesOut(): Plugin {
  let outDir = '';
  return {
    name: 'notebarn:leave-samples-out',
    apply: (_config, { command }) => command === 'build' && Boolean(process.env.TAURI_ENV_PLATFORM),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      rmSync(join(outDir, 'fixtures'), { recursive: true, force: true });
    },
  };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Browsers run a content script as a plain script, so it cannot `import` anything. It is built on
 * its own, into one self-contained file, after the rest of the extension.
 */
export default defineConfig({
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content.ts'),
      formats: ['iife'],
      name: 'notebarnContent',
      fileName: () => 'src/content.js',
    },
  },
});

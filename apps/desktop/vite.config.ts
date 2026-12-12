// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { leaveSamplesOut } from './vite.samples';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), leaveSamplesOut()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    // Rust's build output is many gigabytes: watching it stalls the first page load.
    watch: { ignored: ['**/src-tauri/**'] },
  },
  optimizeDeps: {
    include: ['pdfjs-dist', 'pdf-lib'],
  },
});

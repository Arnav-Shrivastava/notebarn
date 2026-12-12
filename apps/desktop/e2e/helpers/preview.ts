// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';

/**
 * Builds the app for production and serves it, for the benchmarks that measure what people run.
 * Returns a function that stops the server.
 */
export async function startPreview(outDir: string, port: number): Promise<() => void> {
  execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
    stdio: 'ignore',
    shell: true,
  });
  const preview = spawn(
    'pnpm',
    [
      'exec',
      'vite',
      'preview',
      '--outDir',
      outDir,
      '--port',
      String(port),
      '--strictPort',
      '--host',
      '127.0.0.1',
    ],
    { stdio: 'ignore', shell: true },
  );
  await waitForServer(`http://127.0.0.1:${port}/`, 60_000);
  return () => stop(preview);
}

async function waitForServer(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`The preview server did not start at ${url}`);
}

function stop(preview: ChildProcess) {
  if (!preview.pid) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(preview.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  } else {
    preview.kill();
  }
}

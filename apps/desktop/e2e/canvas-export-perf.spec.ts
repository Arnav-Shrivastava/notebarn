// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers/database';

/**
 * Exporting a 5,000-card canvas (prompt 4.7, R8) from a production build: the time from pressing
 * Export to the file being saved, and the peak JavaScript heap while it ran, for each format.
 * The preview's store stands in for SQLite and the page's own heap is what is sampled; the real
 * app's webview process memory is a separate measurement (not made here).
 */
const PORT = 1426;
const OUT_DIR = 'dist-perf-canvas-export';
let preview: ChildProcess | null = null;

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

test.describe('Export at 5,000 cards (production build)', { tag: '@speed' }, () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1400, height: 900 } });

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', OUT_DIR, '--emptyOutDir'], {
      stdio: 'ignore',
      shell: true,
    });
    preview = spawn(
      'pnpm',
      [
        'exec',
        'vite',
        'preview',
        '--outDir',
        OUT_DIR,
        '--port',
        String(PORT),
        '--strictPort',
        '--host',
        '127.0.0.1',
      ],
      { stdio: 'ignore', shell: true },
    );
    await waitForServer(`http://127.0.0.1:${PORT}/`, 60_000);
  });

  test.afterAll(() => {
    if (!preview?.pid) return;
    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/pid', String(preview.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        /* already gone */
      }
    } else {
      preview.kill();
    }
  });

  test('every format, whole canvas, with time and peak heap', async ({ browser }) => {
    test.setTimeout(600_000);
    const context = await browser.newContext({
      viewport: { width: 1400, height: 900 },
      storageState: {
        cookies: [],
        origins: [
          {
            origin: `http://127.0.0.1:${PORT}`,
            localStorage: [{ name: 'notebarn_onboarding_done', value: '1' }],
          },
        ],
      },
    });
    const page = await context.newPage();
    await openApp(page);
    await page.evaluate(async () => {
      const w = window as unknown as {
        __notebarn_ipc: { listWorkspaces(): Promise<{ id: string }[]> };
        __notebarn_mock_store__: {
          canvases: { seedBench(ws: string, n: number, c: number, name?: string): string };
        };
      };
      const [ws] = await w.__notebarn_ipc.listWorkspaces();
      w.__notebarn_mock_store__.canvases.seedBench(ws?.id ?? '', 5000, 3500, 'Export 5000');
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    });
    await page.getByTestId('sidebar-canvases').getByText('Export 5000', { exact: true }).click();
    await expect(page.getByTestId('canvas-surface')).toBeVisible();
    await page.waitForFunction(() => (window.__notebarn_canvas_debug?.frames ?? 0) > 0);
    await page.getByTestId('canvas-surface').focus();
    await page.getByTestId('canvas-export-open').click();
    await page.evaluate(() => {
      const w = window as unknown as { __peak: number };
      w.__peak = 0;
      setInterval(() => {
        const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        if (m) w.__peak = Math.max(w.__peak, m.usedJSHeapSize);
      }, 25);
    });
    const lines: string[] = [];
    for (const format of ['md', 'svg', 'png', 'pdf']) {
      await page.getByTestId(`export-format-${format}`).check();
      await page.evaluate(() => {
        (window as unknown as { __peak: number }).__peak = 0;
      });
      const started = Date.now();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 300_000 }),
        page.getByTestId('export-run').click(),
      ]);
      const ms = Date.now() - started;
      const path = await download.path();
      const { statSync } = await import('node:fs');
      const peak = await page.evaluate(() => (window as unknown as { __peak: number }).__peak);
      const limits = await page.getByTestId('export-limits').textContent();
      const notes = await page
        .getByTestId('export-notes')
        .textContent()
        .catch(() => '');
      lines.push(
        `CANVAS EXPORT BENCH ${format}: ${ms} ms, file ${(statSync(path).size / 1e6).toFixed(2)} MB, peak JS heap ${(peak / 1e6).toFixed(0)} MB; limits shown: ${(limits ?? '').replace(/\s+/g, ' ').slice(0, 160)}; notes: ${(notes ?? '').replace(/\s+/g, ' ')}`,
      );
    }
    for (const l of lines) console.log(l);
    await expect(page.getByTestId('export-progress')).toContainText('Saved');
    await context.close();
  });
});

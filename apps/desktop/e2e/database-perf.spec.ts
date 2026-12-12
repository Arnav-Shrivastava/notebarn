// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar, seedDatabase } from './helpers/database';

/**
 * Performance is measured against a production build, which is what users run. The dev server
 * adds React's development checks and is several times slower, so it says little about the app.
 * The build and a preview server are made here, on their own port, so the rest of the suite
 * keeps using the dev server.
 */
const PORT = 1421;
const OUT_DIR = 'dist-perf';
let preview: ChildProcess | null = null;

const table = (page: Page) => page.locator('[data-testid="database-table"]');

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

test.describe('Table performance (production build)', { tag: '@speed' }, () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}` });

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

  test('renders 10,000 rows and keeps scrolling at 55 fps or better', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    const seeded = await seedDatabase(page, { name: 'Big table', count: 0 });
    await page.evaluate(
      ({ properties }) => {
        const store = (
          window as unknown as {
            __notebarn_mock_store__: {
              databases: { seedRows: (id: string, rows: Record<string, unknown>[]) => void };
            };
          }
        ).__notebarn_mock_store__;
        const words = [
          'neural',
          'protein',
          'climate',
          'graph',
          'quantum',
          'survey',
          'language',
          'ocean',
        ];
        const states = ['draft', 'submitted', 'awarded'];
        const rows = Array.from({ length: 10_000 }, (_, i) => ({
          [properties.title]: `${words[i % words.length]} study ${i}`,
          [properties.status]: states[i % 3],
          [properties.amount]: (i * 37) % 100_000,
          [properties.deadline]: {
            start: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
            end: null,
            includeTime: false,
            reminderMinutes: null,
          },
          [properties.reviewed]: i % 2 === 0,
        }));
        store.databases.seedRows(properties.databaseId, rows);
      },
      { properties: { ...seeded.properties, databaseId: seeded.databaseId } },
    );
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
      ),
    );

    const opened = Date.now();
    await openDatabaseFromSidebar(page, 'Big table');
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('10,000 rows');
    await expect(table(page).locator('[role="row"][data-row-index="0"]')).toContainText(
      'neural study 0',
    );
    const firstPaintMs = Date.now() - opened;

    // Load every chunk by scrolling through once, as a user paging down would, so the timed
    // scroll below measures drawing rows and not fetching them.
    const loadStart = Date.now();
    await page.evaluate(async () => {
      const el = document.querySelector('[data-testid="database-table"]') as HTMLElement;
      const rowHeight = 34;
      for (let row = 0; row < 10_000; row += 150) {
        el.scrollTop = row * rowHeight;
        await new Promise((r) => setTimeout(r, 25));
      }
      el.scrollTop = 0;
    });
    await expect
      .poll(async () => page.locator('[data-testid="database-table"] .animate-pulse').count(), {
        timeout: 60_000,
      })
      .toBe(0);
    const loadSeconds = (Date.now() - loadStart) / 1000;

    const result = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid="database-table"]') as HTMLElement;
      const max = el.scrollHeight - el.clientHeight;
      const durations: number[] = [];
      const started = performance.now();
      let last = started;
      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          durations.push(now - last);
          last = now;
          // Sweep the whole table end to end and back, about 68,000 px a second.
          const t = ((now - started) / 5000) * 2;
          const phase = t % 2;
          el.scrollTop = max * (phase < 1 ? phase : 2 - phase);
          if (now - started < 5000) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      const seconds = (performance.now() - started) / 1000;
      const sorted = durations.slice(1).sort((a, b) => a - b);
      return {
        fps: durations.length / seconds,
        frames: durations.length,
        p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
        worstFrameMs: sorted[sorted.length - 1] ?? 0,
        renderedRows: document.querySelectorAll(
          '[data-testid="database-table"] [role="row"][data-row-index]',
        ).length,
        pixels: max,
      };
    });
    console.log(
      `TABLE BENCH rows=10000 firstRowsMs=${firstPaintMs} loadAllChunksSeconds=${loadSeconds.toFixed(1)} ` +
        `fps=${result.fps.toFixed(1)} frames=${result.frames} p95FrameMs=${result.p95FrameMs.toFixed(1)} ` +
        `worstFrameMs=${result.worstFrameMs.toFixed(1)} renderedRows=${result.renderedRows} scrollPixels=${result.pixels}`,
    );
    expect(result.renderedRows).toBeLessThan(120);
    expect(result.fps).toBeGreaterThanOrEqual(55);
  });
});

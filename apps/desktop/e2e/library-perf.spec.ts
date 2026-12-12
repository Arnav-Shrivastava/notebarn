// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';

/**
 * Library performance with 20,000 references, measured on a production build like the table
 * benchmark of Stage C: the dev server adds React's development checks and says little about the
 * app people run. The build and preview server use their own port so the rest of the suite keeps
 * the dev server.
 *
 * Acceptance: scrolling stays at 60 fps (55 or better is accepted, as for any table), and opening
 * an item shows it in under 100 ms.
 */
const PORT = 1422;
const OUT_DIR = 'dist-perf-library';
const REFERENCES = 20_000;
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

/** Adds references straight into the browser mock's library. */
async function seedReferences(page: Page, count: number) {
  await page.evaluate((count) => {
    const store = (
      window as unknown as { __notebarn_mock_store__: { items: Record<string, unknown>[] } }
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
      'market',
      'genome',
      'vision',
      'policy',
    ];
    const people = ['Lovelace', 'Turing', 'Hopper', 'Johnson', 'Shannon'];
    const statuses = ['to_read', 'reading', 'done'];
    const base = Date.parse('2026-01-01T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const id = `perf-${String(i).padStart(6, '0')}`;
      const stamp = new Date(base + i * 60_000).toISOString();
      store.items.push({
        reference: {
          id,
          workspaceId: 'default-ws',
          itemType: 'journalArticle',
          title: `${words[i % words.length]} ${words[(i * 7) % words.length]} study ${i}`,
          abstractText: 'An abstract.',
          publicationTitle: `Journal of ${words[(i * 3) % words.length]}`,
          date: String(1995 + (i % 31)),
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: 'en',
          doi: null,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: null,
          citationKey: `key${i}`,
          extraFields: null,
          status: statuses[i % 3],
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
          hlc: '0',
        },
        creators: [
          {
            id: `cr-${id}`,
            workspaceId: 'default-ws',
            referenceId: id,
            creatorType: 'author',
            firstName: null,
            lastName: people[i % people.length],
            literalName: null,
            orcid: null,
            position: 0,
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
            hlc: '0',
          },
        ],
        identifiers: [],
        collections: [],
        tags: [],
        notes: [],
        relations: [],
        attachments: [],
      });
    }
  }, count);
}

test.describe('Library performance (production build)', { tag: '@speed' }, () => {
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

  test('scrolls 20,000 references at 55 fps or better and opens an item in under 100 ms', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
    await page.goto('/');
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
    await seedReferences(page, REFERENCES);

    const opened = Date.now();
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const table = page.locator('[role="grid"][aria-label="Library references database"]');
    await expect(table).toBeVisible();
    await expect(page.locator('[data-testid="item-count"]')).toHaveText('20,001 items');
    // Newest first: the reference the browser mock starts with, then the newest seeded one.
    await expect(table.locator('[role="row"][data-row-index="1"]')).toContainText('study 19999');
    const firstRowsMs = Date.now() - opened;

    // Fetch every chunk by scrolling through once, so the timed sweep measures drawing rows.
    const loadStart = Date.now();
    await page.evaluate(async (total) => {
      const el = document.querySelector('[role="grid"][aria-label="Library references database"]');
      if (!(el instanceof HTMLElement)) throw new Error('no table');
      for (let row = 0; row < total; row += 150) {
        el.scrollTop = row * 34;
        await new Promise((r) => setTimeout(r, 25));
      }
      el.scrollTop = 0;
    }, REFERENCES);
    await expect
      .poll(async () => table.locator('.animate-pulse').count(), { timeout: 120_000 })
      .toBe(0);
    const loadSeconds = (Date.now() - loadStart) / 1000;

    const sweep = await page.evaluate(async () => {
      const el = document.querySelector('[role="grid"][aria-label="Library references database"]');
      if (!(el instanceof HTMLElement)) throw new Error('no table');
      const max = el.scrollHeight - el.clientHeight;
      const durations: number[] = [];
      const started = performance.now();
      let last = started;
      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          durations.push(now - last);
          last = now;
          // End to end and back at about 136,000 px a second, faster than anyone scrolls.
          const phase = (((now - started) / 5000) * 2) % 2;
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
        renderedRows: el.querySelectorAll('[role="row"][data-row-index]').length,
        pixels: max,
      };
    });

    // Opening an item: from the click until the panel shows the item's metadata.
    await page.evaluate(() => {
      const el = document.querySelector('[role="grid"][aria-label="Library references database"]');
      if (el instanceof HTMLElement) el.scrollTop = 0;
    });
    const row = table.locator('[role="row"][data-row-index="3"]');
    await row.hover();
    const detailMs = await page.evaluate(async () => {
      const button = document.querySelector(
        '[role="row"][data-row-index="3"] button[aria-label^="Open "]',
      );
      if (!(button instanceof HTMLElement)) throw new Error('no open button');
      return await new Promise<number>((resolve) => {
        const started = performance.now();
        const check = () => {
          const panel = document.querySelector('[aria-label="Item detail"]');
          if (panel?.textContent?.includes('Abstract')) {
            observer.disconnect();
            resolve(performance.now() - started);
          }
        };
        const observer = new MutationObserver(check);
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        button.click();
      });
    });

    console.log(
      `LIBRARY UI BENCH references=${REFERENCES + 1} firstRowsMs=${firstRowsMs} ` +
        `loadAllChunksSeconds=${loadSeconds.toFixed(1)} fps=${sweep.fps.toFixed(1)} ` +
        `frames=${sweep.frames} p95FrameMs=${sweep.p95FrameMs.toFixed(1)} ` +
        `worstFrameMs=${sweep.worstFrameMs.toFixed(1)} renderedRows=${sweep.renderedRows} ` +
        `scrollPixels=${sweep.pixels} openItemMs=${detailMs.toFixed(0)}`,
    );
    expect(sweep.renderedRows).toBeLessThan(120);
    expect(sweep.fps).toBeGreaterThanOrEqual(55);
    expect(detailMs).toBeLessThan(100);
  });
});

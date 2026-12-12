// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

/**
 * Interactions on a 5,000-card canvas (prompt 4.3, R11), measured against a production build with
 * the method of spike S1 and `canvas-perf.spec.ts`: scripted pointer events on the canvas, one
 * move per frame. Three cases: one card, 200 selected cards, and Ctrl+A then 5,000 cards. For each
 * the numbers are the time the move handler took, the time from a move to the next frame (average,
 * 95th percentile, worst) and the time to commit the step on release (applying it on screen, building
 * the write and waiting for the store; the browser preview's store stands in for SQLite, whose
 * own time is in `cargo test --release --test canvas_benchmarks`).
 */
const PORT = 1423;
const OUT_DIR = 'dist-perf-canvas-interactions';
let preview: ChildProcess | null = null;

/** Spike S1 measured one card dragged among 5,000 at 5.2 ms. */
const S1_DRAG_MS = 5.2;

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

interface MoveResult {
  selected: number;
  handlerMs: number;
  frameAvgMs: number;
  frameP95Ms: number;
  frameWorstMs: number;
  commitMs: number;
  /** Of the commit, the time the write itself took in the preview's store. */
  writeMs: number;
  /** How many `apply_canvas_changes` writes the gesture made. */
  writes: number;
}

async function seedAndOpen(page: Page, cards: number): Promise<void> {
  await page.evaluate(
    async ({ n }) => {
      const w = window as unknown as {
        __notebarn_ipc: { listWorkspaces(): Promise<{ id: string }[]> };
        __notebarn_mock_store__: {
          canvases: { seedBench(ws: string, items: number, connectors: number): string };
        };
      };
      const [ws] = await w.__notebarn_ipc.listWorkspaces();
      w.__notebarn_mock_store__.canvases.seedBench(ws?.id ?? '', n, Math.round(n * 0.7));
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    },
    { n: cards },
  );
  await page.getByTestId('sidebar-canvases').getByTestId('canvas-item').click();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.waitForFunction(() => (window.__notebarn_canvas_debug?.frames ?? 0) > 0);
}

/** Lassos a screen rectangle of the given size from the top left of the canvas; returns the count. */
async function lasso(page: Page, widthPx: number, heightPx: number): Promise<number> {
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('l');
  return page.evaluate(
    async ({ w, h }) => {
      const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
      const box = el.getBoundingClientRect();
      const x0 = box.left + 40;
      const y0 = box.top + 120;
      const opts = { bubbles: true, cancelable: true, pointerId: 11, isPrimary: true, button: 0 };
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: x0, clientY: y0 }));
      const path = [
        [w, 0],
        [w, h],
        [0, h],
        [0, 0],
      ];
      for (const [px, py] of path as [number, number][]) {
        for (let i = 1; i <= 6; i++) {
          el.dispatchEvent(
            new PointerEvent('pointermove', {
              ...opts,
              clientX: x0 + (px * i) / 6,
              clientY: y0 + (py * i) / 6,
            }),
          );
        }
        await frame();
      }
      el.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: x0, clientY: y0 }));
      await frame();
      await frame();
      return window.__notebarn_canvas_debug?.selection.length ?? 0;
    },
    { w: widthPx, h: heightPx },
  );
}

/**
 * Presses on a selected item (found from the stored positions and the view, so it works whether
 * the card is mounted or drawn at low detail), drags it 60 frames, releases, and times each part.
 */
async function measureMove(page: Page): Promise<MoveResult> {
  return page.evaluate(async () => {
    const debug = window.__notebarn_canvas_debug;
    const selected = new Set(debug?.selection ?? []);
    const w = window as unknown as {
      __notebarn_ipc: {
        applyCanvasChanges: (...a: unknown[]) => Promise<unknown>;
        listWorkspaces(): Promise<{ id: string }[]>;
        listCanvases(ws: string): Promise<{ id: string }[]>;
        listCanvasContents(id: string): Promise<{
          items: { id: string; x: number; y: number; width: number; height: number }[];
        }>;
      };
      __notebarn_canvas_edits: { flush(): Promise<unknown> };
      __writes: number;
    };
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const area = el.getBoundingClientRect();
    const v = debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
    const [ws] = await w.__notebarn_ipc.listWorkspaces();
    const [canvas] = await w.__notebarn_ipc.listCanvases(ws?.id ?? '');
    const { items } = await w.__notebarn_ipc.listCanvasContents(canvas?.id ?? '');
    let point: { x: number; y: number } | null = null;
    for (const item of items) {
      if (!selected.has(item.id)) continue;
      const cx = area.left + (item.x + item.width / 2) * v.zoom + v.x;
      const cy = area.top + (item.y + item.height / 2) * v.zoom + v.y;
      if (
        cx > area.left + 60 &&
        cx < area.right - 60 &&
        cy > area.top + 120 &&
        cy < area.bottom - 60
      ) {
        point = { x: cx, y: cy };
        break;
      }
    }
    if (!point) throw new Error('No selected item is on screen to drag.');

    w.__writes = 0;
    let writeMs = 0;
    const original = w.__notebarn_ipc.applyCanvasChanges;
    w.__notebarn_ipc.applyCanvasChanges = (...args: unknown[]) => {
      w.__writes += 1;
      const t = performance.now();
      return original.apply(w.__notebarn_ipc, args).finally(() => {
        writeMs = performance.now() - t;
      });
    };
    const opts = { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0 };
    const handler: number[] = [];
    const toFrame: number[] = [];
    el.dispatchEvent(
      new PointerEvent('pointerdown', { ...opts, clientX: point.x, clientY: point.y }),
    );
    for (let i = 1; i <= 60; i++) {
      const t0 = performance.now();
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          ...opts,
          clientX: point.x + i * 3,
          clientY: point.y + i,
        }),
      );
      handler.push(performance.now() - t0);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          toFrame.push(performance.now() - t0);
          resolve();
        }),
      );
    }
    const t1 = performance.now();
    el.dispatchEvent(
      new PointerEvent('pointerup', { ...opts, clientX: point.x + 180, clientY: point.y + 60 }),
    );
    await w.__notebarn_canvas_edits.flush();
    const commitMs = performance.now() - t1;
    const sorted = [...toFrame].sort((a, b) => a - b);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    w.__notebarn_ipc.applyCanvasChanges = original;
    return {
      selected: selected.size,
      handlerMs: avg(handler),
      frameAvgMs: avg(toFrame),
      frameP95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      frameWorstMs: sorted[sorted.length - 1] ?? 0,
      commitMs,
      writeMs,
      writes: w.__writes,
    };
  });
}

/** The same 60 frames with no gesture, only a pan: what drawing this view costs by itself. */
async function measureBaseline(
  page: Page,
): Promise<{ frameAvgMs: number; frameP95Ms: number; frameWorstMs: number }> {
  return page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const toFrame: number[] = [];
    for (let i = 0; i < 60; i++) {
      const t0 = performance.now();
      el.dispatchEvent(
        new WheelEvent('wheel', { deltaX: 3, deltaY: 1, bubbles: true, cancelable: true }),
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          toFrame.push(performance.now() - t0);
          resolve();
        }),
      );
    }
    const sorted = [...toFrame].sort((a, b) => a - b);
    return {
      frameAvgMs: toFrame.reduce((a, b) => a + b, 0) / toFrame.length,
      frameP95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      frameWorstMs: sorted[sorted.length - 1] ?? 0,
    };
  });
}

test.describe('Canvas interactions at 5,000 cards (production build)', { tag: '@speed' }, () => {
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

  test('drags one card, 200 cards and all 5,000 with one write each', async ({ browser }) => {
    test.setTimeout(300_000);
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
    await seedAndOpen(page, 5_000);
    await page.getByTestId('canvas-surface').focus();
    await page.keyboard.press('0');
    await page.keyboard.press('+');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));

    // One card: press on a card that is fully inside the canvas and clear of the toolbars.
    const spot = await page.evaluate(() => {
      const area = (
        document.querySelector('[data-testid="canvas-surface"]') as HTMLElement
      ).getBoundingClientRect();
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="canvas-card"]')) {
        const r = el.getBoundingClientRect();
        if (
          r.left > area.left + 40 &&
          r.right < area.right - 40 &&
          r.top > area.top + 100 &&
          r.bottom < area.bottom - 40
        ) {
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
      return null;
    });
    if (!spot) throw new Error('No card is fully on screen.');
    await page.mouse.click(spot.x, spot.y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const one = await measureMove(page);

    // About 200 cards: zoom out (cards are drawn at low detail there), then grow a lasso from the
    // top left of the canvas until it holds enough.
    await page.getByTestId('canvas-surface').focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('0');
    for (let i = 0; i < 7; i++) await page.keyboard.press('-');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    let picked = 0;
    for (let size = 300; size <= 1100 && picked < 200; size += 50) {
      picked = await lasso(page, size, Math.min(640, Math.round(size * 0.75)));
    }
    // The same view with nothing selected and no gesture: what drawing it costs by itself.
    const baseline = await measureBaseline(page);
    await page.keyboard.press('Escape');
    picked = await lasso(page, 1100, 640);
    const mid = await measureMove(page);

    // Everything.
    await page.getByTestId('canvas-surface').focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const all = await measureMove(page);

    const f = (n: number) => n.toFixed(2);
    for (const [label, r] of [
      ['one card', one],
      ['about 200 cards', mid],
      ['all 5,000 cards', all],
    ] as const) {
      console.log(
        `CANVAS INTERACTION BENCH ${label} selected=${r.selected} handlerMs=${f(r.handlerMs)} ` +
          `frameAvgMs=${f(r.frameAvgMs)} frameP95Ms=${f(r.frameP95Ms)} frameWorstMs=${f(r.frameWorstMs)} ` +
          `commitMs=${f(r.commitMs)} writeMs=${f(r.writeMs)} writes=${r.writes}`,
      );
    }
    console.log(
      `CANVAS INTERACTION BENCH baseline pan at the same 28 % view, nothing selected: frameAvgMs=${f(baseline.frameAvgMs)} frameP95Ms=${f(baseline.frameP95Ms)} frameWorstMs=${f(baseline.frameWorstMs)}`,
    );
    console.log(`CANVAS INTERACTION BENCH S1 one-card drag: ${S1_DRAG_MS} ms`);

    expect(one.selected).toBe(1);
    expect(mid.selected).toBeGreaterThanOrEqual(30);
    expect(all.selected).toBe(5_000);
    // One write per gesture, however many cards it moved (4.3 R11).
    for (const r of [one, mid, all]) expect(r.writes).toBe(1);
    await context.close();
  });
});

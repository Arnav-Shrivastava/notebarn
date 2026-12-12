// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

/**
 * Canvas performance, measured against a production build (what users run) with the method of
 * spike S1 (`docs/spikes/canvas-5000.md`): a 5-second scripted pan and zoom path with the zoom
 * oscillating between 0.3x and 1.2x, plus a drag of one card. The path is driven by real wheel
 * and pointer events on the canvas, so it measures the input handling too. Results are printed
 * beside the S1 figures; the gate is the 60 fps budget from `docs/02-tech-stack.md`.
 */
const PORT = 1422;
const OUT_DIR = 'dist-perf-canvas';
let preview: ChildProcess | null = null;

/** Spike S1, Windows 11, WebView2, 165 Hz display, plain cards (`canvas-5000.md` section 4.1). */
const S1 = { fps: 113, onePercentLowFps: 17, heapMb: 30.7, domElements: 394, dragMs: 5.2 };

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

interface RunResult {
  cards: number;
  firstRenderMs: number;
  /** Mounted cards and DOM elements at the same 2x view over the first 500 cards. */
  homeMounted: number;
  homeDom: number;
  fps: number;
  onePercentLowFps: number;
  p95FrameMs: number;
  worstFrameMs: number;
  frames: number;
  heapMb: number | null;
  domElements: number;
  mountedAtStart: number;
  mountedMax: number;
  dragHandlerMs: number;
  dragToFrameMs: number;
}

/** Seeds a benchmark canvas in the browser preview's store and opens it. */
async function openBenchCanvas(page: Page, cards: number): Promise<number> {
  await page.evaluate(
    async ({ cards: n }) => {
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
    { cards },
  );
  const row = page.getByTestId('sidebar-canvases').getByTestId('canvas-item');
  await expect(row).toHaveCount(1);
  const started = Date.now();
  await row.click();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.waitForFunction(() => (window.__notebarn_canvas_debug?.frames ?? 0) > 0);
  return Date.now() - started;
}

/**
 * Puts world (0, 0) at the top left at `zoomPresses` steps of 1.2x above 100 %, waits until
 * mounting has settled, and returns the mounted card and DOM element counts.
 */
async function homeView(page: Page, zoomPresses: number) {
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('0');
  for (let i = 0; i < zoomPresses; i++) await page.keyboard.press('+');
  return page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    await frame();
    const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
    // A plain wheel pans by exactly its deltas at any zoom.
    el.dispatchEvent(
      new WheelEvent('wheel', { deltaX: v.x, deltaY: v.y, bubbles: true, cancelable: true }),
    );
    let last = -1;
    let stable = 0;
    while (stable < 5) {
      await frame();
      const now = window.__notebarn_canvas_debug?.mounted ?? 0;
      stable = now === last ? stable + 1 : 0;
      last = now;
    }
    return { mounted: last, domElements: document.querySelectorAll('*').length };
  });
}

async function runPath(
  page: Page,
): Promise<Omit<RunResult, 'cards' | 'firstRenderMs' | 'homeMounted' | 'homeDom'>> {
  return page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const mountedAtStart = window.__notebarn_canvas_debug?.mounted ?? 0;
    let mountedMax = mountedAtStart;
    const durations: number[] = [];
    const started = performance.now();
    let last = started;
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        durations.push(now - last);
        last = now;
        const t = (now - started) / 1000;
        const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
        // Zoom follows 0.75 +/- 0.45 (0.3x to 1.2x), a full cycle every 2.5 seconds.
        const target = 0.75 + 0.45 * Math.sin((2 * Math.PI * t) / 2.5);
        const deltaZoom = -Math.log(target / v.zoom) / 0.0035;
        el.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: Math.max(-60, Math.min(60, deltaZoom)),
            ctrlKey: true,
            clientX: cx,
            clientY: cy,
            bubbles: true,
            cancelable: true,
          }),
        );
        // Pan right and gently up and down, about 900 px a second.
        el.dispatchEvent(
          new WheelEvent('wheel', {
            deltaX: 15,
            deltaY: 8 * Math.sin(t * 3),
            bubbles: true,
            cancelable: true,
          }),
        );
        mountedMax = Math.max(mountedMax, window.__notebarn_canvas_debug?.mounted ?? 0);
        if (now - started < 5000) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    const seconds = (performance.now() - started) / 1000;
    const sorted = durations.slice(1).sort((a, b) => a - b);
    const pct = (p: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const domElements = document.querySelectorAll('*').length;

    // Drag one card: press on it, move it 60 times, one move per frame, release.
    const card = document.querySelector('[data-testid="canvas-card"]') as HTMLElement | null;
    const handler: number[] = [];
    const toFrame: number[] = [];
    if (card) {
      const r = card.getBoundingClientRect();
      const sx = r.left + 20;
      const sy = r.top + 20;
      const opts = { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0 };
      card.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: sx, clientY: sy }));
      for (let i = 1; i <= 60; i++) {
        const t0 = performance.now();
        card.dispatchEvent(
          new PointerEvent('pointermove', { ...opts, clientX: sx + i * 3, clientY: sy + i }),
        );
        handler.push(performance.now() - t0);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => {
            toFrame.push(performance.now() - t0);
            resolve();
          }),
        );
      }
      card.dispatchEvent(
        new PointerEvent('pointerup', { ...opts, clientX: sx + 180, clientY: sy + 60 }),
      );
    }
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    return {
      fps: durations.length / seconds,
      onePercentLowFps: 1000 / pct(0.99),
      p95FrameMs: pct(0.95),
      worstFrameMs: sorted[sorted.length - 1] ?? 0,
      frames: durations.length,
      heapMb: memory ? memory.usedJSHeapSize / 1024 / 1024 : null,
      domElements,
      mountedAtStart,
      mountedMax,
      dragHandlerMs: avg(handler),
      dragToFrameMs: avg(toFrame),
    };
  });
}

test.describe('Canvas performance (production build)', { tag: '@speed' }, () => {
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

  test('pans and zooms 5,000 cards at the 60 fps budget, with mounting bounded by the view', async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const results: RunResult[] = [];
    for (const cards of [500, 2_000, 5_000]) {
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
      const firstRenderMs = await openBenchCanvas(page, cards);
      // The first 500 cards are the same at every size, so this view shows identical cards.
      const home = await homeView(page, 4);
      await homeView(page, 0);
      const run = await runPath(page);
      results.push({
        cards,
        firstRenderMs,
        homeMounted: home.mounted,
        homeDom: home.domElements,
        ...run,
      });
      await context.close();
    }

    const f = (n: number | null, d = 1) => (n === null ? 'n/a' : n.toFixed(d));
    for (const r of results) {
      console.log(
        `CANVAS BENCH cards=${r.cards} firstRenderMs=${r.firstRenderMs} homeMounted=${r.homeMounted} ` +
          `homeDom=${r.homeDom} fps=${f(r.fps)} ` +
          `onePercentLowFps=${f(r.onePercentLowFps)} p95FrameMs=${f(r.p95FrameMs)} ` +
          `worstFrameMs=${f(r.worstFrameMs)} frames=${r.frames} heapMb=${f(r.heapMb)} ` +
          `domElements=${r.domElements} mountedAtStart=${r.mountedAtStart} mountedMax=${r.mountedMax} ` +
          `dragHandlerMs=${f(r.dragHandlerMs, 2)} dragToFrameMs=${f(r.dragToFrameMs, 2)}`,
      );
    }
    console.log(
      `CANVAS BENCH S1 (5,000 plain cards, 165 Hz, WebView2): fps=${S1.fps} onePercentLowFps=${S1.onePercentLowFps} ` +
        `heapMb=${S1.heapMb} domElements=${S1.domElements} dragMs=${S1.dragMs}`,
    );

    // Mounting depends on the view, not on the size of the canvas (acceptance 4.2-A3).
    const mountedAtHome = results.map((r) => r.homeMounted);
    const domAtHome = results.map((r) => r.homeDom);
    expect(Math.min(...mountedAtHome)).toBeGreaterThan(0);
    expect(Math.max(...mountedAtHome) - Math.min(...mountedAtHome)).toBeLessThanOrEqual(2);
    expect(Math.max(...domAtHome) - Math.min(...domAtHome)).toBeLessThanOrEqual(30);
    for (const r of results) expect(r.mountedMax).toBeLessThan(400);
    const big = results[2] as RunResult;
    expect(big.cards).toBe(5_000);
    // The budget: 60 fps average while panning and zooming 5,000 cards. A 60 Hz display caps
    // the measurement at about 60, so 58 or more is read as meeting it; the printed numbers
    // are what the tracker records.
    expect(big.fps).toBeGreaterThanOrEqual(58);
  });
});

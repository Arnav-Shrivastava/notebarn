// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

/**
 * Sections on a 5,000-card canvas (prompt 4.5, R7), measured against a production build with the
 * method of `canvas-perf.spec.ts`: a scripted pan with one wheel event per frame. The canvas has
 * 5,000 cards and 3,500 connectors in 19 sections, one of them holding 500 cards. It reports the
 * frame rate while panning with every section open, the time to collapse the 500-card section
 * and then all of them, the frame rate with every section collapsed, the time to arrange the
 * 500-card section as a grid and as a mind map, and the time to open the suggestions panel.
 */
const PORT = 1424;
const OUT_DIR = 'dist-perf-canvas-sections';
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

interface Seeded {
  canvasId: string;
  /** The section holding 500 cards. */
  bigId: string;
  bigRect: { x: number; y: number; width: number; height: number };
  sectionIds: string[];
}

/** Seeds the benchmark canvas and groups its cards into 19 sections. */
async function seed(page: Page): Promise<Seeded> {
  return page.evaluate(async () => {
    type Item = { id: string; x: number; y: number; width: number; height: number };
    const w = window as unknown as {
      __notebarn_ipc: {
        listWorkspaces(): Promise<{ id: string }[]>;
        listCanvasContents(id: string): Promise<{ items: Item[] }>;
        createCanvasItems(input: unknown): Promise<unknown>;
        updateCanvasItems(patches: unknown[]): Promise<unknown>;
        updateCanvas(id: string, input: unknown): Promise<unknown>;
      };
      __notebarn_mock_store__: {
        canvases: {
          seedBench(ws: string, items: number, connectors: number, name?: string): string;
        };
      };
    };
    const [ws] = await w.__notebarn_ipc.listWorkspaces();
    const workspaceId = ws?.id ?? '';
    const canvasId = w.__notebarn_mock_store__.canvases.seedBench(
      workspaceId,
      5000,
      3500,
      'Sectioned',
    );
    const { items } = await w.__notebarn_ipc.listCanvasContents(canvasId);
    // The generator lays cards out in 100 columns; the block a card is in comes from its number.
    const blockOf = (item: Item): string => {
      const n = Number.parseInt(item.id.slice(6, 11), 10);
      const col = n % 100;
      const row = Math.floor(n / 100);
      if (col < 25 && row < 20) return 'big';
      return `${Math.floor(col / 25)}-${Math.floor(row / 10)}`;
    };
    const blocks = new Map<string, Item[]>();
    for (const item of items) {
      const key = blockOf(item);
      const list = blocks.get(key);
      if (list) list.push(item);
      else blocks.set(key, [item]);
    }
    const sections: Record<string, unknown>[] = [];
    const rects = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const [key, members] of blocks) {
      const left = Math.min(...members.map((m) => m.x)) - 24;
      const top = Math.min(...members.map((m) => m.y)) - 64;
      const right = Math.max(...members.map((m) => m.x + m.width)) + 24;
      const bottom = Math.max(...members.map((m) => m.y + m.height)) + 24;
      const rect = { x: left, y: top, width: right - left, height: bottom - top };
      rects.set(key, rect);
      sections.push({
        id: `section-${key}`,
        itemType: 'section',
        content: key,
        orderKey: 'a0',
        ...rect,
      });
    }
    await w.__notebarn_ipc.createCanvasItems({ workspaceId, canvasId, items: sections });
    await w.__notebarn_ipc.updateCanvasItems(
      items.map((item) => ({ id: item.id, parentItemId: `section-${blockOf(item)}` })),
    );
    const big = rects.get('big') as { x: number; y: number; width: number; height: number };
    // Start at 100 %, the top left of the big section just inside the canvas.
    await w.__notebarn_ipc.updateCanvas(canvasId, {
      viewport: JSON.stringify({ x: 40 - big.x, y: 120 - big.y, zoom: 1 }),
    });
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    return {
      canvasId,
      bigId: 'section-big',
      bigRect: big,
      sectionIds: sections.map((s) => s.id as string),
    };
  });
}

interface PanResult {
  fps: number;
  p95Ms: number;
  worstMs: number;
  mounted: number;
  connectorsDrawn: number;
}

/** 120 frames of a slow pan, one wheel event per frame, timed from frame to frame. */
async function measurePan(page: Page): Promise<PanResult> {
  return page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const frames: number[] = [];
    let last = await new Promise<number>((r) => requestAnimationFrame(r));
    for (let i = 0; i < 120; i++) {
      el.dispatchEvent(
        new WheelEvent('wheel', { deltaX: 6, deltaY: 2, bubbles: true, cancelable: true }),
      );
      const now = await new Promise<number>((r) => requestAnimationFrame(r));
      frames.push(now - last);
      last = now;
    }
    const sorted = [...frames].sort((a, b) => a - b);
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    const debug = window.__notebarn_canvas_debug;
    return {
      fps: 1000 / avg,
      p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      worstMs: sorted[sorted.length - 1] ?? 0,
      mounted: debug?.mounted ?? 0,
      connectorsDrawn: debug?.connectorsDrawn ?? 0,
    };
  });
}

/** The same canvas with no sections, for comparison. */
async function seedPlain(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const w = window as unknown as {
      __notebarn_ipc: { listWorkspaces(): Promise<{ id: string }[]> };
      __notebarn_mock_store__: {
        canvases: {
          seedBench(ws: string, items: number, connectors: number, name?: string): string;
        };
      };
    };
    const [ws] = await w.__notebarn_ipc.listWorkspaces();
    w.__notebarn_mock_store__.canvases.seedBench(ws?.id ?? '', 5000, 3500, 'Plain');
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
  });
}

async function openByName(page: Page, name: string): Promise<void> {
  await page.getByTestId('sidebar-canvases').getByText(name, { exact: true }).click();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.waitForFunction(() => (window.__notebarn_canvas_debug?.frames ?? 0) > 0);
  await page.getByTestId('canvas-surface').focus();
}

interface PathResult {
  fps: number;
  onePercentLowFps: number;
  p95Ms: number;
  worstMs: number;
  mountedMax: number;
}

/** Puts world (0, 0) at the top left of the canvas at 100 % and lets mounting settle. */
async function homeView(page: Page): Promise<void> {
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('0');
  await page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    await frame();
    const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
    el.dispatchEvent(
      new WheelEvent('wheel', { deltaX: v.x, deltaY: v.y, bubbles: true, cancelable: true }),
    );
    for (let i = 0; i < 20; i++) await frame();
  });
}

/** The path of `canvas-perf.spec.ts` (spike S1): five seconds of pan and zoom between 0.3x and 1.2x. */
async function runS1Path(page: Page): Promise<PathResult> {
  return page.evaluate(async () => {
    const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    let mountedMax = 0;
    const durations: number[] = [];
    const started = performance.now();
    let last = started;
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        durations.push(now - last);
        last = now;
        const t = (now - started) / 1000;
        const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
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
    return {
      fps: durations.length / seconds,
      onePercentLowFps: 1000 / pct(0.99),
      p95Ms: pct(0.95),
      worstMs: sorted[sorted.length - 1] ?? 0,
      mountedMax,
    };
  });
}

type Edits = {
  toggleCollapse(id: string): Promise<boolean>;
  arrangeSection(mode: string): Promise<boolean>;
  flush(): Promise<unknown>;
};

/** Runs `step` (an edit), waits for its write and the next frame, and returns the milliseconds. */
async function timeEdit(page: Page, step: string, arg: string): Promise<number> {
  return page.evaluate(
    async ({ s, a }) => {
      const edits = (window as unknown as { __notebarn_canvas_edits: Edits })
        .__notebarn_canvas_edits;
      const t0 = performance.now();
      if (s === 'collapse') await edits.toggleCollapse(a);
      else await edits.arrangeSection(a);
      await edits.flush();
      await new Promise((r) => requestAnimationFrame(r));
      return performance.now() - t0;
    },
    { s: step, a: arg },
  );
}

test.describe('Sections at 5,000 cards (production build)', { tag: '@speed' }, () => {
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

  test('collapses, arranges and suggests on a canvas of 5,000 cards in 19 sections', async ({
    browser,
  }) => {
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
    // The same 5,000 cards with no sections, for comparison.
    await seedPlain(page);
    await openByName(page, 'Plain');
    await homeView(page);
    const plainPath = await runS1Path(page);
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(500);
    const plainFit = await measurePan(page);

    const seeded = await seed(page);
    expect(seeded.sectionIds).toHaveLength(19);
    const opened = performance.now();
    await openByName(page, 'Sectioned');
    const openMs = performance.now() - opened;
    await homeView(page);
    const openPath = await runS1Path(page);

    // Every section open: pan at 100 % and zoomed out to see everything.
    const openZoomIn = await measurePan(page);
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(500);
    const openZoomOut = await measurePan(page);

    // Collapse the 500-card section, and then every section.
    const collapseBig = await timeEdit(page, 'collapse', seeded.bigId);
    let collapseAll = collapseBig;
    for (const id of seeded.sectionIds) {
      if (id !== seeded.bigId) collapseAll += await timeEdit(page, 'collapse', id);
    }
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(500);
    const collapsedZoomOut = await measurePan(page);
    await homeView(page);
    const collapsedPath = await runS1Path(page);
    const collapsedMounted = await page.evaluate(
      () => document.querySelectorAll('[data-testid="canvas-card"]').length,
    );
    const expandBig = await timeEdit(page, 'collapse', seeded.bigId);

    // Arrange the 500-card section: select it by its title strip, then grid and mind map.
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(500);
    // Fit all is limited to 10 % and does not show everything: pan so the section is in view.
    await page.evaluate((r) => {
      const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
      const box = el.getBoundingClientRect();
      const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
      const wantX = box.width / 2 - (r.x + 300) * v.zoom;
      const wantY = box.height / 2 - (r.y + 20) * v.zoom;
      el.dispatchEvent(
        new WheelEvent('wheel', {
          deltaX: v.x - wantX,
          deltaY: v.y - wantY,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, seeded.bigRect);
    await page.waitForTimeout(300);
    const view = await page.evaluate(() => window.__notebarn_canvas_debug?.viewport);
    const area = await page.getByTestId('canvas-surface').boundingBox();
    if (!view || !area) throw new Error('The canvas is not on screen.');
    await page.mouse.click(
      area.x + view.x + (seeded.bigRect.x + 300) * view.zoom,
      area.y + view.y + (seeded.bigRect.y + 20) * view.zoom,
    );
    await expect
      .poll(() => page.evaluate(() => window.__notebarn_canvas_debug?.selection ?? []))
      .toEqual([seeded.bigId]);
    const gridMs = await timeEdit(page, 'arrange', 'grid');
    const mindMs = await timeEdit(page, 'arrange', 'mindmap');

    // Suggestions: the time from opening the panel to the result, over 5,000 cards.
    const suggestMs = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const t0 = performance.now();
          (
            document.querySelector('[data-testid="canvas-suggestions-toggle"]') as HTMLElement
          ).click();
          const check = () => {
            if (
              document.querySelector(
                '[data-testid="canvas-suggestions-none"], [data-testid="canvas-suggestion"]',
              )
            ) {
              resolve(performance.now() - t0);
            } else {
              requestAnimationFrame(check);
            }
          };
          check();
        }),
    );

    const f = (n: number) => n.toFixed(1);
    const line = (label: string, r: PanResult) =>
      `${label}: fps=${f(r.fps)} p95Ms=${f(r.p95Ms)} worstMs=${f(r.worstMs)} mounted=${r.mounted} connectorsDrawn=${r.connectorsDrawn}`;
    const path = (label: string, r: PathResult) =>
      `${label}: fps=${f(r.fps)} onePercentLowFps=${f(r.onePercentLowFps)} p95Ms=${f(r.p95Ms)} worstMs=${f(r.worstMs)} mountedMax=${r.mountedMax}`;
    console.log(`CANVAS SECTIONS BENCH ${path('S1 path, 5,000 cards, no sections', plainPath)}`);
    console.log(`CANVAS SECTIONS BENCH ${line('pan, no sections, fit all', plainFit)}`);
    console.log(`CANVAS SECTIONS BENCH ${path('S1 path, 19 sections, all open', openPath)}`);
    console.log(
      `CANVAS SECTIONS BENCH ${path('S1 path, 19 sections, all collapsed', collapsedPath)}`,
    );
    console.log(`CANVAS SECTIONS BENCH open canvas (5,000 cards, 19 sections): ${f(openMs)} ms`);
    console.log(`CANVAS SECTIONS BENCH ${line('pan, all open, 100 %', openZoomIn)}`);
    console.log(`CANVAS SECTIONS BENCH ${line('pan, all open, fit all', openZoomOut)}`);
    console.log(`CANVAS SECTIONS BENCH collapse the 500-card section: ${f(collapseBig)} ms`);
    console.log(
      `CANVAS SECTIONS BENCH collapse all 19 sections one by one: ${f(collapseAll)} ms in total`,
    );
    console.log(`CANVAS SECTIONS BENCH ${line('pan, all collapsed, fit all', collapsedZoomOut)}`);
    console.log(
      `CANVAS SECTIONS BENCH cards on the page with every section collapsed: ${collapsedMounted}`,
    );
    console.log(`CANVAS SECTIONS BENCH expand the 500-card section: ${f(expandBig)} ms`);
    console.log(`CANVAS SECTIONS BENCH arrange the 500-card section as a grid: ${f(gridMs)} ms`);
    console.log(
      `CANVAS SECTIONS BENCH arrange the 500-card section as a mind map: ${f(mindMs)} ms`,
    );
    console.log(
      `CANVAS SECTIONS BENCH suggestions panel, 5,000 cards, 3,500 connectors: ${f(suggestMs)} ms`,
    );

    // Collapsed sections take their members off the page.
    expect(collapsedMounted).toBeLessThan(40);
    await context.close();
  });
});

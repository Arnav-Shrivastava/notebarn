// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The canvas benchmark inside the running app, for timing the real desktop webview (WebView2 on
 * Windows, WKWebView on macOS). Development builds only: `main.tsx` imports this file behind
 * `import.meta.env.DEV`, so production builds leave it out entirely.
 *
 * Start it with `?bench=canvas` in the browser preview, or in the desktop app with
 * `VITE_NOTEBARN_BENCH=canvas` (see `docs/canvas-engine.md`). It uses the canvases named
 * "Benchmark: N cards" (from the Rust seeder or a previous run) or creates them, then runs the
 * method of spike S1 and `e2e/canvas-perf.spec.ts` on each: a 5-second pan and zoom path with
 * the zoom between 0.3x and 1.2x, and a 60-step drag of one card. Results appear on screen, in
 * the console, and in each benchmark canvas's description, so a run in a throwaway library can
 * be read back afterwards.
 */
import { BENCH_SEED, type Canvas, generateBenchCanvas } from '@notebarn/core';
import { requestOpenCanvas } from '../../../lib/canvasDirectory';
import { ipc, isTauriEnvironment } from '../../../lib/ipc';

const SIZES = [500, 2_000, 5_000] as const;

export interface CanvasBenchResult {
  cards: number;
  environment: string;
  firstRenderMs: number;
  fps: number;
  onePercentLowFps: number;
  p95FrameMs: number;
  worstFrameMs: number;
  heapMb: number | null;
  domElements: number;
  mountedMax: number;
  dragHandlerMs: number;
  dragToFrameMs: number;
}

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function panel(): HTMLElement {
  let el = document.getElementById('canvas-bench-panel');
  if (!el) {
    el = document.createElement('div');
    el.id = 'canvas-bench-panel';
    el.setAttribute('role', 'status');
    el.style.cssText =
      'position:fixed;bottom:8px;left:8px;z-index:9999;max-width:640px;padding:8px 10px;' +
      'font:12px/1.4 ui-monospace,monospace;background:#fff;color:#2b2a27;border:1px solid #b4372e;' +
      'border-radius:6px;white-space:pre-wrap';
    document.body.appendChild(el);
  }
  return el;
}

function log(line: string): void {
  console.log(`[canvas bench] ${line}`);
  const el = panel();
  el.textContent = `${el.textContent ?? ''}${line}\n`;
}

async function workspaceId(): Promise<string> {
  const [ws] = await ipc.listWorkspaces();
  if (!ws) throw new Error('No workspace to run the benchmark in.');
  return ws.id;
}

async function ensureCanvas(ws: string, cards: number, existing: Canvas[]): Promise<string> {
  const name = `Benchmark: ${cards} cards`;
  const found = existing.find((c) => c.name === name);
  if (found) return found.id;
  log(`creating "${name}"…`);
  const data = generateBenchCanvas(BENCH_SEED, cards, Math.round(cards * 0.7));
  const canvas = await ipc.createCanvas({ workspaceId: ws, name });
  // Image items need a stored image; in the app the Rust seeder makes one. Here they are
  // plain cards so the run needs nothing outside the webview.
  const created = await ipc.createCanvasItems({
    workspaceId: ws,
    canvasId: canvas.id,
    items: data.items.map((g) => ({
      itemType: 'card',
      x: g.x,
      y: g.y,
      width: g.width,
      height: g.height,
      textPreview: g.text,
    })),
  });
  await ipc.createCanvasConnectors({
    workspaceId: ws,
    canvasId: canvas.id,
    connectors: data.connectors.map((l) => ({
      fromItemId: created[l.from]?.id ?? '',
      toItemId: created[l.to]?.id ?? '',
    })),
  });
  return canvas.id;
}

async function openAndWait(canvasId: string): Promise<number> {
  const started = performance.now();
  const ready = new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener('notebarn:canvas-ready', done);
      resolve();
    };
    window.addEventListener('notebarn:canvas-ready', done);
  });
  requestOpenCanvas(canvasId);
  await ready;
  await frame();
  return performance.now() - started;
}

function surface(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[data-testid="canvas-surface"]');
  if (!el) throw new Error('The canvas is not open.');
  return el;
}

async function homeView(): Promise<void> {
  const el = surface();
  el.focus();
  el.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }));
  await frame();
  const v = window.__notebarn_canvas_debug?.viewport ?? { x: 0, y: 0, zoom: 1 };
  el.dispatchEvent(
    new WheelEvent('wheel', { deltaX: v.x, deltaY: v.y, bubbles: true, cancelable: true }),
  );
  for (let i = 0; i < 10; i++) await frame();
}

async function runPath(): Promise<
  Omit<CanvasBenchResult, 'cards' | 'environment' | 'firstRenderMs'>
> {
  const el = surface();
  const box = el.getBoundingClientRect();
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  let mountedMax = window.__notebarn_canvas_debug?.mounted ?? 0;
  const durations: number[] = [];
  const started = performance.now();
  let last = started;
  for (;;) {
    const now = await frame();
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
    if (now - started >= 5000) break;
  }
  const seconds = (performance.now() - started) / 1000;
  const sorted = durations.slice(1).sort((a, b) => a - b);
  const pct = (p: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const domElements = document.querySelectorAll('*').length;

  const card = document.querySelector<HTMLElement>('[data-testid="canvas-card"]');
  const handler: number[] = [];
  const toFrame: number[] = [];
  if (card) {
    const r = card.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0 };
    card.dispatchEvent(
      new PointerEvent('pointerdown', { ...opts, clientX: r.left + 20, clientY: r.top + 20 }),
    );
    for (let i = 1; i <= 60; i++) {
      const t0 = performance.now();
      card.dispatchEvent(
        new PointerEvent('pointermove', {
          ...opts,
          clientX: r.left + 20 + i * 3,
          clientY: r.top + 20 + i,
        }),
      );
      handler.push(performance.now() - t0);
      await frame();
      toFrame.push(performance.now() - t0);
    }
    // Escape cancels the drag, so the run does not move a card in the library.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    fps: durations.length / seconds,
    onePercentLowFps: 1000 / pct(0.99),
    p95FrameMs: pct(0.95),
    worstFrameMs: sorted[sorted.length - 1] ?? 0,
    heapMb: memory ? memory.usedJSHeapSize / 1024 / 1024 : null,
    domElements,
    mountedMax,
    dragHandlerMs: avg(handler),
    dragToFrameMs: avg(toFrame),
  };
}

function format(r: CanvasBenchResult): string {
  const f = (n: number | null, d = 1) => (n === null ? 'n/a' : n.toFixed(d));
  return (
    `cards=${r.cards} firstRenderMs=${f(r.firstRenderMs, 0)} fps=${f(r.fps)} ` +
    `onePercentLowFps=${f(r.onePercentLowFps)} p95FrameMs=${f(r.p95FrameMs)} worstFrameMs=${f(r.worstFrameMs)} ` +
    `heapMb=${f(r.heapMb)} domElements=${r.domElements} mountedMax=${r.mountedMax} ` +
    `dragHandlerMs=${f(r.dragHandlerMs, 2)} dragToFrameMs=${f(r.dragToFrameMs, 2)}`
  );
}

/** Runs the benchmark once the app has started. */
export async function startCanvasBench(): Promise<CanvasBenchResult[]> {
  const environment = `${isTauriEnvironment() ? 'desktop app' : 'browser preview'}, ${navigator.userAgent}, devicePixelRatio ${window.devicePixelRatio}, development build`;
  for (let i = 0; i < 200 && !document.querySelector('[data-testid="sidebar-canvases"]'); i++) {
    await wait(100);
  }
  log(`started (${environment})`);
  const ws = await workspaceId();
  const existing = await ipc.listCanvases(ws);
  const results: CanvasBenchResult[] = [];
  for (const cards of SIZES) {
    const id = await ensureCanvas(ws, cards, existing);
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    await wait(300);
    const firstRenderMs = await openAndWait(id);
    await homeView();
    const run = await runPath();
    const result: CanvasBenchResult = { cards, environment, firstRenderMs, ...run };
    results.push(result);
    log(format(result));
    await ipc.updateCanvas(id, {
      description: `Last benchmark ${new Date().toISOString()}: ${format(result)} (${environment})`,
    });
  }
  log('done');
  (window as unknown as { __notebarn_canvas_bench?: CanvasBenchResult[] }).__notebarn_canvas_bench =
    results;
  return results;
}

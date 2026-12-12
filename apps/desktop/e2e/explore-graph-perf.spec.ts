// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openLibrary, openReference, setDiscovery } from './helpers/discovery';

// Prompt 7.5, A2: the citation neighbourhood holds the frame rate at 1,000 nodes. Measured the way
// the workspace graph is (graph.spec.ts): a 5-second scripted pan and zoom on the canvas.

test('the neighbourhood graph holds 58 fps or better at 1,000 nodes, and stops at its limit', {
  tag: '@speed',
}, async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page);
  await setDiscovery(page, { expansionSize: 200 });
  await openReference(page, 'Effects of school start time on adolescent sleep');
  await page.getByTestId('item-tab-explore').click();
  await page.getByTestId('explore-go').click();
  await page.getByTestId('explore-tab-graph').click();
  await page.getByTestId('graph-go').click();
  await expect(page.getByTestId('neighbourhood')).toBeVisible();

  // Expand works until the graph is at its limit. Each expansion adds at most 200.
  for (let i = 0; i < 8; i += 1) {
    const text = (await page.getByTestId('graph-count').textContent()) ?? '';
    const shown = Number(/^(\d+) works/.exec(text)?.[1] ?? 0);
    if (shown >= 1000) break;
    await page.getByTestId('graph-expand').first().click();
    await expect(page.getByTestId('graph-count')).not.toHaveText(text, { timeout: 20_000 });
  }
  await expect(page.getByTestId('graph-count')).toContainText('1000 works are drawn');
  await expect(page.getByTestId('neighbourhood')).toContainText('at its limit of 1000 works');

  const canvas = page.getByTestId('neighbourhood-canvas').locator('canvas');
  await expect(canvas).toHaveAttribute('data-node-count', '1000');
  const layoutStarted = Date.now();
  await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 120_000 });
  const layoutSeconds = (Date.now() - layoutStarted) / 1000;

  const result = await canvas.evaluate(async (el) => {
    const canvasEl = el as HTMLCanvasElement;
    const rect = canvasEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const framesBefore = Number(canvasEl.dataset.frames);
    const durations: number[] = [];
    const started = performance.now();
    let last = started;
    let tick = 0;
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        durations.push(now - last);
        last = now;
        tick += 1;
        const zoomIn = Math.floor(tick / 45) % 2 === 0;
        canvasEl.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: zoomIn ? -40 : 40,
            clientX: cx,
            clientY: cy,
            bubbles: true,
            cancelable: true,
          }),
        );
        canvasEl.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: tick % 2 === 0 ? 'ArrowLeft' : 'ArrowRight',
            bubbles: true,
          }),
        );
        if (now - started < 5000) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const seconds = (performance.now() - started) / 1000;
    const framesDrawn = Number(canvasEl.dataset.frames) - framesBefore;
    const sorted = durations.slice(1).sort((a, b) => a - b);
    return {
      fps: framesDrawn / seconds,
      framesDrawn,
      p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      worstFrameMs: sorted[sorted.length - 1] ?? 0,
    };
  });

  console.log(
    `DISCOVERY GRAPH BENCH nodes=1000 layoutSeconds=${layoutSeconds.toFixed(1)} fps=${result.fps.toFixed(1)} ` +
      `frames=${result.framesDrawn} p95FrameMs=${result.p95FrameMs.toFixed(1)} worstFrameMs=${result.worstFrameMs.toFixed(1)}`,
  );
  expect(result.fps).toBeGreaterThanOrEqual(58);
});

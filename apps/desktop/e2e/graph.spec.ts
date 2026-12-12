// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { createPage, openEditor, openPageFromSidebar } from './helpers/editor';

const HOME = 'Welcome to Notebarn';

async function openGraph(page: Page) {
  await page.locator('aside').getByText('Graph', { exact: true }).click();
  await expect(page.locator('[data-testid="graph-view"]')).toBeVisible();
}

test.describe('Workspace graph', () => {
  test('shows linked pages, filters by type, searches and opens a node', async ({ page }) => {
    await openEditor(page);
    await createPage(page, 'Page B');
    await openPageFromSidebar(page, HOME);
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('See [[Page');
    await expect(
      page.locator('[data-testid="wikilink-menu"] [data-testid="mention-item"]').first(),
    ).toContainText('Page B');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="wikilink"]')).toHaveCount(1);
    // Let the debounced save index the new link.
    await page.waitForTimeout(1200);

    await openGraph(page);
    const canvas = page.locator('[data-testid="graph-canvas"]');
    await expect(canvas).toBeVisible();
    await expect(page.locator('[data-testid="graph-stats"]')).toContainText('1 links');
    await expect(canvas).toHaveAttribute('data-edge-count', '1');
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 });

    // Type filters hide nodes without losing the others.
    await page.locator('[data-testid="graph-type-reference"]').uncheck();
    await expect(page.locator('[data-testid="graph-stats"]')).toContainText('1 links');
    await page.locator('[data-testid="graph-type-page"]').uncheck();
    await expect(page.locator('[data-testid="graph-stats"]')).toContainText('0 nodes');
    await page.locator('[data-testid="graph-type-page"]').check();
    await page.locator('[data-testid="graph-type-reference"]').check();

    // Search centres the node; clicking the centre of the canvas opens its page.
    await page.locator('[data-testid="graph-search"]').fill('Page B');
    await page.locator('[data-testid="graph-search-result"]').first().click();
    await expect(page.locator('[data-testid="graph-depth"]')).toBeEnabled();
    await page.waitForTimeout(300);
    const box = await canvas.boundingBox();
    if (!box) throw new Error('canvas has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('[data-testid="graph-hover-card"]')).toContainText('Page B');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('Page B');
  });

  test('the page footer shows a local graph of its immediate neighbours', async ({ page }) => {
    await openEditor(page);
    await createPage(page, 'Neighbour');
    await openPageFromSidebar(page, HOME);
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Related: [[Neighbour');
    await expect(
      page.locator('[data-testid="wikilink-menu"] [data-testid="mention-item"]').first(),
    ).toContainText('Neighbour');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1200);

    await page.locator('[data-testid="backlinks-toggle"]').click();
    const local = page.locator('[data-testid="local-graph"] [data-testid="graph-canvas"]');
    await expect(local).toHaveAttribute('data-node-count', '2');
    await expect(local).toHaveAttribute('data-edge-count', '1');
  });
});

test.describe('Graph performance', () => {
  test('renders 5,000 nodes and keeps panning and zooming at 55 fps or better', {
    tag: '@speed',
  }, async ({ page }) => {
    test.setTimeout(240_000);
    await openEditor(page);

    // Build a 5,000 page workspace with about two links per page directly in the data layer.
    const seeded = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const ids: string[] = [];
      for (let i = 0; i < 5000; i += 1) {
        const created = await ipc.createPage({
          workspaceId: 'default-ws',
          parentPageId: null,
          title: `Bench node ${i}`,
          icon: null,
          coverUrl: null,
          position: null,
          orderKey: null,
          pageFont: null,
          width: null,
          isLocked: null,
        });
        ids.push(created.id);
      }
      for (let i = 0; i < ids.length; i += 1) {
        const next = ids[(i + 1) % ids.length] as string;
        const far = ids[(i * 37 + 11) % ids.length] as string;
        await ipc.syncPageLinks({
          workspaceId: 'default-ws',
          pageId: ids[i] as string,
          links: [next, far].map((targetId) => ({
            targetId,
            targetType: 'page',
            linkType: 'wikilink',
            label: null,
            context: null,
          })),
        });
      }
      return ids.length;
    });
    expect(seeded).toBe(5000);

    await openGraph(page);
    const canvas = page.locator('[data-testid="graph-canvas"]');
    await expect(canvas).toHaveAttribute('data-node-count', /^50\d\d$/, { timeout: 60_000 });
    const layoutStarted = Date.now();
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 180_000 });
    const layoutSeconds = (Date.now() - layoutStarted) / 1000;

    const result = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid="graph-canvas"]') as HTMLCanvasElement;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const framesBefore = Number(el.dataset.frames);
      const durations: number[] = [];
      const started = performance.now();
      let last = started;
      let tick = 0;

      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          durations.push(now - last);
          last = now;
          tick += 1;
          // Alternate zooming in and out around the middle, and pan sideways with the keyboard.
          const zoomIn = Math.floor(tick / 45) % 2 === 0;
          el.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: zoomIn ? -40 : 40,
              clientX: cx,
              clientY: cy,
              bubbles: true,
              cancelable: true,
            }),
          );
          el.dispatchEvent(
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

      // Let the final frame draw before reading the counter.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const seconds = (performance.now() - started) / 1000;
      const framesDrawn = Number(el.dataset.frames) - framesBefore;
      const sorted = durations.slice(1).sort((a, b) => a - b);
      return {
        fps: framesDrawn / seconds,
        framesDrawn,
        seconds,
        p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
        worstFrameMs: sorted[sorted.length - 1] ?? 0,
      };
    });

    console.log(
      `GRAPH BENCH nodes=5000 layoutSeconds=${layoutSeconds.toFixed(1)} fps=${result.fps.toFixed(1)} ` +
        `frames=${result.framesDrawn} p95FrameMs=${result.p95FrameMs.toFixed(1)} worstFrameMs=${result.worstFrameMs.toFixed(1)}`,
    );
    expect(result.fps).toBeGreaterThanOrEqual(55);
  });
});

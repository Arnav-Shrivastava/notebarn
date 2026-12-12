// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The reader's selectable text must sit invisibly on the words drawn on the page. Without the text
// layer styles it showed as visible blue lines stacked on the left of the page, and selections and
// highlights landed in the wrong place.
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

async function openFirstPdf(page: Page) {
  await page.goto('/');
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  const firstRow = page.locator('[role="row"]').nth(1);
  await firstRow.hover();
  await firstRow.getByRole('button', { name: /^Open / }).click();
  await page.getByRole('button', { name: 'Open PDF' }).click();
  await expect(page.locator('.textLayer span').first()).toBeAttached({ timeout: 30000 });
}

interface LayerReport {
  canvas: { width: number; height: number };
  layer: { width: number; height: number; left: number; top: number };
  canvasLeft: number;
  canvasTop: number;
  sampled: number;
  onInk: number;
  visibleText: number;
  outsidePage: number;
}

/** Checks the first rendered page: the layer covers the canvas, words are invisible, sit inside
 * the page, and each sampled word has drawn ink under it. */
function inspectFirstPage(page: Page): Promise<LayerReport> {
  return page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>('.textLayer');
    const canvas = layer?.parentElement?.querySelector('canvas');
    if (!layer || !canvas) throw new Error('No rendered page');
    const c = canvas.getBoundingClientRect();
    const l = layer.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas context');
    const sx = canvas.width / c.width;
    const sy = canvas.height / c.height;

    const spans = [...layer.querySelectorAll<HTMLElement>('span')].filter(
      (s) => (s.textContent ?? '').trim().length >= 3 && s.children.length === 0,
    );
    let sampled = 0;
    let onInk = 0;
    let visibleText = 0;
    let outsidePage = 0;
    for (const span of spans.slice(0, 40)) {
      const r = span.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      sampled++;
      const color = getComputedStyle(span).color;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') visibleText++;
      if (
        r.left < c.left - 2 ||
        r.right > c.right + 2 ||
        r.top < c.top - 2 ||
        r.bottom > c.bottom + 2
      ) {
        outsidePage++;
        continue;
      }
      const x = Math.max(0, Math.floor((r.left - c.left) * sx));
      const y = Math.max(0, Math.floor((r.top - c.top) * sy));
      const w = Math.max(1, Math.min(canvas.width - x, Math.floor(r.width * sx)));
      const h = Math.max(1, Math.min(canvas.height - y, Math.floor(r.height * sy)));
      const pixels = ctx.getImageData(x, y, w, h).data;
      let dark = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        if (pixels[i + 3] > 0 && lum < 140) dark++;
      }
      if (dark / (w * h) > 0.02) onInk++;
    }
    return {
      canvas: { width: c.width, height: c.height },
      layer: { width: l.width, height: l.height, left: l.left, top: l.top },
      canvasLeft: c.left,
      canvasTop: c.top,
      sampled,
      onInk,
      visibleText,
      outsidePage,
    };
  });
}

function expectAligned(report: LayerReport) {
  // The layer covers the drawn page exactly.
  expect(Math.abs(report.layer.width - report.canvas.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(report.layer.height - report.canvas.height)).toBeLessThanOrEqual(2);
  expect(Math.abs(report.layer.left - report.canvasLeft)).toBeLessThanOrEqual(2);
  expect(Math.abs(report.layer.top - report.canvasTop)).toBeLessThanOrEqual(2);
  // Words are invisible, inside the page, and on the drawn words.
  expect(report.sampled).toBeGreaterThanOrEqual(5);
  expect(report.visibleText).toBe(0);
  expect(report.outsidePage).toBe(0);
  expect(report.onInk / report.sampled).toBeGreaterThanOrEqual(0.9);
}

test.describe('Reader text layer', () => {
  test('the selectable text is invisible and sits on the drawn words', async ({ page }) => {
    await openFirstPdf(page);
    await expect.poll(async () => (await inspectFirstPage(page)).sampled).toBeGreaterThanOrEqual(5);
    expectAligned(await inspectFirstPage(page));
  });

  test('it still sits on the words after zooming and rotating', async ({ page }) => {
    await openFirstPdf(page);
    await page.locator('select[aria-label="Zoom level"]').selectOption('150');
    await expect
      .poll(async () => {
        const r = await inspectFirstPage(page);
        return Math.abs(r.layer.width - r.canvas.width) <= 2 && r.sampled >= 5;
      })
      .toBe(true);
    expectAligned(await inspectFirstPage(page));

    await page.getByRole('button', { name: 'Rotate clockwise' }).click();
    await expect
      .poll(async () => {
        const r = await inspectFirstPage(page);
        return r.canvas.width > r.canvas.height && Math.abs(r.layer.width - r.canvas.width) <= 2;
      })
      .toBe(true);
    expectAligned(await inspectFirstPage(page));
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { card, live, openCanvasWith, surface } from './helpers/canvas';
import { openApp } from './helpers/database';

/** Prompt 4.7: the export dialog and the four files, checked by opening each one. */

const SEC = 'export-section';
const HOSTILE = '<script>alert(1)</script> & <img src=x onerror=alert(2)>';

const items = () => [
  {
    id: SEC,
    itemType: 'section',
    x: 0,
    y: 0,
    width: 560,
    height: 280,
    content: 'Methods',
    style: '{"color":"green"}',
  },
  { ...card(24, 64, 'The sample was drawn at random.'), parentItemId: SEC },
  { ...card(296, 64, HOSTILE), parentItemId: SEC },
  card(700, 64, 'A card outside any section'),
];

async function openFixture(page: Page, name = 'Export fixture') {
  await openApp(page);
  return openCanvasWith(page, items(), {
    name,
    connectors: [{ from: 1, to: 2, label: 'then' }],
  });
}

async function openDialog(page: Page) {
  await surface(page).focus();
  await page.getByTestId('canvas-export-open').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
}

/** Runs an export and returns the downloaded file's bytes. */
async function exportAs(page: Page, format: string, extra: () => Promise<void> = async () => {}) {
  await page.getByTestId(`export-format-${format}`).check();
  await extra();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-run').click(),
  ]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

function pngSize(bytes: Buffer): { width: number; height: number } {
  // The size is in the first chunk, right after the 8 byte signature.
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test.describe('Export a canvas', () => {
  test('PNG, SVG, PDF and a Markdown outline come out as real files', async ({ page }) => {
    const external: string[] = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol === 'data:') {
        return route.continue();
      }
      external.push(route.request().url());
      return route.abort();
    });
    await openFixture(page);
    await openDialog(page);
    await expect(page.getByTestId('export-limits')).toContainText('cut where it no longer fits');

    // PNG at 1x and at 2x: the second is twice the size.
    const one = await exportAs(page, 'png', async () => {
      await page.getByTestId('export-scale-1').check();
    });
    expect(one.name).toBe('Export fixture.png');
    expect(one.bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const two = await exportAs(page, 'png', async () => {
      await page.getByTestId('export-scale-2').check();
    });
    const a = pngSize(one.bytes);
    const b = pngSize(two.bytes);
    expect(b.width).toBe(a.width * 2);
    expect(Math.abs(b.height - a.height * 2)).toBeLessThanOrEqual(1);
    // A transparent background still gives a PNG.
    const clear = await exportAs(page, 'png', async () => {
      await page.getByTestId('export-background-transparent').check();
    });
    expect(clear.bytes.subarray(1, 4).toString()).toBe('PNG');
    await page.getByTestId('export-background-page').check();

    // SVG: the same bytes every time, and a script in a card is only text.
    const svg1 = await exportAs(page, 'svg');
    const svg2 = await exportAs(page, 'svg');
    expect(svg1.name).toBe('Export fixture.svg');
    expect(svg1.bytes.equals(svg2.bytes)).toBe(true);
    const text = svg1.bytes.toString('utf8');
    expect(text.startsWith('<?xml')).toBe(true);
    expect(text).toContain('<svg');
    expect(text).toContain('Methods');
    expect(text).not.toMatch(/<script/i);
    expect(text).toContain('&lt;script&gt;');
    expect(text.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:\/\//);

    // PDF: one page, titled, sized to the content.
    const pdf = await exportAs(page, 'pdf');
    expect(pdf.name).toBe('Export fixture.pdf');
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Export fixture');
    const size = doc.getPage(0).getSize();
    expect(size.width).toBeGreaterThan(900);
    await expect(page.getByTestId('export-notes')).toContainText('not selectable');

    // Markdown: the section as a heading, its cards under it, the loose card under Unsorted.
    const md1 = await exportAs(page, 'md');
    const md2 = await exportAs(page, 'md');
    expect(md1.bytes.equals(md2.bytes)).toBe(true);
    const outline = md1.bytes.toString('utf8');
    expect(outline).toContain('# Export fixture');
    expect(outline).toContain('## Methods');
    expect(outline.indexOf('The sample was drawn at random.')).toBeGreaterThan(
      outline.indexOf('## Methods'),
    );
    expect(outline).toContain('## Unsorted');
    expect(outline).toContain('A card outside any section');
    expect(outline).toContain('## Connections');
    expect(outline).toContain('(then)');
    expect(outline).not.toMatch(/(^|[^\\])<script/);
    expect(external).toEqual([]);
  });

  test('scope: the selection, and what is on screen', async ({ page }) => {
    const { ids } = await openFixture(page, 'Scope export');
    const [, one] = ids as string[];
    await page.locator(`[data-item-id="${one}"]`).click({ position: { x: 20, y: 20 } });
    await openDialog(page);
    const selected = await exportAs(page, 'md', async () => {
      await page.getByTestId('export-scope-selection').check();
    });
    const outline = selected.bytes.toString('utf8');
    expect(outline).toContain('The sample was drawn at random.');
    expect(outline).not.toContain('A card outside any section');
    // Nothing selected: that choice is off.
    await page.keyboard.press('Escape');
    await surface(page).focus();
    await page.keyboard.press('Escape');
    await openDialog(page);
    await expect(page.getByTestId('export-scope-selection')).toBeDisabled();
  });

  test('a canvas too large for the picture is exported at a lower size, and the dialog says so first', async ({
    page,
  }) => {
    await openApp(page);
    await openCanvasWith(
      page,
      [card(0, 0, 'Far left'), card(40_000, 0, 'Far right'), card(0, 14_000, 'Far down')],
      { name: 'Huge export' },
    );
    await openDialog(page);
    await page.getByTestId('export-format-png').check();
    await page.getByTestId('export-scale-3').check();
    await expect(page.getByTestId('export-limits')).toContainText('instead of 3x');
    const png = await exportAs(page, 'png');
    const size = pngSize(png.bytes);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(16_384);
    await expect(page.getByTestId('export-notes')).toContainText('instead of 3x');
    // The outline has no size limit.
    await page.getByTestId('export-format-md').check();
    await expect(page.getByTestId('export-limits')).toContainText('keeps order and text');
  });

  test('the dialog passes axe and announces its progress', async ({ page }) => {
    await openFixture(page, 'Axe export');
    await openDialog(page);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('[data-testid="export-dialog"]')
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await expect(page.getByTestId('export-progress')).toHaveAttribute('aria-live', 'polite');
    await exportAs(page, 'svg');
    await expect(page.getByTestId('export-progress')).toContainText('Saved "Axe export.svg"');
    // Escape closes it and the canvas has focus again.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('export-dialog')).toBeHidden();
    await expect(live(page)).toBeAttached();
  });

  test('the command palette opens it', async ({ page }) => {
    await openFixture(page, 'Palette export');
    await surface(page).focus();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Canvas: export as PNG');
    await page
      .getByRole('option', { name: 'Canvas: export as PNG, PDF, SVG or Markdown…', exact: true })
      .click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
  });
});

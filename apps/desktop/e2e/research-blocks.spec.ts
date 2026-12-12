// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openEditor, warmKatex, warmMermaid } from './helpers/editor';

// 1x1 transparent PNG
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test.describe('Figures, footnotes and navigation blocks', () => {
  test('figures number automatically and @fig mentions cross-reference them', async ({ page }) => {
    const editor = await openEditor(page);

    await page.keyboard.type('/figure');
    await page.keyboard.press('Enter');
    await page
      .locator('[data-testid="figure-file"]')
      .setInputFiles({ name: 'overview.png', mimeType: 'image/png', buffer: PNG_BYTES });
    await expect(page.locator('[data-testid="figure-image"]')).toBeVisible();

    await page.locator('[data-testid="figure-label"]').fill('overview');
    await page.locator('.figure-caption').click();
    await page.keyboard.type('System overview');
    await expect(page.locator('[data-testid="figure-number"]')).toHaveText('Figure 1:');

    await page.keyboard.press('Enter');
    await page.keyboard.type('As shown in @fig:over');
    await page.locator('[data-testid="mention-item"]', { hasText: 'fig:overview' }).click();
    await expect(page.locator('[data-testid="cross-ref"][data-label="fig:overview"]')).toHaveText(
      'Figure 1',
    );
    await expect(editor).toContainText('System overview');
  });

  test('[^1] creates numbered footnotes compiled into a bottom area', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('First claim[^1]');
    await expect(page.locator('[data-testid="footnote-ref"]')).toHaveCount(1);
    // The new footnote's text field takes focus so the note can be written straight away.
    await expect(page.getByLabel('Footnote 1 text')).toBeFocused();
    await page.keyboard.type('Source: field notes, 2026.');

    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Second claim[^2]');
    await expect(page.getByLabel('Footnote 2 text')).toBeFocused();
    await page.keyboard.type('See appendix B.');

    const area = page.locator('[data-testid="footnote-area"]');
    await expect(area.getByLabel('Footnote 1 text')).toHaveValue('Source: field notes, 2026.');
    await expect(area.getByLabel('Footnote 2 text')).toHaveValue('See appendix B.');
    await expect(page.locator('[data-testid="footnote-ref"]')).toHaveText(['1', '2']);
  });

  test('the table of contents lists headings live and jumps to them', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('/h1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Introduction');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/toc');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/h2');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Methods');

    const entries = page.locator('[data-testid="toc-entry"]');
    await expect(entries).toHaveText(['Introduction', 'Methods']);

    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/h2');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Results');
    await expect(entries).toHaveText(['Introduction', 'Methods', 'Results']);

    await entries.nth(2).click();
    await expect(page.locator('.notebarn-editor h2', { hasText: 'Results' })).toBeInViewport();
  });
});

test.describe('Markdown export', () => {
  test('research blocks are exported instead of being dropped', async ({ page, context }) => {
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {
      // clipboard permissions are best-effort in this browser
    }
    await openEditor(page);
    await warmKatex(page);
    await page.keyboard.type('Cited ');
    await page.keyboard.type('@fowler');
    await expect(page.locator('[data-testid="mention-item"]').first()).toContainText(
      'Fault-Tolerant',
    );
    await page.keyboard.press('Enter');
    await page.keyboard.type(' with $x^2$ and a note[^1]');
    await page.keyboard.type('Check the appendix.');

    await page.locator('button[aria-label="Copy Markdown: copy page as Markdown"]').click();
    await expect(page.locator('text=Copied')).toBeVisible();
    const markdown = await page.evaluate(() => navigator.clipboard.readText());
    expect(markdown).toContain('(Fowler, 2012)');
    expect(markdown).toContain('$x^2$');
    expect(markdown).toContain('[^1]');
    expect(markdown).toContain('[^1]: Check the appendix.');
  });
});

test.describe('Mermaid and drawing blocks', () => {
  test('a Mermaid block renders a diagram and reports syntax errors', async ({ page }) => {
    await openEditor(page);
    await warmMermaid(page);
    await page.keyboard.type('/diagram');
    await page.keyboard.press('Enter');

    await expect(page.locator('[data-testid="mermaid-svg"] svg')).toBeVisible({ timeout: 30_000 });

    await page.locator('[data-testid="mermaid-toggle"]').click();
    const source = page.locator('[data-testid="mermaid-source"]');
    await source.fill('flowchart LR\n  A[Start] --> B[Finish]\n  B --> C[Review]');
    await expect(page.locator('[data-testid="mermaid-svg"]')).toContainText('Review', {
      timeout: 30_000,
    });

    await source.fill('flowchart LR\n  A[Start] -->');
    await expect(page.locator('[data-testid="mermaid-error"]')).toBeVisible({ timeout: 30_000 });
  });

  test('the drawing block records shapes from the pointer and the keyboard', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('/drawing');
    await page.keyboard.press('Enter');

    const canvas = page.locator('[data-testid="drawing-canvas"]');
    await expect(canvas).toHaveAttribute('data-shape-count', '0');

    await page.locator('[data-testid="drawing-tool-rect"]').click();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('canvas has no bounding box');
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 140, { steps: 5 });
    await page.mouse.up();
    await expect(canvas).toHaveAttribute('data-shape-count', '1');

    await page.locator('[data-testid="drawing-tool-arrow"]').click();
    await canvas.focus();
    await page.keyboard.press('Enter');
    await expect(canvas).toHaveAttribute('data-shape-count', '2');

    await page.locator('[data-testid="drawing-tool-pen"]').click();
    await page.mouse.move(box.x + 300, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 360, box.y + 160, { steps: 8 });
    await page.mouse.up();
    await expect(canvas).toHaveAttribute('data-shape-count', '3');

    await page.locator('[data-testid="drawing-undo"]').click();
    await expect(canvas).toHaveAttribute('data-shape-count', '2');
  });
});

test.describe('Offline rendering', () => {
  test('KaTeX equations and Mermaid diagrams render with zero external network requests', async ({
    page,
  }) => {
    const external: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (
        !/^(http:\/\/127\.0\.0\.1:1420|http:\/\/localhost:1420|data:|blob:|ws:\/\/127\.0\.0\.1)/.test(
          url,
        )
      ) {
        external.push(url);
      }
    });
    // Anything that is not the local dev server is unreachable, as it would be offline.
    await page.route(
      (url) => !['127.0.0.1', 'localhost'].includes(url.hostname),
      (route) => route.abort('internetdisconnected'),
    );

    await openEditor(page);
    await warmKatex(page);
    await warmMermaid(page);

    await page.keyboard.type('Inline $\\alpha + \\beta$ math');
    await page.keyboard.press('Enter');
    await page.keyboard.type('$$ ');
    await page.locator('[data-testid="math-source"]').fill('\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/diagram');
    await page.keyboard.press('Enter');

    await expect(page.locator('[data-testid="math-inline"] .katex')).toHaveCount(1);
    await expect(page.locator('[data-testid="math-block"] .katex-display')).toHaveCount(1);
    await expect(page.locator('[data-testid="mermaid-svg"] svg')).toBeVisible({ timeout: 30_000 });

    // KaTeX fonts must come from the app bundle, not a CDN.
    const fontsReady = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).filter((f) => f.family.startsWith('KaTeX')).length;
    });
    expect(fontsReady).toBeGreaterThan(0);
    expect(external).toEqual([]);
  });
});

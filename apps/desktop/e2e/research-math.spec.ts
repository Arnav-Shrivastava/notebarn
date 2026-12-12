// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openEditor, warmKatex } from './helpers/editor';

test.describe('Math, equations and theorem blocks', () => {
  test('$...$ becomes inline math rendered by KaTeX', async ({ page }) => {
    const editor = await openEditor(page);
    await warmKatex(page);
    await page.keyboard.type('Energy is $E=mc^2$');
    const inline = page.locator('[data-testid="math-inline"]');
    await expect(inline).toHaveCount(1);
    await expect(inline.locator('.katex')).toHaveCount(1);
    await expect(editor).toContainText('Energy is');
  });

  test('$$ opens an equation editor with live preview, copy and numbering', async ({
    page,
    context,
  }) => {
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {
      // clipboard permissions are best-effort in this browser
    }
    await openEditor(page);
    await warmKatex(page);
    await page.keyboard.type('$$ ');
    const popover = page.locator('[data-testid="math-editor"]');
    await expect(popover).toBeVisible();

    const source = '\\int_0^1 x^2 \\, dx \\label{eq:integral}';
    await page.locator('[data-testid="math-source"]').fill(source);
    await expect(popover.locator('[data-testid="math-preview"] .katex')).toHaveCount(1);
    await popover.getByRole('button', { name: 'Copy LaTeX' }).click();
    await expect(popover.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(source);

    await popover.getByRole('button', { name: 'Done' }).click();
    const block = page.locator('[data-testid="math-block"]');
    await expect(block.locator('.katex-display')).toHaveCount(1);
    await expect(block.locator('[data-testid="equation-number"]')).toHaveText('(1)');
  });

  test('invalid LaTeX shows an error instead of breaking the page', async ({ page }) => {
    const editor = await openEditor(page);
    await warmKatex(page);
    await page.keyboard.type('$$ ');
    await page.locator('[data-testid="math-source"]').fill('\\frac{1}{');
    await expect(page.locator('[data-testid="math-error"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="math-render-error"]')).toBeVisible();
    await expect(editor).toBeVisible();
  });

  test('equations and theorem blocks number automatically and cross-references resolve', async ({
    page,
  }) => {
    await openEditor(page);
    await warmKatex(page);
    const addEquation = async (latex: string) => {
      await page.keyboard.type('$$ ');
      await page.locator('[data-testid="math-source"]').fill(latex);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Enter');
    };
    await addEquation('a^2 + b^2 = c^2 \\label{eq:pythagoras}');
    await addEquation('e^{i\\pi} + 1 = 0 \\label{eq:euler}');
    await expect(page.locator('[data-testid="equation-number"]')).toHaveText(['(1)', '(2)']);

    for (const kind of ['theorem', 'lemma', 'definition', 'proof']) {
      await page.keyboard.type(`/${kind}`);
      await page.keyboard.press('Enter');
      await page.keyboard.type(`${kind} body`);
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('[data-testid="theorem-heading"]')).toHaveText([
      'Theorem 1',
      'Lemma 2',
      'Definition 3',
      'Proof.',
    ]);

    await page.keyboard.type('See @eq:eul');
    await page.locator('[data-testid="mention-item"]', { hasText: 'eq:euler' }).click();
    const ref = page.locator('[data-testid="cross-ref"][data-label="eq:euler"]');
    await expect(ref).toHaveText('Eq. (2)');
  });
});

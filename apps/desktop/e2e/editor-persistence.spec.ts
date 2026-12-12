// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { createPage, openEditor, openPageFromSidebar } from './helpers/editor';

test.describe('Page content survives switching pages', () => {
  test('text, citations and equations are still there after leaving and returning', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('Persistent notes ');
    await page.keyboard.type('@fowler');
    await expect(page.locator('[data-testid="mention-item"]').first()).toContainText(
      'Fault-Tolerant',
    );
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(1);
    await page.keyboard.type(' and $x^2$ stay put');
    await expect(page.locator('[data-testid="math-inline"]')).toHaveCount(1);
    await expect(editor).toContainText('stay put');

    await createPage(page, 'Somewhere else');
    await openPageFromSidebar(page, 'Welcome to Notebarn');

    const restored = page.locator('.notebarn-editor .ProseMirror');
    await expect(restored).toContainText('Persistent notes');
    await expect(restored).toContainText('stay put');
    await expect(page.locator('[data-testid="citation-chip"]')).toContainText('Fowler, 2012');
    await expect(page.locator('[data-testid="math-inline"]')).toHaveCount(1);
  });
});

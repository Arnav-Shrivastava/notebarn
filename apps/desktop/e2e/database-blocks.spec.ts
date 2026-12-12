// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { seedDatabase } from './helpers/database';
import { openEditor } from './helpers/editor';

test.describe('Databases inside pages', () => {
  test('/database adds a new database that works inside the page', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('Notes on funding');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/database');
    await page.keyboard.press('Enter');

    const block = page.locator('[data-testid="database-block"]');
    await expect(block.locator('[data-testid="database-table"]')).toBeVisible();
    // The new database is listed in the sidebar like any other.
    await expect(
      page.locator('[data-testid="sidebar-databases"]').getByText('Untitled database'),
    ).toBeVisible();

    // It is a working database: add a row and edit its title without leaving the page.
    await block.getByRole('button', { name: 'New', exact: true }).click();
    await expect(block.locator('[data-testid="row-count"]')).toHaveText('1 row');
    const title = block.locator('[data-row-index="0"] [role="gridcell"]').nth(1);
    await title.click();
    await page.keyboard.type('First grant');
    await page.keyboard.press('Enter');
    await expect(block.locator('[data-row-index="0"]')).toContainText('First grant');

    // Typing in the database does not leak into the document.
    await expect(
      page.locator('.notebarn-editor .ProseMirror > p', { hasText: 'First grant' }),
    ).toHaveCount(0);

    // Switching its layout works inside the page too.
    await block.getByRole('button', { name: 'View actions' }).click();
    await page.getByRole('menuitem', { name: /^Board/ }).click();
    await expect(block).toHaveAttribute('data-testid', 'database-block');
    await expect(page.locator('[data-testid="database-view"]').first()).toHaveAttribute(
      'data-view-type',
      'board',
    );
  });

  test('a linked view shows part of an existing database', async ({ page }) => {
    await openEditor(page);
    await seedDatabase(page, { count: 6 });
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('/linked');
    await page.keyboard.press('Enter');

    const chooser = page.locator('[data-testid="database-linked-chooser"]');
    await expect(chooser).toBeVisible();
    await chooser.getByLabel('Database to link').selectOption({ label: 'Grant Applications' });
    await chooser.getByRole('button', { name: 'Link database' }).click();

    const block = page.locator('[data-testid="database-block"]');
    await expect(block.locator('[data-testid="row-count"]')).toHaveText('6 rows');
    // A linked view has no view tabs, but its own filter and layout.
    await expect(block.getByRole('tablist')).toHaveCount(0);
    await block.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter' }).click();
    const cond = page.locator('[data-testid="filter-condition"]').first();
    await cond.locator('select[aria-label="Filter property"]').selectOption({ label: 'Amount' });
    await cond
      .locator('select[aria-label="Filter operator"]')
      .selectOption({ label: 'is greater than' });
    await cond.locator('input[aria-label="Filter value"]').fill('40000');
    await expect(block.locator('[data-testid="row-count"]')).toHaveText('2 rows');
    await page.keyboard.press('Escape');
    await block.getByLabel('Layout').selectOption({ label: 'Gallery' });
    await expect(block.locator('[data-testid="gallery-card"]')).toHaveCount(2);

    // The database itself still has every row.
    await page
      .locator('[data-testid="sidebar-databases"]')
      .getByText('Grant Applications', { exact: true })
      .click();
    await expect(page.locator('[data-testid="row-count"]').first()).toHaveText('6 rows');
  });

  test('removing the block leaves the database alone', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('/database');
    await page.keyboard.press('Enter');
    const block = page.locator('[data-testid="database-block"]');
    await expect(block.locator('[data-testid="database-table"]')).toBeVisible();

    // Backspace from the paragraph after the block selects it, and the next one removes it.
    await page.locator('.notebarn-editor .ProseMirror').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+End');
    await expect(async () => {
      await page.keyboard.press('Backspace');
      await expect(page.locator('[data-testid="database-block"]')).toHaveCount(0, { timeout: 800 });
    }).toPass({ timeout: 8000 });
    await expect(
      page.locator('[data-testid="sidebar-databases"]').getByText('Untitled database'),
    ).toBeVisible();
  });
});

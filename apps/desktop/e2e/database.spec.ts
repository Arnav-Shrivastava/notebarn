// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import {
  addProperty,
  createDatabaseFromSidebar,
  openApp,
  openDatabaseFromSidebar,
  seedDatabase,
} from './helpers/database';

test.describe('Database table', () => {
  test('creates a database, adds properties and rows, and edits cells inline', async ({ page }) => {
    await openApp(page);
    await createDatabaseFromSidebar(page);

    // Name it, then add a number and a status property.
    const name = page.locator('input[aria-label="Database name"]');
    await name.fill('Grant Applications');
    await name.press('Enter');
    await expect(
      page.locator('[data-testid="sidebar-databases"]').getByText('Grant Applications'),
    ).toBeVisible();
    await addProperty(page, 'Amount', 'number');
    await addProperty(page, 'Stage', 'status');

    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('2 rows');

    // Type into the title cell of the first row: clicking it and typing replaces its content.
    const table = page.locator('[data-testid="database-table"]');
    const firstTitle = table.locator('[data-row-index="0"] [role="gridcell"]').nth(1);
    await firstTitle.click();
    await page.keyboard.type('Wellcome Trust');
    await page.keyboard.press('Enter');
    await expect(table.locator('[data-row-index="0"]')).toContainText('Wellcome Trust');

    // A number column accepts digits and rejects text with a clear message.
    const amount = table.locator('[data-row-index="0"] [data-column]').nth(1);
    await amount.dblclick();
    await page.keyboard.type('250000');
    await page.keyboard.press('Enter');
    await expect(amount).toContainText('250000');
    await amount.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('lots');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText("'lots' is not a number");
    await page.keyboard.press('Escape');

    // A status cell opens its options and saves the choice.
    const status = table.locator('[data-row-index="0"] [data-column]').nth(2);
    await status.dblclick();
    await page.getByRole('option', { name: 'In progress' }).click();
    await expect(status).toContainText('In progress');
  });

  test('keeps rows after a reload of the data', async ({ page }) => {
    await openApp(page);
    const seeded = await seedDatabase(page, { count: 4 });
    expect(seeded.databaseId).toBeTruthy();
    await openDatabaseFromSidebar(page, 'Grant Applications');
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('4 rows');
    await expect(page.locator('[data-testid="database-table"]')).toContainText('Grant 01');
    await expect(page.locator('[data-testid="database-table"]')).toContainText('Grant 04');
  });
});

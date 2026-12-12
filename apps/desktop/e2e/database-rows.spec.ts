// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar, seedDatabase } from './helpers/database';

async function setup(page: Page) {
  await openApp(page);
  const seeded = await seedDatabase(page, { count: 4 });
  await openDatabaseFromSidebar(page, 'Grant Applications');
  await expect(page.locator('[data-testid="row-count"]')).toHaveText('4 rows');
  return seeded;
}

const firstRowOpen = (page: Page) =>
  page
    .locator('[data-testid="database-table"] [data-row-index="0"]')
    .getByRole('button', { name: 'Open Grant 01' });

test.describe('Rows as pages', () => {
  test('opens a row in a side peek with its properties and a block editor', async ({ page }) => {
    const s = await setup(page);
    const row = page.locator('[data-testid="database-table"] [data-row-index="0"]');
    await row.hover();
    await firstRowOpen(page).click();

    const peek = page.locator('aside[aria-label="Row peek"]');
    await expect(peek).toBeVisible();
    await expect(peek.getByLabel('Row title')).toHaveValue('Grant 01');
    await expect(peek.locator('[data-testid="row-property"]')).toHaveCount(4);
    await expect(peek.locator('.notebarn-editor .ProseMirror')).toBeVisible();

    // The page has a body of its own.
    await peek.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Reviewer comments go here');
    await expect(peek.locator('.ProseMirror')).toContainText('Reviewer comments go here');

    // Editing a property in the peek updates the table behind it.
    await peek.getByRole('button', { name: 'Status: edit' }).click();
    await page.getByRole('option', { name: 'Awarded' }).click();
    await expect(
      page.locator(
        `[data-testid="database-table"] [data-row-index="0"] [data-column="${s.properties.status}"]`,
      ),
    ).toContainText('Awarded');

    // Renaming the row in the peek renames it in the table.
    const title = peek.getByLabel('Row title');
    await title.fill('Wellcome Trust');
    await title.press('Enter');
    await expect(page.locator('[data-testid="database-table"] [data-row-index="0"]')).toContainText(
      'Wellcome Trust',
    );

    await peek.getByRole('button', { name: 'Close row' }).click();
    await expect(peek).toHaveCount(0);

    // Opening it again shows the body that was typed.
    await row.hover();
    await page
      .locator('[data-testid="database-table"] [data-row-index="0"]')
      .getByRole('button', { name: 'Open Wellcome Trust' })
      .click();
    await expect(page.locator('aside[aria-label="Row peek"] .ProseMirror')).toContainText(
      'Reviewer comments go here',
    );
  });

  test('opens a row in a centred modal when the view says so', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Options' }).click();
    await page.getByLabel('Open rows in').selectOption({ label: 'Centre modal' });
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="database-table"] [data-row-index="1"]').hover();
    await page
      .locator('[data-testid="database-table"] [data-row-index="1"]')
      .getByRole('button', { name: 'Open Grant 02' })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Row title')).toHaveValue('Grant 02');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('opens a row as a full page in its own tab without adding it to the sidebar', async ({
    page,
  }) => {
    const s = await setup(page);
    await page.getByRole('button', { name: 'Options' }).click();
    await page.getByLabel('Open rows in').selectOption({ label: 'Full page' });
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="database-table"] [data-row-index="0"]').hover();
    await firstRowOpen(page).click();

    await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('Grant 01');
    await expect(page.locator('.notebarn-editor .ProseMirror')).toBeVisible();
    // Row pages never appear in the page tree.
    await expect(
      page.locator('aside[aria-label="Sidebar navigation"]').getByText('Grant 01', { exact: true }),
    ).toHaveCount(0);

    // Renaming the page renames the row.
    const title = page.locator('textarea[placeholder="Untitled"]');
    await title.fill('Renamed on the page');
    await title.blur();
    await page
      .locator('[data-testid="sidebar-databases"]')
      .getByText('Grant Applications', { exact: true })
      .click();
    await expect(
      page.locator(
        `[data-testid="database-table"] [data-row-index="0"] [data-column="${s.properties.title}"]`,
      ),
    ).toContainText('Renamed on the page');
  });
});

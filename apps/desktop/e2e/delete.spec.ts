// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

const sidebar = (page: Page) => page.getByTestId('sidebar-databases');

async function newDatabase(page: Page) {
  await sidebar(page).getByRole('button', { name: 'New database' }).click();
  await expect(sidebar(page).getByText('Untitled database')).toBeVisible();
}

const databaseMenu = (page: Page) =>
  sidebar(page).getByRole('button', { name: 'Database actions: Untitled database' });

async function openTrash(page: Page) {
  await page.getByRole('tree', { name: 'Trash and settings' }).getByText('Trash').click();
  await expect(page.getByTestId('trash-modal')).toBeVisible();
}

test.describe('Deleting pages and databases', () => {
  test('the more actions button of a page opens the menu, and the page goes to the Trash', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Add a page' }).click();
    const row = page.getByRole('treeitem', { name: /Untitled/ }).first();
    await row.hover();
    await row.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(page.getByText('Page moved to Trash').first()).toBeVisible();
  });

  test('a database goes to the Trash, comes back, and can be deleted for good', async ({
    page,
  }) => {
    await openApp(page);
    await newDatabase(page);

    await databaseMenu(page).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(sidebar(page).getByText('Untitled database')).toHaveCount(0);

    await openTrash(page);
    await page.getByRole('tab', { name: 'Databases (1)' }).click();
    await page.getByTestId('trash-item').getByRole('button', { name: 'Restore' }).click();
    await expect(sidebar(page).getByText('Untitled database')).toBeVisible();
    await page.keyboard.press('Escape');

    // By right-click this time.
    await sidebar(page).getByText('Untitled database').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await openTrash(page);
    await page.getByRole('tab', { name: 'Databases (1)' }).click();
    await page.getByTestId('trash-item').getByRole('button', { name: 'Delete forever' }).click();
    await expect(page.getByTestId('trash-confirm')).toContainText('column in another database');
    await page.getByTestId('trash-confirm').getByRole('button', { name: 'Delete forever' }).click();
    await expect(page.getByRole('tab', { name: 'Databases (0)' })).toBeVisible();
  });

  test('undo brings a database back, by keyboard', async ({ page }) => {
    await openApp(page);
    await newDatabase(page);

    await databaseMenu(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(sidebar(page).getByText('Untitled database')).toHaveCount(0);

    // The toast's button has the word; the toolbar buttons of a table have only an icon.
    await page.getByText('Undo', { exact: true }).click();
    await expect(sidebar(page).getByText('Untitled database')).toBeVisible();
  });

  test('a built-in database has no menu', async ({ page }) => {
    await openApp(page);
    await expect(sidebar(page).getByText('Tasks', { exact: true })).toBeVisible();
    await expect(
      sidebar(page).getByRole('button', { name: 'Database actions: Tasks' }),
    ).toHaveCount(0);
  });
});

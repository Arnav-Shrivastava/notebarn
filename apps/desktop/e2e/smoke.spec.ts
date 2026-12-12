// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/phase-1');

test.describe('Notebarn Desktop App Shell Smoke Tests', () => {
  test('1. App opens and renders calm Notion-style shell in light theme', async ({ page }) => {
    await page.goto('/');

    // Wait for shell elements to be visible
    await expect(page.locator('header[data-tauri-drag-region]')).toBeVisible();
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
    await expect(page.locator('div[role="tab"]')).toBeVisible();

    // Verify initial welcome page title
    const titleArea = page.locator('textarea[placeholder="Untitled"]');
    await expect(titleArea).toHaveValue('Welcome to Notebarn');

    // Capture light mode screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-app-shell-light.png'),
      fullPage: true,
    });
  });

  test('2. Toggle theme between light and dark', async ({ page }) => {
    await page.goto('/');

    // Click theme toggle
    const themeBtn = page.locator('button[aria-label="Toggle theme"]');
    await expect(themeBtn).toBeVisible();
    await themeBtn.click();

    // Verify dark mode applied to root
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    // Capture dark mode screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-app-shell-dark.png'),
      fullPage: true,
    });

    // Toggle back to light
    await themeBtn.click();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('3. Create and rename a page', async ({ page }) => {
    await page.goto('/');

    // Click add a page button
    const addPageBtn = page.locator('button[aria-label="Add a page"]');
    await expect(addPageBtn).toBeVisible();
    await addPageBtn.click();

    // Verify toast appears
    await expect(page.getByText('Page created', { exact: true })).toBeVisible();

    // Fill page title
    const titleArea = page.locator('textarea[placeholder="Untitled"]');
    await titleArea.fill('Quantum Electrodynamics Notes');
    await titleArea.blur();

    // Verify toast for rename
    await expect(page.getByText('Page renamed', { exact: true })).toBeVisible();

    // Verify sidebar item has updated title
    await expect(page.locator('aside').getByText('Quantum Electrodynamics Notes')).toBeVisible();
  });

  test('4. Nest page as sub-page', async ({ page }) => {
    await page.goto('/');

    // Target the Add sub-page button on the page item
    const addSubpageBtn = page.getByRole('button', { name: 'Add sub-page' }).first();
    await addSubpageBtn.click({ force: true });

    // Verify new sub-page created and toast appears
    await expect(page.getByText('Page created', { exact: true })).toBeVisible();
  });

  test('5. Delete page and restore via Undo toast', async ({ page }) => {
    await page.goto('/');

    // Create a temporary page to delete
    const addPageBtn = page.locator('button[aria-label="Add a page"]');
    await addPageBtn.click();
    await expect(page.getByText('Page created', { exact: true })).toBeVisible();

    const titleArea = page.locator('textarea[placeholder="Untitled"]');
    await titleArea.fill('Draft to Delete');
    await titleArea.blur();

    // Find the item in sidebar and right click for context menu
    const draftItem = page.locator('aside').getByText('Draft to Delete');
    await expect(draftItem).toBeVisible();
    await draftItem.click({ button: 'right' });

    // Click Move to Trash in context menu
    const moveToTrashMenuItem = page.getByRole('menuitem', { name: 'Move to Trash' });
    await expect(moveToTrashMenuItem).toBeVisible();
    await moveToTrashMenuItem.click();

    // Verify toast "Page moved to Trash" and click Undo
    await expect(page.getByText('Page moved to Trash', { exact: true })).toBeVisible();

    const undoBtn = page.getByRole('button', { name: 'Undo' });
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();

    // Verify page is restored
    await expect(page.getByText('Page restored', { exact: true })).toBeVisible();
    await expect(page.locator('aside').getByText('Draft to Delete')).toBeVisible();
  });

  test('6. Open Trash modal and view deleted items', async ({ page }) => {
    await page.goto('/');

    // Open trash via sidebar footer
    const trashBtn = page.locator('aside').getByText('Trash');
    await expect(trashBtn).toBeVisible();
    await trashBtn.click();

    // Verify trash modal dialog opens
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trash', exact: true })).toBeVisible();

    // Close trash modal by pressing Escape
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('7. Settings modal and keyboard shortcuts list', async ({ page }) => {
    await page.goto('/');

    // Open settings via topbar button
    const settingsBtn = page.locator('button[aria-label="Settings"]');
    await expect(settingsBtn).toBeVisible();
    await settingsBtn.click();

    // Verify settings dialog opens
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();

    // Check Appearance tab is active
    await expect(page.getByRole('tab', { name: 'Appearance' })).toBeVisible();

    // Capture settings screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-settings-modal.png'),
    });

    // Switch to Shortcuts tab
    const shortcutsTab = page.getByRole('tab', { name: 'Shortcuts' });
    await shortcutsTab.click();
    await expect(dialog.getByText('Search pages and commands')).toBeVisible();
    await expect(dialog.getByText('Toggle sidebar')).toBeVisible();

    // Switch to About tab
    const aboutTab = page.getByRole('tab', { name: 'About' });
    await aboutTab.click();
    await expect(dialog.getByText('App version')).toBeVisible();
    await expect(dialog.getByText(/GNU General Public License, version 3 or later/)).toBeVisible();

    // Close settings modal
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });
});

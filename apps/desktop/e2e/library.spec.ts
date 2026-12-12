// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/phase-2');

async function goToLibrary(page: Page) {
  await page.goto('/');
  await expect(page.locator('header[data-tauri-drag-region]')).toBeVisible();
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  // Wait for initial workspace & page loading to settle
  await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('Welcome to Notebarn');

  const libraryNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' });
  await expect(libraryNav).toBeVisible();
  await libraryNav.click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
}

test.describe('Notebarn Library UI E2E Tests', () => {
  test('1. Navigate to Library view and verify Notion-style layout in light theme', async ({
    page,
  }) => {
    page.on('console', (msg) => console.log('BROWSER LOG:', msg.text()));
    page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));

    await goToLibrary(page);

    // Verify Library components are visible
    // 1. Collections Tree
    const colTree = page.locator('aside[aria-label="Library collections and tags navigation"]');
    await expect(colTree).toBeVisible();
    await expect(colTree.getByText('All Items')).toBeVisible();
    await expect(colTree.getByText('Reading Queue')).toBeVisible();

    // 2. View Bar
    await expect(page.locator('button:has-text("Filter")')).toBeVisible();
    await expect(page.locator('button:has-text("Sort")')).toBeVisible();
    await expect(page.locator('button:has-text("Add item")')).toBeVisible();

    // 3. Library Table (Virtual Grid)
    await expect(
      page.locator('[role="grid"][aria-label="Library references database"]'),
    ).toBeVisible();

    // Capture light theme screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-library-screen-light.png'),
      fullPage: true,
    });
  });

  test('2. Light/Dark theme parity in Library view', async ({ page }) => {
    await goToLibrary(page);

    // Toggle theme to dark
    const themeBtn = page.locator('button[aria-label="Toggle theme"]');
    await themeBtn.click();

    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    // Capture dark theme screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-library-screen-dark.png'),
      fullPage: true,
    });

    // Toggle back to light
    await themeBtn.click();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('3. Add Item Dialog with tabs (Identifier, PDF File, Manual)', async ({ page }) => {
    await goToLibrary(page);

    // Click "Add item" button in ViewBar
    const addItemBtn = page.locator('button:has-text("Add item")');
    await addItemBtn.click();

    // Verify Dialog opened (match title specifically)
    await expect(page.getByRole('heading', { name: 'Add to library' })).toBeVisible();

    // Verify tabs
    const idTab = page.locator('button[role="tab"]:has-text("Identifier")');
    const pdfTab = page.locator('button[role="tab"]:has-text("PDF File")');
    const manualTab = page.locator('button[role="tab"]:has-text("Manual")');

    await expect(idTab).toBeVisible();
    await expect(pdfTab).toBeVisible();
    await expect(manualTab).toBeVisible();

    // Test Manual tab creation
    await manualTab.click();
    const titleInput = page.locator('input[placeholder="Item title"]');
    await expect(titleInput).toBeVisible();
    await titleInput.fill('Attention Is All You Need (E2E Test Paper)');

    const submitBtn = page.locator('button[type="submit"]:has-text("Add item")');
    await submitBtn.click();

    // Verify item appears in table
    await expect(
      page.locator('[role="grid"]').getByText('Attention Is All You Need (E2E Test Paper)'),
    ).toBeVisible();
  });

  test('4. Item detail peek panel and full-page overlay', async ({ page }) => {
    await goToLibrary(page);

    // Open the first row. The library is a database, so a row opens through its Open button.
    const firstRow = page.locator('[role="row"]').nth(1);
    await firstRow.hover();
    const openButton = firstRow.getByRole('button', { name: /^Open / });
    await expect(openButton).toBeVisible();
    await openButton.click();

    // Verify detail panel opens
    const detailPanel = page.locator('[aria-label="Item detail"]');
    await expect(detailPanel).toBeVisible();
    await expect(detailPanel.getByText('Abstract')).toBeVisible();
    await expect(detailPanel.getByText('Collections')).toBeVisible();

    // Capture detail panel screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-library-detail-panel.png'),
    });
  });

  test('5. Multi-select and Bulk Action Bar', async ({ page }) => {
    await goToLibrary(page);

    // Click first item's checkbox (nth(1) after the select-all checkbox in the header)
    const firstCheckbox = page.locator('[role="row"] input[type="checkbox"]').nth(1);
    await expect(firstCheckbox).toBeVisible();
    await firstCheckbox.click();

    // Bulk bar appears
    const bulkBar = page.locator('[aria-label="Bulk actions toolbar"]');
    await expect(bulkBar).toBeVisible();
    await expect(bulkBar.getByText('1 item selected')).toBeVisible();
    await expect(bulkBar.getByRole('button', { name: 'Status' })).toBeVisible();
    await expect(bulkBar.getByRole('button', { name: 'Add to collection' })).toBeVisible();
    await expect(bulkBar.getByRole('button', { name: 'Delete' })).toBeVisible();
  });

  test('6. Filter Builder popover', async ({ page }) => {
    await goToLibrary(page);

    // Click Filter button
    const filterBtn = page.locator('button:has-text("Filter")');
    await filterBtn.click();

    // Verify the filter builder popover opens
    await expect(page.getByRole('button', { name: 'Add filter', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add group', exact: true })).toBeVisible();
  });
});

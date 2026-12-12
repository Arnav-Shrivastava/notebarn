// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// The screens only. That a restore brings a damaged library back is proven in
// `tests/backup_restore_tests.rs`, and that an export loses nothing in
// `tests/library_export_tests.rs`.

const restored = (page: Page) => page.evaluate(() => window.__notebarnRestored);

test.describe('Settings, Backups', () => {
  test('restoring takes one click and one confirmation, by keyboard too', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Backups' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('backup-row')).toContainText('Daily backup');
    await expect(dialog.getByTestId('backup-space')).toContainText('Backups take 1.1 MB');
    await expect(dialog.getByRole('button', { name: 'Back up now' })).toBeEnabled();

    const restore = dialog.getByRole('button', { name: /^Restore the backup from/ });
    await restore.press('Enter');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await restored(page)).toBeUndefined();

    await restore.click();
    await expect(dialog).toContainText('What is there now is saved as a backup first');
    await dialog.getByRole('button', { name: 'Restore and restart' }).click();
    expect(await restored(page)).toBe('notebarn_auto_20261112_010000_000.db');
  });
});

test.describe('Whole library', () => {
  test('exports in one step and imports only after a confirmation', async ({ page }) => {
    await page.addInitScript(() => {
      // The file dialog belongs to the system, so the test says what the person chose in it.
      Object.assign(window, { __notebarnPick: () => 'C:/Exports/notebarn.zip' });
    });
    await page.goto('/');
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Whole library' }).click();

    await dialog.getByRole('button', { name: 'Export library…' }).click();
    await expect(dialog.getByRole('status')).toContainText(
      'Export saved. References: 3. Files: 1.',
    );

    const imported = () => page.evaluate(() => window.__notebarnImported);
    await dialog.getByRole('button', { name: 'Choose file…' }).click();
    await dialog.getByRole('button', { name: 'Import…' }).click();
    await expect(dialog).toContainText('Replace your library with the one in this file?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await imported()).toBeUndefined();

    await dialog.getByRole('button', { name: 'Import…' }).click();
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(results.violations).toEqual([]);
    await dialog.getByRole('button', { name: 'Replace library and restart' }).click();
    expect(await imported()).toBe('C:/Exports/notebarn.zip');
  });
});

test.describe('Recovery screen', () => {
  test('says plainly that the library is from a newer version', async ({ page }) => {
    await page.addInitScript(() => {
      window.__notebarnRecovery = 'newerVersion';
    });
    await page.goto('/');
    await expect(
      page.getByText(
        'This library was opened with a newer version of Notebarn. Install the newest version to open it as it is, or restore an older backup.',
      ),
    ).toBeVisible();
    await expect(page.getByText('Nothing is deleted.', { exact: false })).toBeVisible();
  });

  test('replaces the app when the library cannot be opened', async ({ page }) => {
    await page.addInitScript(() => {
      window.__notebarnRecovery = 'cannotOpen';
    });
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Notebarn could not open your library' }),
    ).toBeVisible();
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toHaveCount(0);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    // Starting empty asks first.
    await page.getByRole('button', { name: 'Start a new library' }).click();
    await expect(page.getByText('This opens an empty library.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: /^Restore the backup from/ }).click();
    await page.getByRole('button', { name: 'Restore and restart' }).click();
    expect(await restored(page)).toBe('notebarn_auto_20261112_010000_000.db');
  });
});

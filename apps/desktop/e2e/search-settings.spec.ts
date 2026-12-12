// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.3: Settings, Search. The browser mock stands in for the Rust worker and index (the
// Rust tests prove those); this checks what a person sees and can do.

async function openSearchTab(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Search', exact: true }).click();
  await expect(dialog.getByTestId('search-settings')).toBeVisible();
  return dialog;
}

test.describe('Settings, Search', () => {
  test('shows that search by meaning is on and what the index holds', async ({ page }) => {
    await openApp(page);
    const dialog = await openSearchTab(page);
    await expect(dialog.getByTestId('search-meaning-state')).toHaveText('Search by meaning is on.');
    await expect(dialog.getByTestId('search-passages')).toHaveText('1,240');
    await expect(dialog.getByText('BAAI/bge-small-en-v1.5')).toBeVisible();
    await expect(dialog.getByText('works offline and needs no account')).toBeVisible();
  });

  test('says what to do when search by meaning is not available', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      (
        window as unknown as { __notebarn_mock_store__: { semanticAvailable: boolean } }
      ).__notebarn_mock_store__.semanticAvailable = false;
    });
    const dialog = await openSearchTab(page);
    await expect(dialog.getByTestId('search-meaning-state')).toHaveText(
      'Search by meaning is not available. Reinstall Notebarn to repair it.',
    );
  });

  test('shows how many scanned pages are waiting, being read and read', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      (
        window as unknown as {
          __notebarn_mock_store__: {
            ocrStatus: { waiting: number; running: number; done: number };
          };
        }
      ).__notebarn_mock_store__.ocrStatus = { waiting: 240, running: 12, done: 1300 };
    });
    const dialog = await openSearchTab(page);
    const scanned = dialog.getByTestId('search-scanned-pages');
    await expect(scanned).toContainText('240 waiting, 12 being read, 1,300 read');
    await expect(scanned).toContainText('may contain mistakes');
  });

  test('shows no scanned pages line when there are no scans', async ({ page }) => {
    await openApp(page);
    const dialog = await openSearchTab(page);
    await expect(dialog.getByTestId('search-scanned-pages')).toHaveCount(0);
  });

  test('pauses and resumes background work, by keyboard as well', async ({ page }) => {
    await openApp(page);
    const dialog = await openSearchTab(page);
    const pause = dialog.getByRole('switch', { name: 'Pause background work' });
    await expect(pause).not.toBeChecked();
    await expect(dialog.getByTestId('search-background-state')).toHaveText('Nothing is waiting.');

    await pause.focus();
    await page.keyboard.press('Space');
    await expect(pause).toBeChecked();
    await expect(dialog.getByTestId('search-background-state')).toContainText('Paused');

    await page.keyboard.press('Space');
    await expect(pause).not.toBeChecked();
  });

  test('rebuilds the index with progress and lets you cancel', async ({ page }) => {
    await openApp(page);
    const dialog = await openSearchTab(page);
    await dialog.getByRole('button', { name: 'Rebuild search index' }).click();
    await expect(dialog.getByTestId('search-rebuild-progress')).toBeVisible();
    await expect(dialog.getByRole('progressbar', { name: 'Rebuild progress' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel rebuild' }).click();
    await expect(dialog.getByRole('button', { name: 'Rebuild search index' })).toBeVisible();
    await expect(dialog.getByTestId('search-rebuild-progress')).toHaveCount(0);
  });

  test('passes an accessibility scan', async ({ page }) => {
    await openApp(page);
    await openSearchTab(page);
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
    expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
  });
});

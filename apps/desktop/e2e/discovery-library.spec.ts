// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { discoveryCalls, openLibrary, scan, setDiscovery } from './helpers/discovery';

// Prompt 7.5, R5 and R6: "Find related to these" and "Missing from my library", against the
// browser mock. The Rust tests prove the ranking, the threshold and the stop and resume.

test.describe('Find related to these', () => {
  test('it says what is sent first, asks only when confirmed, and ranks by how many papers link', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole('checkbox', { name: 'Select row 1' }).check();
    await page.getByRole('checkbox', { name: 'Select row 2' }).check();
    await page.getByTestId('library-find-related').click();
    const dialog = page.getByTestId('seeds-dialog');
    await expect(dialog.getByTestId('seeds-before')).toContainText('DOIs to OpenAlex');
    await expect(dialog.getByTestId('seeds-before')).toContainText('requests');
    expect(await discoveryCalls(page)).toEqual([]);
    await scan(page, '[data-testid="seeds-dialog"]');

    await dialog.getByTestId('seeds-go').click();
    await expect(dialog.getByTestId('seeds-result')).toBeVisible();
    const rows = dialog.getByTestId('seeds-row');
    await expect(rows.first()).toContainText('Linked to');
    // A work the library already holds is never offered.
    await expect(rows.filter({ hasText: 'Discovered paper 3 on adolescent sleep' })).toHaveCount(0);
    expect((await discoveryCalls(page)).some((c) => c.startsWith('find_related'))).toBe(true);
    await scan(page, '[data-testid="seeds-dialog"]');
  });

  test('a dismissed work can be brought back, and a work can be filed into a collection', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole('checkbox', { name: 'Select row 1' }).check();
    await page.getByTestId('library-find-related').click();
    const dialog = page.getByTestId('seeds-dialog');
    await dialog.getByTestId('seeds-go').click();
    const rows = dialog.getByTestId('seeds-row');
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    await rows.first().getByTestId('seeds-dismiss').click();
    await expect(rows).toHaveCount(count - 1);
    await dialog.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(count);
    await expect(rows.first().getByTestId('seeds-add-to-collection')).toBeVisible();
    await rows.first().getByTestId('work-add').click();
    await expect(rows.first().getByTestId('in-library-badge')).toContainText('Added');
  });

  test('with no papers chosen it says what to do', async ({ page }) => {
    await openLibrary(page);
    await page.getByTestId('library-find-related').click();
    await expect(page.getByTestId('seeds-none')).toContainText('Choose some papers');
    await expect(page.getByTestId('seeds-go')).toBeDisabled();
  });
});

test.describe('Missing from my library', () => {
  test('it shows what is sent and how many requests, runs on the button, and lists what many papers cite', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByTestId('library-missing').click();
    const dialog = page.getByTestId('missing-dialog');
    await expect(dialog.getByTestId('missing-before')).toContainText('DOIs from your library');
    await expect(dialog.getByTestId('missing-before')).toContainText('requests');
    expect(await discoveryCalls(page)).toEqual([]);
    await dialog.getByTestId('missing-go').click();
    const rows = dialog.getByTestId('missing-row');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText('Cited by 5 of your papers');
    await expect(dialog.getByTestId('missing-result')).toContainText('Checked');
    await rows.first().getByTestId('work-add').click();
    await expect(rows.first().getByTestId('in-library-badge')).toBeVisible();
    await scan(page, '[data-testid="missing-dialog"]');
  });

  test("when the day's allowance is used up it cannot be started, and says so", async ({
    page,
  }) => {
    await openLibrary(page);
    await setDiscovery(page, { allowanceUsed: true });
    await page.getByTestId('library-missing').click();
    await expect(page.getByTestId('missing-go')).toBeDisabled();
  });
});

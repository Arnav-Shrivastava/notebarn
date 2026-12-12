// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

const PROGRESS_KEY = 'notebarn_tour';

/** Opens the app as on a brand-new computer and answers the welcome with an empty library. */
async function firstLaunch(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  const welcome = page.getByTestId('welcome-dialog');
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Start empty' }).click();
  await expect(welcome).toHaveCount(0);
}

const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), PROGRESS_KEY);

test.describe('The tour offer on a first launch', () => {
  // A brand-new computer: nothing has been answered yet.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('is shown after the welcome, with the three choices', async ({ page }) => {
    await firstLaunch(page);
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible();
    await expect(offer.getByRole('heading', { name: 'Take a 3 minute tour?' })).toBeVisible();
    for (const name of ['Start the tour', 'Skip', 'Remind me later']) {
      await expect(offer.getByRole('button', { name })).toBeVisible();
    }
    await page.screenshot({ path: 'test-results/tour-offer.png' });
  });

  test('Skip is one click, takes effect at once and locks nothing', async ({ page }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    expect((await stored(page)).offer).toBe('declined');
    // The app works as before: a page can be made and written in.
    await page.getByRole('button', { name: 'Add a page' }).first().click({ force: true });
    await expect(page.locator('.ProseMirror').first()).toBeVisible();
  });

  test('Esc skips it', async ({ page }) => {
    await firstLaunch(page);
    await expect(page.getByTestId('tour-offer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    expect((await stored(page)).offer).toBe('declined');
  });

  test('"Remind me later" asks once more on the next launch, and then never again', async ({
    page,
  }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Remind me later' }).click();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);

    // The next launch asks again, says it is the last time, and has no "later".
    await page.reload();
    const again = page.getByTestId('tour-offer');
    await expect(again).toBeVisible();
    await expect(again).toContainText('This is the last time we ask');
    await expect(again.getByRole('button', { name: 'Remind me later' })).toHaveCount(0);
    await again.getByRole('button', { name: 'Skip' }).click();

    // And after that, no more.
    await page.reload();
    await expect(page.getByRole('navigation').first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
  });

  test('closing the app without an answering counts as "later", once', async ({ page }) => {
    await firstLaunch(page);
    await expect(page.getByTestId('tour-offer')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('tour-offer')).toContainText('This is the last time we ask');
    await page.reload();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
  });
});

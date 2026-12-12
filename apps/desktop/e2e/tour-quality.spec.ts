// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { createAudit } from './helpers/a11y';

const APP_ORIGIN = 'http://127.0.0.1:1420';

async function firstLaunch(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  const welcome = page.getByTestId('welcome-dialog');
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Start empty' }).click();
  await expect(welcome).toHaveCount(0);
}

/** Presses Tab until the keyboard is on the control, never more than `limit` times. */
async function tabTo(page: Page, testId: string, limit = 25) {
  for (let i = 0; i < limit; i += 1) {
    const here = await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.getAttribute('data-testid'),
    );
    if (here === testId) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab did not reach ${testId} in ${limit} presses`);
}

/** Walks the whole tour with "Show me" and Next, the way a person would at their own pace. */
async function walkTheTour(page: Page, how: 'mouse' | 'keyboard') {
  const card = page.getByTestId('tour-card');
  const press = async (testId: string) => {
    if (how === 'mouse') {
      await page.getByTestId(testId).click();
    } else {
      await tabTo(page, testId);
      await page.keyboard.press('Enter');
    }
  };
  for (let step = 0; step < 8; step += 1) {
    const id = await card.getAttribute('data-step');
    await press('tour-show-me');
    if (id === 'check') {
      const dialog = page.getByTestId('check-references-dialog');
      await expect(dialog.getByTestId('verify-start')).toBeVisible();
      if (how === 'keyboard') {
        await tabTo(page, 'verify-start', 40);
        await page.keyboard.press('Enter');
      } else {
        await dialog.getByTestId('verify-start').click();
      }
      await expect(dialog.getByTestId('verify-finished')).toBeVisible();
      const no = page.getByTestId('offer-no');
      if (await no.isVisible().catch(() => false)) await no.click();
      // The dialog's own button opens the results, so the keyboard has a short way there.
      if (how === 'keyboard') {
        await tabTo(page, 'verify-view-results', 40);
        await page.keyboard.press('Enter');
      } else {
        await dialog.getByTestId('verify-view-results').click();
      }
      await expect(card.locator('[data-goal="result-read"]')).toHaveAttribute('data-done', 'true', {
        timeout: 20000,
      });
      await page.keyboard.press('Escape');
    }
    const goals = card.locator('[data-goal]');
    for (let i = 0; i < (await goals.count()); i += 1) {
      await expect(goals.nth(i)).toHaveAttribute('data-done', 'true', { timeout: 20000 });
    }
    // The keyboard goes back to the card with its own shortcut, from anywhere.
    if (how === 'keyboard') await page.keyboard.press('Control+Alt+t');
    await press('tour-next');
  }
  await expect(page.getByTestId('tour-finished')).toBeVisible();
}

test.describe('The tour works without a network', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a whole tour and the help panel make no request outside the app', async ({ page }) => {
    test.setTimeout(120000);
    const outside: string[] = [];
    page.on('request', (request) => {
      const { protocol, origin } = new URL(request.url());
      if (protocol === 'data:' || protocol === 'blob:') return;
      if (origin !== APP_ORIGIN) outside.push(`${request.method()} ${origin}`);
    });

    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Start the tour' }).click();
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
    await walkTheTour(page, 'mouse');

    // The help panel, its search and its articles are all bundled.
    await page
      .getByTestId('tour-finished')
      .getByRole('button', { name: 'Open the full guide' })
      .click();
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeVisible();
    await expect(page.getByTestId('guide-article')).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(outside, `Requests that left the app: ${outside.join(', ')}`).toEqual([]);
  });

  test('the online guide opens only when it is asked for, and only that address', async ({
    page,
  }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
    await page.evaluate(() => {
      const ipc = (
        window as unknown as { __notebarn_ipc: Record<string, (...args: unknown[]) => unknown> }
      ).__notebarn_ipc;
      const opened: unknown[] = [];
      (window as unknown as { __opened: unknown[] }).__opened = opened;
      ipc.openExternalLink = async (...args: unknown[]) => {
        opened.push(args[0]);
      };
    });
    await page.getByTestId('help-button').click();
    await expect(page.getByTestId('help-dialog')).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened),
    ).toEqual([]);
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Open the online version/ })
      .click();
    expect(
      await page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened),
    ).toEqual(['https://notebarn.in/guide/']);
  });
});

test.describe('The tour by keyboard alone', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the offer, every step and the end can all be done without a mouse', async ({ page }) => {
    test.setTimeout(150000);
    await page.goto('/?fresh=1');
    const welcome = page.getByTestId('welcome-dialog');
    await expect(welcome).toBeVisible();
    await welcome.getByRole('button', { name: 'Start empty' }).focus();
    await page.keyboard.press('Enter');
    await expect(welcome).toHaveCount(0);

    // The offer takes the keyboard to its first button.
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible();
    await expect(offer.getByRole('button', { name: 'Start the tour' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
    // A new step takes the keyboard to the step's title.
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeFocused();

    await walkTheTour(page, 'keyboard');
    await page.keyboard.press('Escape');
  });

  test('"Go to the highlighted control" puts the keyboard on the control', async ({ page }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Start the tour' }).click();
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Go to the highlighted control' }).click();
    await expect(page.getByRole('button', { name: 'Add item' })).toBeFocused();
  });
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`The tour is accessible (${theme})`, () => {
    test.use({ storageState: { cookies: [], origins: [] }, colorScheme: theme });

    test('the offer, each step, the end, the help panel and the shortcuts sheet', async ({
      page,
    }) => {
      test.setTimeout(150000);
      const audit = createAudit(page);
      await page.goto('/?fresh=1');
      await page.getByTestId('welcome-dialog').getByRole('button', { name: 'Start empty' }).click();
      await expect(page.getByTestId('tour-offer')).toBeVisible();
      await audit.check('tour offer');
      await page.getByTestId('tour-offer').getByRole('button', { name: 'Start the tour' }).click();
      const card = page.getByTestId('tour-card');
      await expect(card).toBeVisible({ timeout: 30000 });
      for (let step = 0; step < 8; step += 1) {
        const id = await card.getAttribute('data-step');
        await audit.check(`tour step ${id}`);
        if (step < 7) await page.getByTestId('tour-skip-step').click();
      }
      await page.getByTestId('tour-next').click();
      await expect(page.getByTestId('tour-finished')).toBeVisible();
      await audit.check('tour finished');
      await page.getByTestId('tour-finished').getByRole('button', { name: 'Done' }).click();

      await page.getByTestId('help-button').click();
      await expect(page.getByTestId('help-dialog')).toBeVisible();
      await audit.check('help');
      await page.getByTestId('help-search').fill('backup');
      await expect(page.getByTestId('help-results')).toBeVisible();
      await audit.check('help search results');
      await page.getByTestId('help-results').getByRole('button').first().click();
      await expect(page.getByTestId('guide-article')).toBeVisible();
      await audit.check('guide article');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+/');
      await expect(page.getByTestId('shortcuts-sheet')).toBeVisible();
      await audit.check('shortcuts sheet');
      audit.finish();
    });
  });
}

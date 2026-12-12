// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { WCAG_22_AA } from './helpers/a11y';
import { openApp } from './helpers/database';

// Stage O7: update checks are off until the person turns them on. The browser stand-in for the
// Rust side refuses a check while they are off, as the real one does (tests/update_tests.rs).

type MockUpdate = NonNullable<Window['__notebarnMockUpdate']>;

async function mockUpdate(page: Page, state: MockUpdate) {
  await page.addInitScript((initial) => {
    window.__notebarnMockUpdate = { ...initial };
  }, state);
}

const seen = (page: Page) => page.evaluate(() => window.__notebarnMockUpdate ?? {});

async function openAbout(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'About', exact: true }).click();
  return dialog.getByTestId('updates');
}

test.describe('Updates', () => {
  test('are off until turned on, and nothing is checked before that', async ({ page }) => {
    await mockUpdate(page, { offer: { version: '9.0.0', mode: 'notifyOnly' } });
    await openApp(page);
    const updates = await openAbout(page);

    const box = updates.getByRole('checkbox', { name: 'Check for new versions' });
    await expect(box).not.toBeChecked();
    await expect(updates.getByRole('button', { name: 'Check now' })).toBeDisabled();
    await expect(updates.getByText('Off unless you turn it on.')).toBeVisible();
    expect((await seen(page)).checks).toBeUndefined();

    await box.check();
    await updates.getByRole('button', { name: 'Check now' }).click();
    await expect(updates.getByText('Version 9.0.0 is available.')).toBeVisible();
    await expect(updates.getByText('This copy does not update itself.')).toBeVisible();
    await expect(updates.getByRole('button', { name: 'Install update' })).toHaveCount(0);

    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="updates"]')
      .withTags(WCAG_22_AA)
      .analyze();
    expect(violations).toEqual([]);
  });

  test('an installed copy asks before it installs, by keyboard', async ({ page }) => {
    await mockUpdate(page, { offer: { version: '9.0.0', mode: 'install' } });
    await openApp(page);
    const updates = await openAbout(page);
    await updates.getByRole('checkbox', { name: 'Check for new versions' }).check();
    await updates.getByRole('button', { name: 'Check now' }).press('Enter');
    await updates.getByRole('button', { name: 'Install update' }).press('Enter');
    await expect(updates.getByText('Notebarn backs up your library')).toBeVisible();
    expect((await seen(page)).installs).toBeUndefined();
    await updates.getByRole('button', { name: 'Back up and install' }).press('Enter');
    await expect.poll(async () => (await seen(page)).installs).toBe(1);
  });

  test('says when an update was undone', async ({ page }) => {
    await mockUpdate(page, { notice: { kind: 'rolledBack', from: '1.0.0', to: '1.1.0' } });
    await openApp(page);
    // The text is also announced to screen readers, so look in the notification list.
    const toasts = page.getByRole('region', { name: /Notifications/ });
    await expect(toasts.getByText('The update was undone')).toBeVisible();
    await expect(
      toasts.getByText('Version 1.1.0 did not start, so version 1.0.0 was put back.'),
    ).toBeVisible();
  });
});

test.describe('Updates on first run', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const ticked of [false, true]) {
    test(`checks are ${ticked ? 'on after ticking' : 'off without ticking'} the box`, async ({
      page,
    }) => {
      await page.goto('/?fresh=1');
      const welcome = page.getByTestId('welcome-dialog');
      const box = welcome.getByRole('checkbox', { name: /Check for new versions/ });
      await expect(box).not.toBeChecked();
      if (ticked) await box.check();
      await welcome.getByRole('button', { name: 'Start empty' }).click();
      await expect(welcome).toHaveCount(0);

      const updates = await openAbout(page);
      const setting = updates.getByRole('checkbox', { name: 'Check for new versions' });
      await expect(setting).toBeChecked({ checked: ticked });
    });
  }
});

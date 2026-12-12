// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { WCAG_22_AA } from './helpers/a11y';
import { openApp } from './helpers/database';

// Stage O6: the app shows its own licence and those of everything it includes.

test.describe('Settings, About', () => {
  test('shows the Notebarn license and the third-party licenses, by keyboard', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'About', exact: true }).click();
    await expect(dialog.getByText('GNU General Public License, version 3 or later')).toBeVisible();

    const own = dialog.getByRole('button', { name: 'Notebarn license' });
    await own.focus();
    await page.keyboard.press('Enter');
    const text = dialog.getByTestId('license-text');
    await expect(text).toContainText('GNU GENERAL PUBLIC LICENSE');
    await expect(own).toHaveAttribute('aria-pressed', 'true');

    await dialog.getByRole('button', { name: 'Third-party licenses' }).click();
    await expect(text).toContainText('THIRD-PARTY SOFTWARE AND DATA IN NOTEBARN');
    // One of each kind: a font, the model, a Rust crate, an npm package, a style set.
    for (const name of [
      'Source Serif 4',
      'BAAI bge-small-en-v1.5',
      'rusqlite ',
      'pdfjs-dist 6.5.438',
      'Citation Style Language styles and locales',
    ]) {
      await expect(text).toContainText(name);
    }

    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(WCAG_22_AA)
      .analyze();
    expect(violations).toEqual([]);

    await dialog.getByRole('button', { name: 'Third-party licenses' }).click();
    await expect(text).toBeHidden();
  });
});

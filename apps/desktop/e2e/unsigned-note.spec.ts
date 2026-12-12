// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Locator, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Stage O7: the app says that release builds are not code-signed, where a person first sees it and
// in Settings, About.

const NOTE =
  'Notebarn is free and open source. Release builds are not code-signed, so Windows and macOS will warn you the first time. Here is why and how to install it safely.';

async function expectNote(scope: Locator) {
  const note = scope.getByTestId('unsigned-build-note');
  await expect(note).toContainText(NOTE);
  await expect(note.getByRole('link', { name: 'Read the install page' })).toHaveAttribute(
    'href',
    'https://github.com/Arnav-Shrivastava/notebarn/blob/main/INSTALL.md',
  );
}

test('Settings, About says release builds are not code-signed', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'About', exact: true }).click();
  await expectNote(dialog);
});

test.describe('First run', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the first screen says release builds are not code-signed', async ({ page }) => {
    await page.goto('/?fresh=1');
    await expectNote(page.getByTestId('welcome-dialog'));
  });
});

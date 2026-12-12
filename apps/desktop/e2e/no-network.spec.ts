// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

// Notebarn works fully offline with no account (AGENTS non-negotiable 1 and 3). This test is the
// tripwire that keeps the app from making any request of its own.
//
// What it can see: every request the webview makes. What it cannot see: requests the Rust core
// makes (the webview's CSP already blocks the webview from reaching anywhere but IPC). The Rust
// side is covered by tests/network_capture_tests.rs.
const APP_ORIGIN = 'http://127.0.0.1:1420';

test('an account-less app makes no request outside its own origin', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    const { protocol, origin } = new URL(request.url());
    if (protocol === 'data:' || protocol === 'blob:') return;
    if (origin !== APP_ORIGIN) outside.push(`${request.method()} ${origin}`);
  });

  // Visit the main screens so lazy-loaded code and any start-up calls have a chance to run.
  await openEditor(page);
  await page.locator('button[aria-label="New database"]').click();
  await expect(page.locator('[data-testid="database-view"]')).toBeVisible();

  // Settings, AI is one page about the person's own key, with no account or plan to reach.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('tab', { name: 'Account' })).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'AI', exact: true }).click();
  await expect(dialog.getByTestId('ai-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForLoadState('networkidle');

  expect(outside, `Requests that left the app: ${outside.join(', ')}`).toEqual([]);
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar } from './helpers/database';
import { openEditor } from './helpers/editor';

/** WCAG 2.1 A and AA, which includes the 4.5:1 text contrast the design system promises. */
async function scan(page: Page, scope?: string) {
  let builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
  ]);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  const summary = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n${v.nodes
        .slice(0, 3)
        .map(
          (n) =>
            `    ${n.target.join(' ')}\n      ${n.html.slice(0, 200)}\n      ${n.failureSummary?.split('\n')[1] ?? ''}`,
        )
        .join('\n')}`,
  );
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Accessibility (${theme})`, () => {
    test.use({ colorScheme: theme });

    test('the editor page', async ({ page }) => {
      const editor = await openEditor(page);
      await page.keyboard.type('Heading text');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/heading');
      await page.keyboard.press('Enter');
      await page.keyboard.type('A section');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Body text with a citation ');
      await expect(editor).toContainText('Body text');
      await scan(page);
    });

    test('database views: table, board and timeline', async ({ page }) => {
      await openApp(page);
      await openDatabaseFromSidebar(page, 'Tasks');
      await page.getByRole('tab', { name: 'Today' }).click();
      await scan(page, '[data-testid="database-view"]');
      await page.getByRole('tab', { name: 'Kanban by status' }).click();
      await expect(page.locator('[data-testid="board-view"]')).toBeVisible();
      await scan(page, '[data-testid="database-view"]');
      await page.getByRole('tab', { name: 'Timeline' }).click();
      await scan(page, '[data-testid="database-view"]');
    });

    test('Quick Capture', async ({ page }) => {
      await page.goto('/?window=quick-capture');
      await expect(page.getByTestId('quick-capture')).toBeVisible();
      await scan(page);
      await page.getByLabel('What do you want to capture?').fill('https://example.org');
      await scan(page);
    });

    test('Inbox, templates, trash and import settings', async ({ page }) => {
      await openApp(page);
      await page.locator('aside').getByText('Inbox', { exact: true }).click();
      await expect(page.getByTestId('inbox-view')).toBeVisible();
      await scan(page, '[data-testid="inbox-view"]');

      await page.locator('aside').getByText('Templates', { exact: true }).click();
      await scan(page, '[data-testid="template-gallery"]');
      await page.keyboard.press('Escape');

      await page.locator('aside').getByText('Trash', { exact: true }).click();
      await expect(page.getByTestId('trash-modal')).toBeVisible();
      await scan(page, '[data-testid="trash-modal"]');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('tab', { name: /Import & export/ }).click();
      await scan(page, '[role="dialog"]');
      await dialog.getByRole('tab', { name: /Reminders & capture/ }).click();
      await scan(page, '[role="dialog"]');
    });

    test('the daily note calendar', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('daily-calendar-button').click();
      await expect(page.getByTestId('daily-calendar')).toBeVisible();
      await scan(page, '[data-testid="daily-calendar"]');
    });
  });
}

test.describe('Accessibility: first run', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('the welcome dialog', async ({ page }) => {
    await page.goto('/?fresh=1');
    await expect(page.getByTestId('welcome-dialog')).toBeVisible();
    await scan(page, '[data-testid="welcome-dialog"]');
  });
});

test.describe('Accessibility: reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('menus and dialogs open without movement', async ({ page }) => {
    await openApp(page);
    const longest = () =>
      page.evaluate(() =>
        Math.max(
          0,
          ...document.getAnimations().map((a) => Number(a.effect?.getTiming().duration) || 0),
        ),
      );
    for (const open of [
      () => page.keyboard.press('Control+k'),
      () => page.getByRole('button', { name: 'Settings', exact: true }).click(),
    ]) {
      await open();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await longest()).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });
});

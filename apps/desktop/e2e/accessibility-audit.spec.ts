// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { createAudit } from './helpers/a11y';
import { card, openCanvasWith, surface } from './helpers/canvas';
import { openApp, openDatabaseFromSidebar } from './helpers/database';
import { openEditor } from './helpers/editor';

/**
 * The whole app, surface by surface, against WCAG 2.2 AA. Feature specs also scan their own
 * panels; this one makes sure nothing a person can open is left unchecked.
 */

const nav = (page: Page, name: string) =>
  page.locator('aside [role="treeitem"]').filter({ hasText: name }).first();

const pressEscape = (page: Page) => page.keyboard.press('Escape');

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Accessibility audit (${theme})`, () => {
    test.use({ colorScheme: theme });

    test('editor, its menus and the page header', async ({ page }) => {
      const audit = createAudit(page);
      const editor = await openEditor(page);
      await audit.check('page');

      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await audit.check('slash menu');
      await pressEscape(page);
      await page.keyboard.press('Backspace');

      await page.keyboard.type('[[');
      await audit.check('page link menu');
      await pressEscape(page);
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');

      await page.keyboard.type('@');
      await audit.check('citation menu');
      await pressEscape(page);
      await page.keyboard.press('Backspace');

      await page.keyboard.type('Select this sentence');
      await page.keyboard.press('Shift+Home');
      await audit.check('selection toolbar');
      await editor.click();

      await page.getByRole('button', { name: 'Page settings' }).click();
      await audit.check('page settings menu');
      await pressEscape(page);
      audit.finish();
    });

    test('sidebar menus, command palette, search and notifications', async ({ page }) => {
      const audit = createAudit(page);
      await openApp(page);

      await page.keyboard.press('Control+k');
      await audit.check('command palette');
      await page.getByRole('combobox').first().fill('a');
      await audit.check('command palette results');
      await pressEscape(page);

      await page.locator('aside [role="treeitem"]').first().click({ button: 'right' });
      await audit.check('sidebar context menu');
      await pressEscape(page);

      await page
        .getByRole('button', { name: /workspace/i })
        .first()
        .click();
      await audit.check('workspace menu');
      await pressEscape(page);

      await page
        .getByRole('button', { name: /notification/i })
        .first()
        .click();
      await audit.check('notifications');
      await pressEscape(page);
      audit.finish();
    });

    test('library, item detail, dialogs and reader', async ({ page }) => {
      test.setTimeout(120_000);
      const audit = createAudit(page);
      await openApp(page);
      await nav(page, 'Library').click();
      const table = page.locator('[role="grid"][aria-label="Library references database"]');
      await expect(table).toBeVisible();
      await audit.check('library');

      await page
        .getByRole('button', { name: /add item/i })
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await audit.check('add item');
      await pressEscape(page);

      const row = page.locator('[role="row"]').nth(1);
      await row.hover();
      await row.getByRole('button', { name: /^Open / }).click();
      const detail = page.locator('[aria-label="Item detail"]');
      await expect(detail).toBeVisible();
      await audit.check('item detail');
      for (const tab of await detail.getByRole('tab').all()) {
        const name = (await tab.innerText()).trim();
        await tab.click();
        await audit.check(`item detail: ${name}`);
      }
      await detail.getByRole('tab').first().click();

      await page.getByRole('button', { name: 'Open PDF' }).click();
      await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible({
        timeout: 30_000,
      });
      await audit.check('reader');
      await page.getByRole('button', { name: 'Toggle navigation sidebar' }).click();
      await audit.check('reader thumbnails');
      await page.getByRole('button', { name: 'Toggle annotations sidebar' }).click();
      await audit.check('reader annotations');
      audit.finish();
    });

    test('the other sidebar views', async ({ page }) => {
      const audit = createAudit(page);
      await openApp(page);
      for (const name of [
        "Today's note",
        'Templates',
        'Inbox',
        'Feed',
        'Library',
        'Reading queue',
        'Highlights',
        'Duplicates',
        'Graph',
        'Study',
      ]) {
        const item = nav(page, name);
        await expect(item, `sidebar item ${name}`).toBeVisible();
        await item.click();
        await page.waitForTimeout(400);
        await audit.check(name);
        await pressEscape(page);
      }
      await page.locator('aside').getByText('Trash', { exact: true }).click();
      await audit.check('trash');
      audit.finish();
    });

    test('search, dialogs of the library, database views and study', async ({ page }) => {
      test.setTimeout(120_000);
      const audit = createAudit(page);
      await openApp(page);

      await page.keyboard.press('Control+k');
      await page.getByRole('combobox').first().fill('attention');
      await page.keyboard.press('Shift+Enter');
      await expect(page.getByRole('main', { name: 'Search results content' })).toBeVisible();
      await audit.check('search');

      await nav(page, 'Library').click();
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      await audit.check('import wizard');
      await pressEscape(page);
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await audit.check('export');
      await pressEscape(page);

      await openDatabaseFromSidebar(page, 'Tasks');
      for (const view of ['Kanban by status', 'Timeline']) {
        await page.getByRole('tab', { name: view }).click();
        await audit.check(`database: ${view}`);
      }

      await page.evaluate(async () => {
        const ipc = (
          window as unknown as {
            __notebarn_ipc: {
              createStudyDeck(ws: string, name: string): Promise<{ id: string }>;
              createStudyCard(ws: string, deck: string, f: string, b: string): Promise<unknown>;
            };
          }
        ).__notebarn_ipc;
        const deck = await ipc.createStudyDeck('default-ws', 'Audit deck');
        await ipc.createStudyCard('default-ws', deck.id, 'A question', 'An answer');
      });
      await nav(page, 'Study').click();
      await audit.check('study with a card due');
      await page.getByTestId('study-all').click();
      await expect(page.getByTestId('study-review')).toBeVisible();
      await audit.check('review');
      audit.finish();
    });

    test('every settings tab', async ({ page }) => {
      test.setTimeout(120_000);
      const audit = createAudit(page);
      await openApp(page);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const tabs = await dialog.getByRole('tab').all();
      expect(tabs.length).toBeGreaterThanOrEqual(10);
      for (const tab of tabs) {
        const name = (await tab.innerText()).trim();
        await tab.click();
        await page.waitForTimeout(300);
        await audit.check(`settings: ${name}`);
      }
      audit.finish();
    });

    test('database and canvas', async ({ page }) => {
      test.setTimeout(120_000);
      const audit = createAudit(page);
      await openApp(page);
      await openDatabaseFromSidebar(page, 'Tasks');
      await audit.check('database');

      await openCanvasWith(page, [card(0, 0), card(320, 0)], {
        connectors: [{ from: 0, to: 1 }],
      });
      await audit.check('canvas');
      await surface(page).focus();
      await page.keyboard.press('ArrowRight');
      await audit.check('canvas with a card selected');
      await page.keyboard.press('Control+a');
      await audit.check('canvas with a selection');
      audit.finish();
    });
  });
}

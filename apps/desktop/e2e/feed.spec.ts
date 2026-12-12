// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { openLibrary, openReference, scan, WS } from './helpers/discovery';

// Prompt 7.6: following, the Feed and the Settings section, against the browser mock. The Rust
// tests prove the schedule, the limits, the dedupe and the idle silence.

const SEED = 'Effects of school start time on adolescent sleep';

const NO_EMAIL =
  'Notebarn checks your follows only while it is open and sends no email. An email digest would need a copy of what you follow on a server, and Notebarn keeps none.';

async function follow(page: Page, label: string, openalexId: string) {
  await page.evaluate(
    async ({ ws, name, id }) => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: { followCreate(input: unknown): Promise<unknown> };
        }
      ).__notebarn_ipc;
      await ipc.followCreate({
        workspaceId: ws,
        kind: 'author',
        label: name,
        openalexId: id,
        filters: {},
      });
    },
    { ws: WS, name: label, id: openalexId },
  );
}

const feedEntry = (page: Page) =>
  page.locator('aside [role="treeitem"]').filter({ hasText: 'Feed' });

async function openFeed(page: Page) {
  await feedEntry(page).click();
  await expect(page.getByTestId('feed-view')).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Online lookups', exact: true }).click();
  await expect(dialog.getByTestId('follows-settings')).toBeVisible();
  return dialog;
}

test.describe('Follow dialog', () => {
  test('it says what is sent, how often and that no email is sent, and offers the switch once', async ({
    page,
  }) => {
    await openLibrary(page);
    await openReference(page, SEED);
    await page.getByTestId('item-tab-explore').click();
    await page.getByTestId('explore-go').click();
    await page.getByTestId('work-follow-author').first().click();
    const dialog = page.getByTestId('follow-dialog');
    await expect(dialog.getByTestId('follow-what-sent')).toContainText(
      'OpenAlex id of this author and a date',
    );
    await expect(dialog.getByTestId('follow-how-often')).toContainText('at most once a day');
    await expect(dialog.getByTestId('follow-no-email')).toHaveText(NO_EMAIL);
    await expect(dialog.getByTestId('follow-offer')).toContainText(
      'Check my follows while Notebarn is open',
    );
    await expect(dialog.getByTestId('follow-offer-switch')).not.toBeChecked();
    await scan(page, '[data-testid="follow-dialog"]');
    await dialog.getByTestId('follow-create').click();
    await expect(dialog).toHaveCount(0);

    // The offer was answered, so a second follow does not show it again.
    await page.getByTestId('work-follow-author').first().click();
    await expect(page.getByTestId('follow-dialog')).toBeVisible();
    await expect(page.getByTestId('follow-offer')).toHaveCount(0);
  });

  test("following a paper's new citations and a search each say what they send", async ({
    page,
  }) => {
    await openLibrary(page);
    await openReference(page, SEED);
    await page.getByTestId('item-tab-explore').click();
    await page.getByTestId('explore-go').click();
    await page.getByTestId('explore-follow-cites').click();
    await expect(page.getByTestId('follow-what-sent')).toContainText('OpenAlex id of this paper');
    await page.getByTestId('follow-create').click();
    await expect(page.getByTestId('follow-dialog')).toHaveCount(0);
    const settings = await openSettings(page);
    await expect(settings.getByTestId('follow-row')).toHaveCount(1);
    await expect(settings.getByTestId('follow-row')).toContainText('Papers citing a paper');
  });
});

test.describe('Feed', () => {
  test('it is in the sidebar, says there is no email, and starts empty', async ({ page }) => {
    await openLibrary(page);
    await expect(feedEntry(page)).toHaveText('Feed');
    await openFeed(page);
    await expect(page.getByTestId('feed-no-email')).toHaveText(NO_EMAIL);
    await expect(page.getByTestId('feed-empty')).toContainText('not following anything');
    await expect(page.getByTestId('feed-help')).toContainText('J and K move');
  });

  test('checking shows a baseline, the count is in the label, and each paper is listed once', async ({
    page,
  }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await openFeed(page);
    await page.getByTestId('feed-check-now').click();
    await expect(page.getByTestId('feed-status')).toContainText(
      'Found 3 papers from the last year for Rina Okafor.',
    );
    await expect(page.getByTestId('feed-item')).toHaveCount(3);
    await expect(feedEntry(page)).toHaveText('Feed, 3 new');
    // The count is a part of the label, not a live region.
    await expect(feedEntry(page).locator('[aria-live]')).toHaveCount(0);

    // A second check finds nothing new and lists nothing twice.
    await page.getByTestId('feed-check-now').click();
    await expect(page.getByTestId('feed-status')).toContainText('Nothing new');
    await expect(page.getByTestId('feed-item')).toHaveCount(3);
  });

  test('J and K move, A adds to the library, D dismisses, and Mark all seen clears the count', async ({
    page,
  }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await openFeed(page);
    await page.getByTestId('feed-check-now').click();
    const items = page.getByTestId('feed-item');
    await expect(items).toHaveCount(3);

    await items.first().focus();
    await page.keyboard.press('j');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('k');
    await expect(items.first()).toBeFocused();

    await page.keyboard.press('a');
    await expect(items.first().getByTestId('in-library-badge')).toContainText('In your library');

    await page.keyboard.press('j');
    await page.keyboard.press('d');
    await expect(items).toHaveCount(2);

    await page.getByTestId('feed-filter-state').selectOption('dismissed');
    await expect(items).toHaveCount(1);
    await page.getByTestId('feed-filter-state').selectOption('active');

    await page.getByTestId('feed-mark-all-seen').click();
    await expect(feedEntry(page)).toHaveText('Feed');
    await expect(page.getByTestId('feed-mark-all-seen')).toBeDisabled();
  });

  test('a paper can be saved for later, and a follow can be muted from the feed', async ({
    page,
  }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await openFeed(page);
    await page.getByTestId('feed-check-now').click();
    await page.getByTestId('feed-save').first().click();
    await page.getByTestId('feed-filter-state').selectOption('saved');
    await expect(page.getByTestId('feed-item')).toHaveCount(1);
    await page.getByTestId('feed-filter-state').selectOption('active');
    await page.getByTestId('feed-mute').first().click();
    await expect(page.getByTestId('feed-status')).toContainText('Muted Rina Okafor');
  });

  test('offline, what was found is still readable and the check says what to do', async ({
    page,
  }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await openFeed(page);
    await page.getByTestId('feed-check-now').click();
    await expect(page.getByTestId('feed-item')).toHaveCount(3);
    await page.evaluate(() => {
      (
        window as unknown as { __notebarn_follows_mock: { offline: boolean } }
      ).__notebarn_follows_mock.offline = true;
    });
    await page.getByTestId('feed-check-now').click();
    await expect(page.getByTestId('feed-problem')).toContainText('could not reach OpenAlex');
    await expect(page.getByTestId('feed-item')).toHaveCount(3);
  });

  test('the Feed passes axe and its list is keyboard reachable', async ({ page }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await openFeed(page);
    await page.getByTestId('feed-check-now').click();
    await expect(page.getByTestId('feed-item')).toHaveCount(3);
    await scan(page, '[data-testid="feed-view"]');
  });
});

test.describe('Settings, Online lookups, Follows', () => {
  test('the switch, pause, export, delete with a confirmation, and import', async ({ page }) => {
    await openLibrary(page);
    await follow(page, 'Rina Okafor', 'A9000000001');
    await follow(page, 'Joan Reyes', 'A9000000002');
    const dialog = await openSettings(page);
    await expect(dialog.getByTestId('follows-no-email')).toHaveText(NO_EMAIL);
    await expect(dialog.getByTestId('follows-switch')).not.toBeChecked();
    await dialog.getByTestId('follows-switch').click();
    await expect(dialog.getByTestId('follows-switch')).toBeChecked();

    const rows = dialog.getByTestId('follow-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByTestId('follow-status')).toHaveText('Not checked yet');
    await rows.first().getByTestId('follow-pause').click();
    await expect(rows.first()).toContainText('Paused');
    await rows.first().getByTestId('follow-pause').click();
    await expect(rows.first()).not.toContainText('Paused');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByTestId('follows-export').click(),
    ]);
    const saved = download.suggestedFilename();
    expect(saved).toBe('notebarn-follows.json');
    const file = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(file.format).toBe('notebarn-follows');
    expect(file.follows).toHaveLength(2);

    // Delete asks first, and says what goes with it.
    await rows.first().getByTestId('follow-delete').click();
    const confirm = page.getByTestId('follow-delete-dialog');
    await expect(confirm).toContainText('Papers you saved for later stay');
    await confirm.getByTestId('follow-delete-confirm').click();
    await expect(rows).toHaveCount(1);

    // Importing the file brings the deleted one back and does not add the other twice.
    await dialog.getByTestId('follows-import-file').setInputFiles(await download.path());
    await expect(dialog.getByTestId('follows-message')).toContainText(
      'Added 1 follows. 1 were already followed.',
    );
    await expect(rows).toHaveCount(2);
    await scan(page, '[data-testid="follows-settings"]');
  });

  test('the OpenAlex entry names the follow check among what the host is used for', async ({
    page,
  }) => {
    await openLibrary(page);
    const dialog = await openSettings(page);
    const host = dialog.getByTestId('online-host-openalex');
    await expect(host).toContainText('Check my follows while Notebarn is open');
    await expect(host).toContainText('at most once a day for each follow');
  });
});

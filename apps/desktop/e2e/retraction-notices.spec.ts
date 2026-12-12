// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

// Prompt 7.2: retraction notices and the notification centre against the browser mock. The mock
// follows the same wording and state rules as the Rust engine ("Retracted" in a title stands in
// for a match in the list); the Rust tests prove the real matching on real rows of the list.

const WS = 'default-ws';

async function makeReference(page: Page, title: string, doi: string | null = '10.1000/x') {
  return page.evaluate(
    async ({ title: t, doi: d, ws }) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const item = await ipc.createItem({
        workspaceId: ws,
        itemType: 'journalArticle',
        title: t,
        abstractText: null,
        publicationTitle: 'Journal of Sleep Research',
        date: '2019',
        volume: null,
        issue: null,
        pages: null,
        publisher: null,
        language: 'en',
        doi: d,
        isbn: null,
        arxivId: null,
        pmid: null,
        url: null,
        citationKey: null,
        extraFields: null,
        status: 'to_read',
        creators: [
          {
            creatorType: 'author',
            firstName: 'Kyla',
            lastName: 'Wahlstrom',
            literalName: null,
            orcid: null,
            position: 0,
          },
        ],
        collectionIds: [],
        tags: [],
      });
      return item.reference.id;
    },
    { title, doi, ws: WS },
  );
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id} (${v.impact}): ${n.html.slice(0, 160)} :: ${n.any[0]?.message ?? ''}`,
    ),
  );
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

async function openSettingsTab(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Online lookups', exact: true }).click();
  await expect(dialog.getByTestId('retraction-settings')).toBeVisible();
  return dialog;
}

async function downloadTheList(page: Page, answerOffer: 'weekly' | 'daily' | 'no' = 'no') {
  const dialog = await openSettingsTab(page);
  await dialog.getByTestId('retraction-download').click();
  const ask = page.getByTestId('retraction-download-dialog');
  await expect(ask).toContainText('gitlab.com');
  await expect(ask).toContainText('65 MB');
  await ask.getByTestId('retraction-download-confirm').click();
  const offer = page.getByTestId('retraction-offer');
  if (await offer.isVisible({ timeout: 1500 }).catch(() => false)) {
    await offer.getByTestId(`offer-${answerOffer}`).click();
  }
  await expect(page.getByTestId('retraction-list-state')).toContainText('notices, downloaded');
  await page.keyboard.press('Escape');
}

test.describe('Retraction notices', () => {
  test('shows the retraction settings without scrolling Online lookups', async ({ page }) => {
    await openEditor(page);
    const dialog = await openSettingsTab(page);
    const section = dialog.getByTestId('retraction-settings');
    await expect(section.getByRole('heading').first()).toBeInViewport();
    const above = await section.evaluate((node) => node.previousElementSibling?.textContent ?? '');
    expect(above, 'only the introduction comes before them').toContain('Online lookups');
  });

  test('with no list the app says how to get it, nothing is scheduled, and the host is listed', async ({
    page,
  }) => {
    await openEditor(page);
    const dialog = await openSettingsTab(page);
    await expect(dialog.getByTestId('retraction-list-state')).toContainText(
      'No list is downloaded',
    );
    await expect(dialog.getByTestId('retraction-interval')).toHaveValue('off');
    await expect(dialog.getByTestId('retraction-times')).toContainText('No check is scheduled.');
    await expect(dialog.getByTestId('retraction-system')).not.toBeChecked();
    await expect(dialog.getByTestId('retraction-match')).toBeDisabled();
    const host = dialog.getByTestId('online-host-retraction_list');
    await expect(host).toContainText('gitlab.com');
    await expect(host).toContainText('Nothing about your library');
    await expect(host).toContainText('Check for retractions while Notebarn is open');
    await expect(dialog.getByTestId('beta-marker-retraction').first()).toBeVisible();
    await scan(page, '[data-testid="retraction-settings"]');
  });

  test('the download asks first, says what is sent, and offers the schedule once', async ({
    page,
  }) => {
    await openEditor(page);
    const dialog = await openSettingsTab(page);
    await dialog.getByTestId('retraction-download').click();
    const ask = page.getByTestId('retraction-download-dialog');
    await expect(ask).toContainText('Nothing about your library is sent');
    await expect(ask).toContainText('no account, titles or DOIs');
    await scan(page, '[data-testid="retraction-download-dialog"]');
    // Cancelling downloads nothing.
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog.getByTestId('retraction-list-state')).toContainText(
      'No list is downloaded',
    );
    await dialog.getByTestId('retraction-download').click();
    await page.getByTestId('retraction-download-confirm').click();
    const offer = page.getByTestId('retraction-offer');
    await expect(offer).toContainText('sends nothing about your library');
    await scan(page, '[data-testid="retraction-offer"]');
    await offer.getByTestId('offer-weekly').click();
    await expect(dialog.getByTestId('retraction-interval')).toHaveValue('weekly');
    await expect(dialog.getByTestId('retraction-times')).toContainText('Next check:');
    // The offer does not come back once answered.
    await dialog.getByTestId('retraction-download').click();
    await page.getByTestId('retraction-download-confirm').click();
    await expect(page.getByTestId('retraction-list-state')).toContainText('downloaded');
    await expect(page.getByTestId('retraction-offer')).toHaveCount(0);
    // The list can be removed; the app goes on.
    await dialog.getByTestId('retraction-remove').click();
    await expect(dialog.getByTestId('retraction-list-state')).toContainText(
      'No list is downloaded',
    );
  });

  test('a retracted paper gives one notification, a bell count, a library column and a chip warning', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    const id = await makeReference(page, 'Retracted effects of school start times');
    await makeReference(page, 'Sound effects of school start times', '10.1000/sound');

    await editor.click();
    await page.keyboard.type('Start times matter: ');
    await page.keyboard.type('@Retracted');
    const menu = page.locator('[data-testid="mention-menu"]');
    await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText('Retracted');
    await page.keyboard.press('Enter');
    const chip = page.locator('[data-testid="citation-chip"]');
    await expect(chip).toBeVisible();
    await expect(chip.getByTestId('citation-notice')).toHaveCount(0);
    // The page is saved and its citation indexed a moment after typing.
    await expect
      .poll(() =>
        page.evaluate(async (referenceId) => {
          const { ipc } = await import('/src/lib/ipc.ts');
          return (await ipc.getBacklinks(referenceId, 'reference')).length;
        }, id),
      )
      .toBeGreaterThan(0);

    await downloadTheList(page);
    await expect(chip.getByTestId('citation-notice')).toHaveText('Retraction notice');
    await expect(chip).toHaveAttribute('aria-label', /Retraction notice\./);

    // The bell names its count and is not a live region.
    const bell = page.getByTestId('notification-bell');
    await expect(bell).toHaveAttribute('aria-label', 'Notifications, 1 unread');
    await expect(page.locator('header [aria-live], header [role="status"]')).toHaveCount(0);
    await bell.click();
    const panel = page.getByTestId('notification-panel');
    const items = panel.getByTestId('notification-item');
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText(
      'Retraction notice: Retracted effects of school start times',
    );
    await expect(items.first()).toContainText(
      'Retraction Watch lists this paper as retracted. Check the notice.',
    );
    await expect(items.first()).toContainText('Needs a look');
    await expect(items.first().getByTestId('notification-open-reference')).toBeVisible();
    await expect(items.first().getByTestId('notification-open-page')).toBeVisible();
    await scan(page, '[data-testid="notification-panel"]');

    // Running the comparison again adds nothing: one alert, one notification.
    await page.keyboard.press('Escape');
    const settings = await openSettingsTab(page);
    await settings.getByTestId('retraction-match').click();
    await expect(settings.getByTestId('retraction-note')).toContainText('New alerts: 0');
    await page.keyboard.press('Escape');
    await bell.click();
    await expect(items).toHaveCount(1);

    // Mark read, then unread again, with the count following.
    await items.first().getByTestId('notification-toggle-read').click();
    await expect(bell).toHaveAttribute('aria-label', 'Notifications');
    await expect(items.first()).toHaveAttribute('data-read', 'true');
    await items.first().getByTestId('notification-toggle-read').click();
    await expect(bell).toHaveAttribute('aria-label', 'Notifications, 1 unread');

    // "Open reference" lands where the notice can be read, not on a preview without it.
    await items.first().getByTestId('notification-open-reference').click();
    const peek = page.getByTestId('reference-peek');
    await expect(peek.getByTestId('retraction-section')).toBeVisible();
    await expect(peek.getByTestId('retraction-alert')).toContainText('Retraction notice');
    await bell.click();

    // The notification's link opens the page at the citation.
    await items.first().getByTestId('notification-open-page').click();
    await expect(chip).toBeVisible();
    await expect(chip).toBeFocused();

    // The Library has the column, with words.
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const row = page
      .locator('[role="grid"] [role="row"][data-row-index]')
      .filter({ hasText: 'Retracted effects' });
    await expect(row).toContainText('Retraction notice');
    await expect(
      page
        .locator('[role="grid"] [role="row"][data-row-index]')
        .filter({ hasText: 'Sound effects' }),
    ).not.toContainText('Retraction notice');
  });

  test('the reference panel says what is listed, links the pages, and a dismissed notice stays dismissed', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    const id = await makeReference(page, 'Retracted effects of school start times');
    await editor.click();
    await page.keyboard.type('@Retracted');
    await expect(page.locator('[data-testid="mention-item"]').first()).toContainText('Retracted');
    await page.keyboard.press('Enter');
    await expect
      .poll(() =>
        page.evaluate(async (referenceId) => {
          const { ipc } = await import('/src/lib/ipc.ts');
          return (await ipc.getBacklinks(referenceId, 'reference')).length;
        }, id),
      )
      .toBeGreaterThan(0);
    await downloadTheList(page);

    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const row = page
      .locator('[role="grid"] [role="row"][data-row-index]')
      .filter({ hasText: 'Retracted effects' });
    await row.hover();
    await row.getByRole('button', { name: 'Open Retracted effects of school start times' }).click();
    const section = page.getByTestId('retraction-section');
    await expect(section).toBeVisible();
    const alert = section.getByTestId('retraction-alert');
    await expect(alert).toContainText('Retraction notice');
    await expect(alert).toContainText(
      'Retraction Watch lists this paper as retracted. Check the notice.',
    );
    await expect(alert).toContainText('Reasons listed by Retraction Watch: Error in Data');
    await expect(alert).toContainText('not a finding');
    await expect(alert.getByTestId('retraction-pages')).toContainText('Cited on:');
    await expect(section.getByTestId('beta-marker-retraction')).toBeVisible();
    await scan(page, '[data-testid="retraction-section"]');

    // Dismiss with a reason; it stays dismissed after the comparison runs again.
    await alert.getByTestId('retraction-dismiss').click();
    await page.getByTestId('dismiss-confirm').click();
    await expect(alert).toHaveAttribute('data-state', 'dismissed');
    await expect(alert).toContainText('Dismissed');
    await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      await ipc.matchRetractionsNow();
    });
    await expect(alert).toHaveAttribute('data-state', 'dismissed');
    // It can be shown again.
    await alert.getByTestId('retraction-show-again').click();
    await expect(alert).not.toHaveAttribute('data-state', 'dismissed');
  });

  test('Check this paper now explains a missing DOI and lists a notice for one that has it', async ({
    page,
  }) => {
    await openEditor(page);
    await makeReference(page, 'Corrected data on school start times', '10.1000/corrected');
    await makeReference(page, 'Retracted paper without a DOI', null);
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();

    const open = async (title: string) => {
      const row = page
        .locator('[role="grid"] [role="row"][data-row-index]')
        .filter({ hasText: title });
      await row.hover();
      await row.getByRole('button', { name: `Open ${title}` }).click();
      await expect(page.getByTestId('retraction-section')).toBeVisible();
    };

    await open('Retracted paper without a DOI');
    await page.getByTestId('retraction-check-now').click();
    await expect(page.getByTestId('retraction-check-note')).toContainText('has no DOI');

    await page.keyboard.press('Escape');
    await open('Corrected data on school start times');
    await page.getByTestId('retraction-check-now').click();
    await expect(page.getByTestId('retraction-check-note')).toContainText(
      'Notices listed for this paper: 1. New alerts: 1.',
    );
    const alert = page.getByTestId('retraction-alert');
    await expect(alert).toContainText('Correction notice');
    await expect(alert).toContainText(
      'Crossref lists a correction for this paper. Check the notice.',
    );
  });

  test('the first finished reference check offers the schedule once, and "No thanks" is remembered', async ({
    page,
  }) => {
    await openEditor(page);
    await makeReference(page, 'Sound effects of school start times', '10.1000/sound');
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const check = async () => {
      await page.getByTestId('library-check-references').click();
      const dialog = page.getByTestId('check-references-dialog');
      await dialog.getByTestId('verify-start').click();
      await expect(dialog.getByTestId('verify-finished')).toBeVisible();
      return dialog;
    };
    const dialog = await check();
    const offer = page.getByTestId('retraction-offer');
    await expect(offer).toContainText('Check for retractions automatically?');
    await offer.getByTestId('offer-no').click();
    await expect(offer).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await page.keyboard.press('Escape');
    // Answered once: it does not come back, and nothing was scheduled.
    await check();
    await expect(page.getByTestId('retraction-offer')).toHaveCount(0);
    await page.keyboard.press('Escape');
    const settings = await openSettingsTab(page);
    await expect(settings.getByTestId('retraction-interval')).toHaveValue('off');
  });

  test('a failure from the app is shown in its own words, never as an object', async ({ page }) => {
    await openEditor(page);
    const unreachable = 'The retraction list could not be reached. Check your internet connection.';
    // In the app a failure is a plain { code, message } object, not an Error (the preview throws Errors).
    await page.evaluate(async (message) => {
      const ipc = (window as unknown as { __notebarn_ipc: typeof import('../src/lib/ipc').ipc })
        .__notebarn_ipc;
      ipc.planRetractionDownload = async () => {
        throw { code: 'VALIDATION_ERROR', message, recoverable: true, suggestion: null };
      };
    }, unreachable);
    const dialog = await openSettingsTab(page);
    // The size check fails first when the computer is offline.
    await dialog.getByTestId('retraction-download').click();
    await expect(dialog.getByTestId('retraction-note')).toHaveText(unreachable);
    await expect(dialog.getByTestId('retraction-note')).not.toContainText('[object Object]');
    await expect(page.getByTestId('retraction-download-dialog')).toHaveCount(0);
    // And when only the download itself fails.
    await page.evaluate(async (message) => {
      const ipc = (window as unknown as { __notebarn_ipc: typeof import('../src/lib/ipc').ipc })
        .__notebarn_ipc;
      ipc.planRetractionDownload = async () => ({ host: 'gitlab.com', sizeBytes: 68607254 });
      ipc.downloadRetractionList = async () => {
        throw { code: 'VALIDATION_ERROR', message, recoverable: true, suggestion: null };
      };
    }, unreachable);
    await dialog.getByTestId('retraction-download').click();
    await page.getByTestId('retraction-download-confirm').click();
    await expect(dialog.getByTestId('retraction-note')).toHaveText(unreachable);
    await expect(dialog.getByTestId('retraction-list-state')).toContainText(
      'No list is downloaded',
    );
  });

  test('the system notification switch is off, and turning it on keeps it on', async ({ page }) => {
    await openEditor(page);
    const dialog = await openSettingsTab(page);
    const system = dialog.getByTestId('retraction-system');
    await expect(system).not.toBeChecked();
    await system.click();
    await expect(system).toBeChecked();
    await page.keyboard.press('Escape');
    const again = await openSettingsTab(page);
    await expect(again.getByTestId('retraction-system')).toBeChecked();
    await expect(again.getByTestId('retraction-interval')).toHaveValue('off');
  });

  test('the bell and its panel work from the keyboard and show an empty state', async ({
    page,
  }) => {
    await openEditor(page);
    const bell = page.getByTestId('notification-bell');
    await expect(bell).toHaveAttribute('aria-label', 'Notifications');
    await bell.focus();
    await page.keyboard.press('Enter');
    const panel = page.getByTestId('notification-panel');
    await expect(panel.getByTestId('notification-empty')).toContainText('Nothing here yet');
    await expect(panel.getByTestId('notification-mark-all')).toBeDisabled();
    await scan(page, '[data-testid="notification-panel"]');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(bell).toBeFocused();
  });
});

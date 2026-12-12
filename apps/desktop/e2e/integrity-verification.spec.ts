// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Prompt 7.1: reference verification against the browser mock (which follows the same statuses
// and wording rules as the Rust engine; the Rust tests prove the real one).

interface TestIpc {
  createItem(input: unknown): Promise<{ reference: { id: string } }>;
}

const WS = 'default-ws';

const PAPERS = [
  {
    title: 'Effects of school start time on adolescent sleep',
    type: 'journalArticle',
    year: '2019',
  },
  {
    title: 'Altered sleep and memory consolidation in teenagers',
    type: 'journalArticle',
    year: '2018',
  },
  { title: 'Invented effects of moon phase on exam results', type: 'journalArticle', year: '2020' },
  { title: 'A history of the school day', type: 'book', year: '2001' },
] as const;

async function seed(page: Page) {
  await page.evaluate(
    async ({ papers, ws }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      for (const [index, paper] of papers.entries()) {
        await ipc.createItem({
          workspaceId: ws,
          itemType: paper.type,
          title: paper.title,
          abstractText: null,
          publicationTitle: paper.type === 'book' ? null : 'Journal of Sleep Research',
          date: paper.year,
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: null,
          doi: paper.type === 'book' ? null : `10.1000/sleep.${index}`,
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
      }
    },
    { papers: PAPERS, ws: WS },
  );
}

async function openLibrary(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  await seed(page);
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
    ),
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

/** The Open button shows when the row is hovered. */
async function openReference(page: Page, title: string) {
  const row = page.locator('[role="grid"] [role="row"][data-row-index]').filter({ hasText: title });
  await row.hover();
  await row.getByRole('button', { name: `Open ${title}` }).click();
  await expect(page.getByTestId('verification-section')).toBeVisible();
}

async function checkWholeLibrary(page: Page) {
  await page.getByTestId('library-check-references').click();
  const dialog = page.getByTestId('check-references-dialog');
  await expect(dialog.getByTestId('verify-plan')).toContainText('Check 5 references');
  await dialog.getByTestId('verify-start').click();
  await expect(dialog.getByTestId('verify-finished')).toBeVisible();
  // The first finished check offers the retraction schedule once (7.2); it is answered here.
  await page.getByTestId('offer-no').click();
  await expect(page.getByTestId('retraction-offer')).toHaveCount(0);
  return dialog;
}

test.describe('Reference verification', () => {
  test('the plan says what is sent and to whom, and nothing is sent until it is confirmed', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByTestId('library-check-references').click();
    const dialog = page.getByTestId('check-references-dialog');
    const plan = dialog.getByTestId('verify-plan');
    await expect(plan).toContainText('titles, first authors and DOIs');
    await expect(plan).toContainText('Crossref');
    await expect(plan).toContainText('About');
    await scan(page, '[data-testid="check-references-dialog"]');
    // Cancelling asks nobody: no result exists.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByTestId('library-verification-results').click();
    await expect(page.getByTestId('verification-results-empty')).toBeVisible();
  });

  test('with two references selected the plan offers to check just those', async ({ page }) => {
    await openLibrary(page);
    await page.getByRole('checkbox', { name: 'Select row 1' }).check();
    await page.getByRole('checkbox', { name: 'Select row 2' }).check();
    await page.getByTestId('library-check-references').click();
    const dialog = page.getByTestId('check-references-dialog');
    await expect(dialog.getByTestId('verify-scope-selected')).toBeChecked();
    await expect(dialog.getByTestId('verify-plan')).toContainText('Check 2 references');
    await dialog.getByTestId('verify-scope-library').check();
    await expect(dialog.getByTestId('verify-plan')).toContainText('Check 5 references');
  });

  test('inside a collection the check offers just that collection, and checks only it', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
    await seed(page);
    await page.evaluate(async (ws) => {
      const ipc = (window as unknown as { __notebarn_ipc: typeof import('../src/lib/ipc').ipc })
        .__notebarn_ipc;
      const collection = await ipc.createCollection(ws, 'Sleep review');
      const items = await ipc.listItems(ws);
      const mine = items.filter((item) => /school start|Altered sleep/.test(item.title));
      await ipc.bulkAddCollection(
        mine.map((item) => item.id),
        collection.id,
      );
    }, WS);
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await page.getByText('Sleep review', { exact: true }).first().click();

    await page.getByTestId('library-check-references').click();
    const dialog = page.getByTestId('check-references-dialog');
    await expect(dialog.getByTestId('verify-scope-collection')).toBeChecked();
    await expect(dialog).toContainText('Everything in Sleep review');
    await expect(dialog.getByTestId('verify-plan')).toContainText('Check 2 references');
    await dialog.getByTestId('verify-start').click();
    await expect(dialog.getByTestId('verify-finished')).toContainText('of 2 references');
  });

  test('each reference lands in the status its rules give, worst first, each with a reason', async ({
    page,
  }) => {
    await openLibrary(page);
    const dialog = await checkWholeLibrary(page);
    await expect(dialog.getByTestId('verify-finished')).toContainText(
      '3 of 5 references need a look',
    );
    await dialog.getByTestId('verify-view-results').click();

    const results = page.getByTestId('verification-result');
    await expect(results).toHaveCount(3);
    await expect(results.nth(0)).toHaveAttribute('data-status', 'possibly_hallucinated');
    await expect(results.nth(1)).toHaveAttribute('data-status', 'not_found');
    await expect(results.nth(2)).toHaveAttribute('data-status', 'details_differ');
    // Every flag says why.
    await expect(results.nth(0)).toContainText('flag, not a verdict');
    // A book is never "possibly hallucinated": it is told to be checked by hand.
    await expect(results.nth(1)).toContainText('Check it by hand');
    await expect(page.getByTestId('beta-marker-reference_verification').first()).toBeVisible();
    await scan(page, '[data-testid="verification-results"]');
  });

  test('the Library column shows the status, and the panel shows why with the field differences', async ({
    page,
  }) => {
    await openLibrary(page);
    const dialog = await checkWholeLibrary(page);
    await dialog.getByTestId('verify-view-results').click();
    await page.keyboard.press('Escape');

    const grid = page.locator('[role="grid"][aria-label="Library references database"]');
    await expect(grid.getByText('Possibly hallucinated').first()).toBeVisible();
    await expect(grid.getByText('Details differ').first()).toBeVisible();
    // The column shows the same chip as the panel: an icon beside the words, never colour alone.
    const chip = grid.locator('[data-testid="verification-chip"][data-status="details_differ"]');
    await expect(chip.first()).toContainText('Details differ');
    await expect(chip.first().locator('svg')).toBeVisible();
    await scan(page, '[role="grid"][aria-label="Library references database"]');
    // The column header carries the Beta marker from the maturity registry.
    await expect(
      grid
        .locator('[data-column-header$=":verification"]')
        .getByTestId('beta-marker-reference_verification'),
    ).toBeVisible();

    await openReference(page, 'Altered sleep and memory consolidation in teenagers');
    const section = page.getByTestId('verification-section');
    await expect(section.getByTestId('verification-chip')).toHaveAttribute(
      'data-status',
      'details_differ',
    );
    await expect(section.getByTestId('verification-reason')).toContainText('year');
    const year = section.locator('tr[data-field="year"]');
    await expect(year).toContainText('2018');
    await expect(year).toContainText('2023');
    await expect(section).toContainText('Services asked');
    await scan(page, '[data-testid="verification-section"]');
  });

  test('the Library can be filtered by verification status', async ({ page }) => {
    await openLibrary(page);
    const dialog = await checkWholeLibrary(page);
    await dialog.getByTestId('verify-view-results').click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter' }).click();
    const condition = page.locator('[data-testid="filter-condition"]').first();
    await condition
      .locator('select[aria-label="Filter property"]')
      .selectOption({ label: 'Verification' });
    await condition.locator('select[aria-label="Filter operator"]').selectOption({ label: 'is' });
    await condition
      .locator('select[aria-label="Filter value"]')
      .selectOption({ label: 'Possibly hallucinated' });
    await page.keyboard.press('Escape');
    await expect(page.getByText('Possibly hallucinated').first()).toBeVisible();
    await expect(page.locator('[role="grid"] [role="row"][data-row-index]')).toHaveCount(1);
  });

  test('accepting their value changes one field, notes the source, and undo puts it back', async ({
    page,
  }) => {
    await openLibrary(page);
    const dialog = await checkWholeLibrary(page);
    await dialog.getByTestId('verify-view-results').click();
    await page.keyboard.press('Escape');
    await openReference(page, 'Altered sleep and memory consolidation in teenagers');
    const section = page.getByTestId('verification-section');
    await section.getByTestId('verification-accept-year').click();
    const year = page.getByPlaceholder('e.g. 2024');
    await expect(year).toHaveValue('2023');
    await section.getByTestId('verification-undo').click();
    await expect(year).toHaveValue('2018');
  });

  test('a false flag is dismissed in one click, stays dismissed, and can be shown again', async ({
    page,
  }) => {
    await openLibrary(page);
    const dialog = await checkWholeLibrary(page);
    await dialog.getByTestId('verify-view-results').click();

    await page.getByTestId('verification-result-dismiss').first().click();
    await page.getByTestId('dismiss-confirm').click();
    await expect(page.getByTestId('verification-result')).toHaveCount(2);

    await page.getByTestId('verification-show-dismissed').check();
    await expect(page.getByTestId('verification-result')).toHaveCount(3);
    await page.getByRole('button', { name: 'Show flag again' }).click();
    await page.getByTestId('verification-show-dismissed').uncheck();
    await expect(page.getByTestId('verification-result')).toHaveCount(3);
  });

  test('the whole flow works from the keyboard', async ({ page }) => {
    await openLibrary(page);
    await page.getByTestId('library-check-references').focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByTestId('check-references-dialog');
    await expect(dialog.getByTestId('verify-plan')).toContainText('Check 5 references');
    await dialog.getByTestId('verify-start').focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByTestId('verify-finished')).toBeVisible();
    await page.getByTestId('offer-no').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('retraction-offer')).toHaveCount(0);
    await dialog.getByTestId('verify-view-results').focus();
    await page.keyboard.press('Enter');

    const first = page.getByTestId('verification-result-dismiss').first();
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dismiss-confirm')).toBeVisible();
    await page.getByTestId('dismiss-confirm').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('verification-result')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('verification-results')).toHaveCount(0);
  });

  test('with every service switched off the result is "Could not check", never "Not found"', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.evaluate(async () => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: {
            getResolverSettings(): Promise<{ providerEnabled: Record<string, boolean> }>;
            saveResolverSettings(s: unknown): Promise<void>;
          };
        }
      ).__notebarn_ipc;
      const settings = await ipc.getResolverSettings();
      for (const key of Object.keys(settings.providerEnabled))
        settings.providerEnabled[key] = false;
      await ipc.saveResolverSettings(settings);
    });
    await openReference(page, 'Invented effects of moon phase on exam results');
    const section = page.getByTestId('verification-section');
    await section.getByTestId('verification-check').click();
    await expect(section.getByTestId('verification-chip')).toHaveAttribute(
      'data-status',
      'could_not_check',
    );
    await expect(section.getByTestId('verification-reason')).toContainText('switched off');
    await expect(section.getByTestId('verification-chip')).not.toHaveText(/Not found/);
  });
});

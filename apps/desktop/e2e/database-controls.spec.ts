// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar, seedDatabase } from './helpers/database';

async function setup(page: Page, count = 6) {
  await openApp(page);
  const seeded = await seedDatabase(page, { count });
  await openDatabaseFromSidebar(page, 'Grant Applications');
  await expect(page.locator('[data-testid="row-count"]')).toHaveText(`${count} rows`);
  return seeded;
}

function titlesInTable(page: Page) {
  return page
    .locator('[data-testid="database-table"] [role="row"][data-row-index]')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          r.querySelectorAll('[role="gridcell"]')[1]?.textContent?.replace('Open', '').trim() ?? '',
      ),
    );
}

test.describe('View controls', () => {
  test('nested filters narrow the rows and belong to their view', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Filter', exact: true }).click();

    // Amount is greater than 20,000
    await page.getByRole('button', { name: 'Add filter' }).click();
    const first = page.locator('[data-testid="filter-condition"]').first();
    await first.locator('select[aria-label="Filter property"]').selectOption({ label: 'Amount' });
    await first
      .locator('select[aria-label="Filter operator"]')
      .selectOption({ label: 'is greater than' });
    await first.locator('input[aria-label="Filter value"]').fill('20000');
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('4 rows');

    // ... and (Status is Draft or Status is Awarded)
    await page.getByRole('button', { name: 'Add group' }).click();
    const group = page.locator('[data-testid="filter-group"]').nth(1);
    const firstInGroup = group.locator('[data-testid="filter-condition"]').first();
    await firstInGroup
      .locator('select[aria-label="Filter property"]')
      .selectOption({ label: 'Status' });
    await firstInGroup
      .locator('select[aria-label="Filter operator"]')
      .selectOption({ label: 'is' });
    await firstInGroup
      .locator('select[aria-label="Filter value"]')
      .selectOption({ label: 'Draft' });
    await group.getByRole('button', { name: 'Add filter' }).click();
    const second = group.locator('[data-testid="filter-condition"]').nth(1);
    await second.locator('select[aria-label="Filter property"]').selectOption({ label: 'Status' });
    await second.locator('select[aria-label="Filter operator"]').selectOption({ label: 'is' });
    await second.locator('select[aria-label="Filter value"]').selectOption({ label: 'Awarded' });
    await group.locator('select[aria-label="Group logic"]').selectOption({ label: 'any of' });

    // Amounts above 20,000 are Grants 03 to 06; of those, 03 and 06 are awarded and 04 is a draft.
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('3 rows');
    await page.keyboard.press('Escape');
    expect((await titlesInTable(page)).sort()).toEqual(['Grant 03', 'Grant 04', 'Grant 06']);
    await expect(page.getByRole('button', { name: 'Filter 3 active' })).toBeVisible();

    // A new view starts without these filters, and the first view keeps them.
    await page.getByRole('button', { name: 'Add a view' }).click();
    await page.getByRole('menuitem', { name: 'Gallery' }).click();
    await page.getByLabel('View name').fill('Everything');
    await page.getByRole('button', { name: 'Create view' }).click();
    await expect(page.locator('[data-testid="gallery-card"]')).toHaveCount(6);
    await page.getByRole('tab', { name: 'Table' }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('3 rows');

    // Clearing the filters brings every row back.
    await page.getByRole('button', { name: 'Filter 3 active' }).click();
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('6 rows');
  });

  test('a filter with no matches says so', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter' }).click();
    const cond = page.locator('[data-testid="filter-condition"]').first();
    await cond.locator('select[aria-label="Filter operator"]').selectOption({ label: 'contains' });
    await cond.locator('input[aria-label="Filter value"]').fill('nothing like this');
    await expect(page.locator('[data-testid="empty-rows"]')).toHaveText(
      'No rows match these filters.',
    );
  });

  test('sorts rows and groups them with collapsible headers', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('button', { name: 'Add sort' }).click();
    await page.locator('select[aria-label="Sort property"]').selectOption({ label: 'Amount' });
    await page.locator('select[aria-label="Sort direction"]').selectOption({ label: 'Descending' });
    await page.keyboard.press('Escape');
    expect((await titlesInTable(page))[0]).toBe('Grant 06');

    await page.getByRole('button', { name: 'Group', exact: true }).click();
    await page.locator('select[aria-label="Group by property"]').selectOption({ label: 'Status' });
    await page.keyboard.press('Escape');
    for (const name of ['Draft', 'Submitted', 'Awarded']) {
      await expect(page.getByRole('button', { name: `Collapse group ${name}` })).toBeVisible();
    }
    await expect(
      page.locator('[data-testid="database-table"] [role="row"][data-row-index]'),
    ).toHaveCount(6);
    await page.getByRole('button', { name: 'Collapse group Draft' }).click();
    await expect(
      page.locator('[data-testid="database-table"] [role="row"][data-row-index]'),
    ).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Expand group Draft' })).toBeVisible();
    // The total is unchanged: collapsing only hides rows.
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('6 rows');
  });

  test('creates, renames, duplicates and deletes views', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Add a view' }).click();
    await page.getByRole('menuitem', { name: 'Board' }).click();
    await page.getByLabel('View name').fill('Pipeline');
    await page.getByRole('button', { name: 'Create view' }).click();
    await expect(page.getByRole('tab', { name: 'Pipeline' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // A new board is grouped by the status property automatically.
    await expect(page.locator('[data-testid="board-column"]')).toHaveCount(3);

    await page.getByRole('button', { name: 'View actions' }).click();
    await page.getByRole('menuitem', { name: 'Rename view' }).click();
    await page.getByLabel('View name').fill('Funding pipeline');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Funding pipeline' })).toBeVisible();

    await page.getByRole('button', { name: 'View actions' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate view' }).click();
    await expect(page.getByRole('tab', { name: 'Funding pipeline copy' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.getByRole('button', { name: 'View actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete view' }).click();
    await expect(page.getByText('The rows in the database are not affected.')).toBeVisible();
    await page.getByRole('button', { name: 'Delete view' }).click();
    await expect(page.getByRole('tab', { name: 'Funding pipeline copy' })).toHaveCount(0);
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('6 rows');
    await expect(page.getByRole('tablist', { name: 'Views' }).getByRole('tab')).toHaveCount(2);
  });

  test('hides, shows and edits properties', async ({ page }) => {
    await setup(page);
    const header = (name: string) => page.locator('[role="columnheader"]', { hasText: name });
    await expect(header('Amount')).toBeVisible();

    await page.getByRole('button', { name: 'Properties' }).click();
    await page.getByRole('button', { name: 'Hide Amount' }).click();
    await expect(header('Amount')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show Amount' }).click();
    await expect(header('Amount')).toBeVisible();

    // Add an option to the status property; it can then be chosen in a cell.
    await page.getByRole('button', { name: 'Edit Status' }).click();
    await page
      .getByLabel('Options, one per line')
      .fill('Draft\nSubmitted\nAwarded\nRejected | red');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.keyboard.press('Escape');
    const status = page
      .locator('[data-testid="database-table"] [data-row-index="0"] [data-column]')
      .nth(1);
    await status.dblclick();
    await expect(page.getByRole('option', { name: 'Rejected' })).toBeVisible();
    await page.getByRole('option', { name: 'Rejected' }).click();
    await expect(status).toContainText('Rejected');
    // Existing choices kept their identity: the rows that were Draft are still Draft.
    await expect(page.locator('[data-testid="database-table"] [data-row-index="3"]')).toContainText(
      'Draft',
    );
  });

  test('says why a property name or value is not allowed', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Properties' }).click();
    await page.getByLabel('New property name').fill('amount');
    await page.getByRole('button', { name: 'Add property' }).click();
    await expect(
      page.getByText(
        "This database already has a property named 'amount'. Choose a different name.",
        { exact: true },
      ),
    ).toBeVisible();
  });
  test('offers formula, relation and rollup properties and explains the browser preview limit', async ({
    page,
  }) => {
    await setup(page);
    await page.getByRole('button', { name: 'Properties' }).click();
    const type = page.getByLabel('New property type');

    await type.selectOption('formula');
    await expect(page.getByLabel('Formula expression')).toBeVisible();
    await page.getByLabel('New property name').fill('Kind');
    await page
      .getByLabel('Formula expression')
      .fill('if(prop("Amount") > 100000, "Major Grant", "Standard Grant")');
    await page.getByRole('button', { name: 'Add property' }).click();
    // The browser preview has no formula engine; the desktop app does.
    await expect(
      page.getByText('formula properties are available in the desktop app.', { exact: true }),
    ).toBeVisible();

    await type.selectOption('relation');
    await expect(page.getByLabel('Related database')).toBeVisible();
    await expect(page.getByLabel('Also show the links on the other database')).toBeVisible();

    await type.selectOption('rollup');
    await expect(page.getByLabel('Relation to roll up')).toContainText('Add a relation first');
    await expect(page.getByLabel('Calculation', { exact: true })).toBeVisible();
  });
});

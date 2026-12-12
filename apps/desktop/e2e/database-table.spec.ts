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

const table = (page: Page) => page.locator('[data-testid="database-table"]');
const cell = (page: Page, row: number, columnId: string) =>
  table(page).locator(`[data-row-index="${row}"] [data-column="${columnId}"]`);

test.describe('Table interactions', () => {
  test('navigates and edits with the keyboard', async ({ page }) => {
    const s = await setup(page);
    await cell(page, 0, s.properties.title).click();
    await expect(cell(page, 0, s.properties.title)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(cell(page, 1, s.properties.title)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 1, s.properties.status)).toHaveAttribute('aria-selected', 'true');

    // Enter edits, Escape leaves the value alone.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Discarded');
    await page.keyboard.press('Escape');
    await expect(cell(page, 1, s.properties.title)).toContainText('Grant 02');

    // Typing a character starts editing with that character; Enter saves.
    await page.keyboard.type('Renamed');
    await page.keyboard.press('Enter');
    await expect(cell(page, 1, s.properties.title)).toContainText('Renamed');

    // Space toggles a checkbox and Delete clears a cell.
    await cell(page, 1, s.properties.reviewed).click();
    const before = await cell(page, 1, s.properties.reviewed)
      .getByRole('button')
      .getAttribute('aria-label');
    await page.keyboard.press('Space');
    await expect(cell(page, 1, s.properties.reviewed).getByRole('button')).not.toHaveAttribute(
      'aria-label',
      before ?? '',
    );
    await cell(page, 1, s.properties.amount).click();
    await page.keyboard.press('Delete');
    await expect(cell(page, 1, s.properties.amount)).toHaveText('');
  });

  test('undoes and redoes cell edits', async ({ page }) => {
    const s = await setup(page);
    const amount = cell(page, 0, s.properties.amount);
    await expect(amount).toContainText('10000');
    await amount.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('99999');
    await page.keyboard.press('Enter');
    await expect(amount).toContainText('99999');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(amount).toContainText('10000');
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(amount).toContainText('99999');

    // The same with the keyboard, from the grid.
    await amount.click();
    await page.keyboard.press('Control+Z');
    await expect(amount).toContainText('10000');
    await page.keyboard.press('Control+Shift+Z');
    await expect(amount).toContainText('99999');
    await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  test('pastes a block of cells copied from a spreadsheet', async ({ page }) => {
    const s = await setup(page);
    await cell(page, 0, s.properties.title).click();
    await expect(cell(page, 0, s.properties.title)).toHaveAttribute('aria-selected', 'true');
    const pasted = [
      ['Alpha', 'Awarded', '111', '2026-12-01', 'yes'],
      ['Beta', 'Draft', '222', '2026-12-02', 'no'],
      ['Gamma', 'Submitted', '333', '', 'true'],
    ];
    await page.evaluate(
      (text) => {
        const grid = document.querySelector('[data-testid="database-table"]') as HTMLElement;
        const data = new DataTransfer();
        data.setData('text/plain', text);
        grid.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        );
      },
      pasted.map((r) => r.join('\t')).join('\n'),
    );

    await expect(cell(page, 0, s.properties.title)).toContainText('Alpha');
    await expect(cell(page, 2, s.properties.title)).toContainText('Gamma');
    await expect(cell(page, 0, s.properties.status)).toContainText('Awarded');
    await expect(cell(page, 1, s.properties.status)).toContainText('Draft');
    await expect(cell(page, 1, s.properties.amount)).toContainText('222');
    await expect(cell(page, 0, s.properties.deadline)).toContainText('Dec 1, 2026');
    await expect(cell(page, 2, s.properties.deadline)).toHaveText('');
    await expect(cell(page, 0, s.properties.reviewed).getByRole('button')).toHaveAttribute(
      'aria-label',
      /: checked/,
    );
    await expect(cell(page, 1, s.properties.reviewed).getByRole('button')).toHaveAttribute(
      'aria-label',
      /: unchecked/,
    );

    // One undo reverses the whole paste.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(cell(page, 0, s.properties.title)).toContainText('Grant 01');
    await expect(cell(page, 2, s.properties.amount)).toContainText('30000');
  });

  test('pastes a 10 by 5 table from a spreadsheet into the right cells', async ({ page }) => {
    const s = await setup(page, 12);
    await cell(page, 0, s.properties.title).click();
    await expect(cell(page, 0, s.properties.title)).toHaveAttribute('aria-selected', 'true');
    const states = ['Draft', 'Submitted', 'Awarded'];
    const grid = Array.from({ length: 10 }, (_, r) => [
      `Pasted ${r + 1}`,
      states[r % 3] ?? 'Draft',
      String((r + 1) * 1111),
      `2026-12-${String(r + 1).padStart(2, '0')}`,
      r % 2 === 0 ? 'yes' : 'no',
    ]);
    await page.evaluate(
      (text) => {
        const el = document.querySelector('[data-testid="database-table"]') as HTMLElement;
        const data = new DataTransfer();
        data.setData('text/plain', text);
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        );
      },
      grid.map((r) => r.join('\t')).join('\n'),
    );

    // All 50 cells landed in the right place.
    for (let r = 0; r < 10; r++) {
      await expect(cell(page, r, s.properties.title)).toContainText(`Pasted ${r + 1}`);
      await expect(cell(page, r, s.properties.status)).toContainText(states[r % 3] ?? '');
      await expect(cell(page, r, s.properties.amount)).toContainText(String((r + 1) * 1111));
      await expect(cell(page, r, s.properties.reviewed).getByRole('button')).toHaveAttribute(
        'aria-label',
        r % 2 === 0 ? /: checked/ : /: unchecked/,
      );
    }
    await expect(cell(page, 9, s.properties.deadline)).toContainText('Dec 10, 2026');
    // The rows below the pasted block are untouched.
    await expect(cell(page, 10, s.properties.title)).toContainText('Grant 11');

    // One undo takes the whole block back.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(cell(page, 0, s.properties.title)).toContainText('Grant 01');
    await expect(cell(page, 9, s.properties.amount)).toContainText('100000');
  });

  test('rejects a pasted value that does not fit the column and changes nothing', async ({
    page,
  }) => {
    const s = await setup(page);
    await cell(page, 0, s.properties.status).click();
    await expect(cell(page, 0, s.properties.status)).toHaveAttribute('aria-selected', 'true');
    await page.evaluate(() => {
      const grid = document.querySelector('[data-testid="database-table"]') as HTMLElement;
      const data = new DataTransfer();
      data.setData('text/plain', 'Not a status');
      grid.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect(
      page.getByText("'Not a status' is not an option of 'Status'.", { exact: true }),
    ).toBeVisible();
    await expect(cell(page, 0, s.properties.status)).toContainText('Draft');
  });

  test('selects rows, sets a property on all of them and deletes after confirming', async ({
    page,
  }) => {
    const s = await setup(page);
    for (const n of [1, 2, 3]) await page.getByLabel(`Select row ${n}`).check();
    await expect(page.locator('[data-testid="bulk-bar"]')).toContainText('3 rows selected');

    await page.getByRole('button', { name: 'Set property' }).click();
    await page.getByLabel('Bulk property').selectOption({ label: 'Status' });
    await page.getByLabel('Bulk value').selectOption({ label: 'Awarded' });
    await page.getByRole('button', { name: 'Apply to rows' }).click();
    for (const row of [0, 1, 2])
      await expect(cell(page, row, s.properties.status)).toContainText('Awarded');
    await expect(cell(page, 3, s.properties.status)).toContainText('Draft');
    await expect(page.locator('[data-testid="bulk-bar"]')).toHaveCount(0);

    // Deleting asks first, and Cancel leaves everything alone.
    await page.getByLabel('Select row 1').check();
    await page.getByLabel('Select row 2').check();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Delete 2 rows?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('6 rows');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Delete rows' }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('4 rows');
    await expect(table(page)).not.toContainText('Grant 01');
  });

  test('resizes and reorders columns and remembers it for the view', async ({ page }) => {
    const s = await setup(page);
    const header = (name: string) => page.locator('[role="columnheader"]', { hasText: name });
    const before = (await header('Amount').boundingBox())?.width ?? 0;
    const handle = await page.getByRole('separator', { name: 'Resize Amount' }).boundingBox();
    if (!handle) throw new Error('no resize handle');
    await page.mouse.move(handle.x + 2, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x + 92, handle.y + 10, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await header('Amount').boundingBox())?.width ?? 0)
      .toBeGreaterThan(before + 60);

    // Moving the Reviewed column in front of Status.
    const grip = await page.getByRole('button', { name: 'Reorder Reviewed' }).boundingBox();
    const status = await header('Status').boundingBox();
    if (!grip || !status) throw new Error('headers not laid out');
    await page.mouse.move(grip.x + 5, grip.y + 5);
    await page.mouse.down();
    await page.mouse.move(grip.x - 20, grip.y + 5, { steps: 4 });
    await page.mouse.move(status.x + 20, status.y + 15, { steps: 12 });
    await page.mouse.up();
    await expect
      .poll(async () =>
        page
          .locator('[role="columnheader"]')
          // The select-all and add-property headers have no text; only named columns count.
          .evaluateAll((els) => els.map((e) => e.textContent?.trim()).filter((t) => t)),
      )
      .toEqual(
        ['Name', 'Reviewed', 'Status', 'Amount', 'Deadline'].map((n) =>
          expect.stringContaining(n),
        ) as never,
      );
    void s;

    // Both survive switching to another view and back.
    await page.getByRole('button', { name: 'Add a view' }).click();
    await page.getByRole('menuitem', { name: 'List' }).click();
    await page.getByRole('button', { name: 'Create view' }).click();
    await page.getByRole('tab', { name: 'Table' }).click();
    await expect(header('Amount')).toBeVisible();
    expect((await header('Amount').boundingBox())?.width ?? 0).toBeGreaterThan(before + 60);
    const order = await page
      .locator('[role="columnheader"]')
      .evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
    expect(order.indexOf('Reviewed')).toBeLessThan(order.indexOf('Status'));
  });

  test('keeps the title column frozen and shows footer calculations', async ({ page }) => {
    const s = await setup(page);
    const stickyTitle = await cell(page, 0, s.properties.title).evaluate(
      (el) => getComputedStyle(el).position,
    );
    expect(stickyTitle).toBe('sticky');
    const stickyHeader = await page
      .locator('[role="columnheader"]')
      .first()
      .evaluate((el) => getComputedStyle(el).position);
    expect(stickyHeader).toBe('sticky');

    await page.getByLabel('Calculation for Amount').selectOption({ label: 'Sum' });
    await expect(page.locator('[data-testid="aggregate-Amount"]')).toHaveText('210,000');
    await page.getByLabel('Calculation for Amount').selectOption({ label: 'Average' });
    await expect(page.locator('[data-testid="aggregate-Amount"]')).toHaveText('35,000');
    await page.getByLabel('Calculation for Reviewed').selectOption({ label: 'Percent checked' });
    await expect(page.locator('[data-testid="aggregate-Reviewed"]')).toHaveText('50%');

    // Calculations follow the filter.
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter' }).click();
    const cond = page.locator('[data-testid="filter-condition"]').first();
    await cond.locator('select[aria-label="Filter property"]').selectOption({ label: 'Amount' });
    await cond
      .locator('select[aria-label="Filter operator"]')
      .selectOption({ label: 'is greater than' });
    await cond.locator('input[aria-label="Filter value"]').fill('40000');
    await expect(page.locator('[data-testid="aggregate-Amount"]')).toHaveText('55,000');
  });
});

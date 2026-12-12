// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar, seedDatabase, switchLayout } from './helpers/database';

async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not visible`);
  return box;
}

async function statusOf(
  page: Page,
  databaseId: string,
  title: string,
  statusId: string,
  titleId: string,
) {
  return page.evaluate(
    async ({ databaseId, title, statusId, titleId }) => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: {
            queryDatabaseRows: (
              id: string,
              q: unknown,
            ) => Promise<{ rows: { valuesJson: string }[] }>;
          };
        }
      ).__notebarn_ipc;
      const result = await ipc.queryDatabaseRows(databaseId, {
        sorts: [],
        aggregates: [],
        limit: 100,
      });
      const row = result.rows
        .map((r) => JSON.parse(r.valuesJson))
        .find((v) => v[titleId] === title);
      return row ? (row[statusId] ?? null) : undefined;
    },
    { databaseId, title, statusId, titleId },
  );
}

/** What each layout must show for the six seeded rows. */
async function expectLayout(page: Page, layout: string) {
  switch (layout) {
    case 'Table':
      await expect(page.locator('[data-testid="database-table"]')).toContainText('Grant 06');
      break;
    case 'Board':
      await expect(page.locator('[data-testid="board-card"]')).toHaveCount(6);
      await expect(page.locator('[data-testid="board-column"]')).toHaveCount(3);
      break;
    case 'List':
      await expect(page.locator('[data-testid="list-view"] li')).toHaveCount(6);
      break;
    case 'Gallery':
      await expect(page.locator('[data-testid="gallery-card"]')).toHaveCount(6);
      break;
    case 'Calendar':
      await expect(page.locator('[data-testid="calendar-event"]')).toHaveCount(6);
      break;
    case 'Timeline':
      await expect(page.locator('[data-testid="timeline-bar"]')).toHaveCount(6);
      break;
    default:
      throw new Error(`Unknown layout ${layout}`);
  }
}

test.describe('Database views', () => {
  test('switches across every layout without losing rows or shifting the page', async ({
    page,
  }) => {
    await openApp(page);
    await seedDatabase(page, { count: 6 });
    await openDatabaseFromSidebar(page, 'Grant Applications');
    const count = page.locator('[data-testid="row-count"]');
    await expect(count).toHaveText('6 rows');

    const tabs = await boxOf(page, '[role="tablist"]');
    const toolbar = await boxOf(page, '[role="toolbar"]');

    for (const layout of [
      'Board',
      'List',
      'Gallery',
      'Calendar',
      'Timeline',
      'Table',
      'Gallery',
      'Board',
    ]) {
      await switchLayout(page, layout);
      await expectLayout(page, layout);
      await expect(count).toHaveText('6 rows');
      // The tabs and toolbar must not move when only the layout changes.
      const nowTabs = await boxOf(page, '[role="tablist"]');
      const nowToolbar = await boxOf(page, '[role="toolbar"]');
      expect(nowTabs.y).toBeCloseTo(tabs.y, 0);
      expect(nowTabs.height).toBeCloseTo(tabs.height, 0);
      expect(nowToolbar.y).toBeCloseTo(toolbar.y, 0);
      expect(nowToolbar.height).toBeCloseTo(toolbar.height, 0);
    }
  });

  test('dragging a board card to another column updates its status', async ({ page }) => {
    await openApp(page);
    const seeded = await seedDatabase(page, { count: 6 });
    await openDatabaseFromSidebar(page, 'Grant Applications');
    await switchLayout(page, 'Board');

    const card = page.locator('[data-testid="board-card"]', { hasText: 'Grant 01' });
    const target = page.locator('[data-testid="board-column"][data-column-id="awarded"]');
    await expect(card).toBeVisible();
    expect(
      await statusOf(
        page,
        seeded.databaseId,
        'Grant 01',
        seeded.properties.status,
        seeded.properties.title,
      ),
    ).toBe('draft');

    const from = await card.boundingBox();
    const to = await target.boundingBox();
    if (!from || !to) throw new Error('board not laid out');
    await page.mouse.move(from.x + from.width / 2, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + 30, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 });
    await page.mouse.up();

    await expect(
      target.locator('[data-testid="board-card"]', { hasText: 'Grant 01' }),
    ).toBeVisible();
    await expect
      .poll(() =>
        statusOf(
          page,
          seeded.databaseId,
          'Grant 01',
          seeded.properties.status,
          seeded.properties.title,
        ),
      )
      .toBe('awarded');
    // The counts follow the move.
    await expect(
      page.locator('[data-testid="board-column"][data-column-id="draft"]'),
    ).toHaveAttribute('aria-label', /1 card/);
    await expect(target).toHaveAttribute('aria-label', /3 cards/);
  });

  test('moves a card with the keyboard', async ({ page }) => {
    await openApp(page);
    const seeded = await seedDatabase(page, { count: 3 });
    await openDatabaseFromSidebar(page, 'Grant Applications');
    await switchLayout(page, 'Board');
    const card = page.locator('[data-testid="board-card"]', { hasText: 'Grant 01' });
    await card.focus();
    // Wait for each announcement, as a screen reader user would, before the next key.
    const announcement = (text: RegExp) =>
      page.locator('[role="status"]').filter({ hasText: text });
    await page.keyboard.press('Space');
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(announcement(/droppable area draft/)).toBeVisible();
    // dnd-kit starts listening for keys on the next tick after the drag begins, so a key pressed
    // in that instant can be missed. A person cannot press that fast; the test retries the press
    // until the move is announced (and a registered press is announced well within the wait).
    await expect(async () => {
      await page.keyboard.press('ArrowRight');
      await expect(announcement(/droppable area submitted/)).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press('Space');
    await expect(announcement(/dropped over droppable area submitted/)).toBeVisible();
    await expect
      .poll(() =>
        statusOf(
          page,
          seeded.databaseId,
          'Grant 01',
          seeded.properties.status,
          seeded.properties.title,
        ),
      )
      .toBe('submitted');
  });
});

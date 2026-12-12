// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar, seedDatabase, switchLayout } from './helpers/database';

const now = new Date();
const MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const day = (n: number) => `${MONTH}-${String(n).padStart(2, '0')}`;

async function deadlineOf(
  page: Page,
  databaseId: string,
  titleId: string,
  deadlineId: string,
  title: string,
) {
  return page.evaluate(
    async ({ databaseId, titleId, deadlineId, title }) => {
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
      return row?.[deadlineId] as { start: string; end: string | null } | undefined;
    },
    { databaseId, titleId, deadlineId, title },
  );
}

async function setup(page: Page) {
  await openApp(page);
  const seeded = await seedDatabase(page, { count: 6 });
  await openDatabaseFromSidebar(page, 'Grant Applications');
  return seeded;
}

test.describe('Calendar view', () => {
  test('shows rows on their day, reschedules by dragging and moves between months', async ({
    page,
  }) => {
    const s = await setup(page);
    await switchLayout(page, 'Calendar');
    const event = (title: string) =>
      page.locator('[data-testid="calendar-event"]', { hasText: title });
    await expect(page.locator('[data-testid="calendar-event"]')).toHaveCount(6);
    await expect(page.locator(`[data-testid="calendar-day"][data-day="${day(3)}"]`)).toContainText(
      'Grant 01',
    );

    // Drag Grant 01 from the 3rd to the 20th.
    const from = await event('Grant 01').boundingBox();
    const to = await page
      .locator(`[data-testid="calendar-day"][data-day="${day(20)}"]`)
      .boundingBox();
    if (!from || !to) throw new Error('calendar not laid out');
    await page.mouse.move(from.x + 10, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 14 });
    await page.mouse.up();
    await expect(page.locator(`[data-testid="calendar-day"][data-day="${day(20)}"]`)).toContainText(
      'Grant 01',
    );
    await expect
      .poll(
        async () =>
          (
            await deadlineOf(
              page,
              s.databaseId,
              s.properties.title,
              s.properties.deadline,
              'Grant 01',
            )
          )?.start,
      )
      .toBe(day(20));

    // Next month is empty; Today brings the rows back.
    const title = page.locator('[data-testid="calendar-title"]');
    const thisMonth = (await title.textContent()) ?? '';
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(title).not.toHaveText(thisMonth);
    await expect(page.locator('[data-testid="calendar-event"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(title).toHaveText(thisMonth);
    await expect(page.locator('[data-testid="calendar-event"]')).toHaveCount(6);

    // The week view shows only the days of the current week.
    await page.getByRole('button', { name: 'Options' }).click();
    await page.getByLabel('Calendar mode').selectOption({ label: 'Week' });
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="calendar-day"]')).toHaveCount(7);
  });

  test('adds a row on a chosen day', async ({ page }) => {
    await setup(page);
    await switchLayout(page, 'Calendar');
    const cell = page.locator(`[data-testid="calendar-day"][data-day="${day(25)}"]`);
    await cell.hover();
    await cell.getByRole('button', { name: `Add on ${day(25)}` }).click();
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('7 rows');
    await expect(cell.locator('[data-testid="calendar-event"]')).toHaveCount(1);
  });

  test('asks for a date property before it can draw anything', async ({ page }) => {
    await openApp(page);
    await page.locator('button[aria-label="New database"]').click();
    await expect(page.locator('[data-testid="database-view"]')).toBeVisible();
    await switchLayout(page, 'Calendar');
    await expect(page.locator('[data-testid="calendar-setup"]')).toContainText(
      'Add a date property',
    );
  });
});

test.describe('Timeline view', () => {
  test('moves and resizes bars by pointer and by keyboard', async ({ page }) => {
    const s = await setup(page);
    await switchLayout(page, 'Timeline');
    const bar = page.locator('[data-testid="timeline-bar"]', { hasText: 'Grant 01' });
    await expect(page.locator('[data-testid="timeline-bar"]')).toHaveCount(6);
    await expect(bar).toHaveAttribute('data-start', day(3));

    // At the default week zoom a day is 14px wide: 28px moves a bar by two days.
    const box = await bar.boundingBox();
    if (!box) throw new Error('bar not laid out');
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 3 });
    await page.mouse.move(box.x + 6 + 28, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(bar).toHaveAttribute('data-start', day(5));
    await expect
      .poll(
        async () =>
          (
            await deadlineOf(
              page,
              s.databaseId,
              s.properties.title,
              s.properties.deadline,
              'Grant 01',
            )
          )?.start,
      )
      .toBe(day(5));

    // Dragging the right edge by three days gives the bar an end date.
    const edge = await bar.getByTestId('timeline-resize').boundingBox();
    if (!edge) throw new Error('resize edge not laid out');
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 + 14, edge.y + edge.height / 2, { steps: 3 });
    await page.mouse.move(edge.x + edge.width / 2 + 42, edge.y + edge.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(bar).toHaveAttribute('data-end', day(8));
    await expect(bar).toHaveAttribute('data-start', day(5));

    // Arrow keys move a focused bar; Shift with an arrow changes only its end.
    await bar.focus();
    await page.keyboard.press('ArrowRight');
    await expect(bar).toHaveAttribute('data-start', day(6));
    await expect(bar).toHaveAttribute('data-end', day(9));
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(bar).toHaveAttribute('data-end', day(8));
    await expect(bar).toHaveAttribute('data-start', day(6));
  });

  test('zooms between days, weeks and months', async ({ page }) => {
    await setup(page);
    await switchLayout(page, 'Timeline');
    const bar = page.locator('[data-testid="timeline-bar"]').first();
    const widthAt = async () => (await bar.boundingBox())?.width ?? 0;
    const weeks = await widthAt();
    await page.getByRole('button', { name: 'Days', exact: true }).click();
    await expect.poll(widthAt).toBeGreaterThan(weeks);
    const days = await widthAt();
    await page.getByRole('button', { name: 'Months', exact: true }).click();
    await expect.poll(widthAt).toBeLessThan(days);
    await expect(page.getByRole('button', { name: 'Months', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

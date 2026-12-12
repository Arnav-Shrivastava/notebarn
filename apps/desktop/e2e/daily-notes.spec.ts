// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  getWorkflowDatabases(workspaceId: string): Promise<{ tasks: { id: string } }>;
  createRow(input: { databaseId: string; values: Record<string, unknown> }): Promise<unknown>;
}

async function addTaskDueToday(page: Page, title: string) {
  await page.evaluate(
    async ({ title, due }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [workspace] = await ipc.listWorkspaces();
      const { tasks } = await ipc.getWorkflowDatabases(workspace.id);
      await ipc.createRow({
        databaseId: tasks.id,
        values: {
          [`${tasks.id}:title`]: title,
          [`${tasks.id}:status`]: 'todo',
          [`${tasks.id}:due`]: due,
        },
      });
    },
    { title, due: localDay() },
  );
}

test.describe('Daily notes', () => {
  test("Today's note is created on first open, with today's tasks and the reading list", async ({
    page,
  }) => {
    await openApp(page);
    await addTaskDueToday(page, 'Revise the methods section');

    await page.locator('aside').getByText("Today's note", { exact: true }).click();
    // The title is written in the browser's own language and format.
    const longDate = await page.evaluate(() =>
      new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    );
    await expect(page.getByPlaceholder('Untitled').first()).toHaveValue(longDate);
    const editor = page.locator('.ProseMirror');
    await expect(editor.getByRole('heading', { name: 'Tasks for today' })).toBeVisible();
    await expect(editor.getByRole('heading', { name: 'Reading list' })).toBeVisible();
    await expect(editor.getByRole('heading', { name: 'Notes' })).toBeVisible();
    await expect(page.getByTestId('database-block')).toHaveCount(2);
    await expect(
      page.getByTestId('database-block').first().getByText('Revise the methods section'),
    ).toBeVisible();
  });

  test('opening Today again does not make a second note', async ({ page }) => {
    await openApp(page);
    const today = page.locator('aside').getByText("Today's note", { exact: true });
    await today.click();
    await expect(page.getByTestId('database-block')).toHaveCount(2);
    await today.click();
    await today.click();
    const treeNotes = await page.evaluate(async () => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: {
            listWorkspaces(): Promise<{ id: string }[]>;
            listPages(id: string): Promise<{ title: string; parentPageId: string | null }[]>;
          };
        }
      ).__notebarn_ipc;
      const [workspace] = await ipc.listWorkspaces();
      const pages = await ipc.listPages(workspace.id);
      return {
        parents: pages.filter((p) => p.title === 'Daily notes').length,
        notes: pages.filter((p) => p.parentPageId !== null && p.title !== '').length,
      };
    });
    expect(treeNotes.parents).toBe(1);
    expect(treeNotes.notes).toBe(1);
  });

  test('the calendar marks days that have a note and opens the one you choose', async ({
    page,
  }) => {
    await openApp(page);
    await page.locator('aside').getByText("Today's note", { exact: true }).click();
    await expect(page.getByTestId('database-block')).toHaveCount(2);

    await page.getByTestId('daily-calendar-button').click();
    const calendar = page.getByTestId('daily-calendar');
    await expect(calendar).toBeVisible();
    await expect(calendar.locator(`[data-day="${localDay()}"]`)).toHaveAttribute(
      'aria-current',
      'date',
    );
    await expect(calendar.locator(`[data-day="${localDay()}"]`)).toHaveAttribute(
      'aria-label',
      /has a note/,
    );

    // Pick another day of the visible month (not today).
    const other = await calendar.locator('button[data-day]').evaluateAll((buttons, today) => {
      const month = today.slice(0, 7);
      const pick = buttons.find((b) => {
        const day = b.getAttribute('data-day') ?? '';
        return day.startsWith(month) && day !== today;
      });
      return pick?.getAttribute('data-day') ?? null;
    }, localDay());
    expect(other).not.toBeNull();
    await calendar.locator(`[data-day="${other}"]`).click();
    await expect(page.getByTestId('database-block')).toHaveCount(2);

    await page.getByTestId('daily-calendar-button').click();
    await expect(
      page.getByTestId('daily-calendar').locator(`[data-day="${other}"]`),
    ).toHaveAttribute('aria-label', /has a note/);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('daily-calendar')).toHaveCount(0);
  });

  test('the calendar moves between months', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('daily-calendar-button').click();
    const calendar = page.getByTestId('daily-calendar');
    const label = calendar.locator('[aria-live="polite"]');
    const before = await label.textContent();
    await calendar.getByRole('button', { name: 'Next month' }).click();
    await expect(label).not.toHaveText(before ?? '');
    await calendar.getByRole('button', { name: 'Previous month' }).click();
    await expect(label).toHaveText(before ?? '');
  });
});

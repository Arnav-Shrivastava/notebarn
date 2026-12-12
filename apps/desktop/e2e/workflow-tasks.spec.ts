// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar } from './helpers/database';

interface TestIpc {
  getWorkflowDatabases(workspaceId: string): Promise<{ tasks: { id: string } }>;
  listWorkspaces(): Promise<{ id: string }[]>;
  createRow(input: { databaseId: string; values: Record<string, unknown> }): Promise<unknown>;
}

/** Creates tasks in the built-in Tasks database. `dueInDays` is relative to today. */
async function addTasks(
  page: Page,
  tasks: { title: string; status: string; dueInDays: number | null }[],
) {
  await page.evaluate(async (list) => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    const [workspace] = await ipc.listWorkspaces();
    const { tasks } = await ipc.getWorkflowDatabases(workspace.id);
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${d.getFullYear()}-${mm}-${dd}`;
    };
    for (const task of list) {
      const values: Record<string, unknown> = {
        [`${tasks.id}:title`]: task.title,
        [`${tasks.id}:status`]: task.status,
      };
      if (task.dueInDays !== null) values[`${tasks.id}:due`] = day(task.dueInDays);
      await ipc.createRow({ databaseId: tasks.id, values });
    }
  }, tasks);
}

test.describe('Projects and Tasks', () => {
  test('both databases are in the sidebar, and Tasks has its four views', async ({ page }) => {
    await openApp(page);
    const sidebar = page.locator('[data-testid="sidebar-databases"]');
    await expect(sidebar.getByText('Projects', { exact: true })).toBeVisible();
    await expect(sidebar.getByText('Tasks', { exact: true })).toBeVisible();

    await openDatabaseFromSidebar(page, 'Tasks');
    const tabs = page.getByRole('tablist', { name: 'Views' }).getByRole('tab');
    await expect(tabs).toHaveText(['Today', 'This week', 'Kanban by status', 'Timeline']);

    await openDatabaseFromSidebar(page, 'Projects');
    await expect(tabs).toHaveText(['All projects', 'By status']);
  });

  test('Today lists what is due or overdue and not finished', async ({ page }) => {
    await openApp(page);
    await addTasks(page, [
      { title: 'Overdue review', status: 'todo', dueInDays: -2 },
      { title: 'Due today draft', status: 'doing', dueInDays: 0 },
      { title: 'Finished today', status: 'done', dueInDays: 0 },
      { title: 'Due next month', status: 'todo', dueInDays: 30 },
      { title: 'No date at all', status: 'todo', dueInDays: null },
    ]);
    await openDatabaseFromSidebar(page, 'Tasks');
    const table = page.locator('[data-testid="database-table"]');
    await page.getByRole('tab', { name: 'Today' }).click();
    await expect(table.getByText('Overdue review')).toBeVisible();
    await expect(table.getByText('Due today draft')).toBeVisible();
    await expect(table.getByText('Finished today')).toHaveCount(0);
    await expect(table.getByText('Due next month')).toHaveCount(0);
    await expect(table.getByText('No date at all')).toHaveCount(0);
  });

  test('the Kanban view groups tasks by status and the Timeline needs a date', async ({ page }) => {
    await openApp(page);
    await addTasks(page, [
      { title: 'Plan survey', status: 'todo', dueInDays: 3 },
      { title: 'Run pilot', status: 'doing', dueInDays: 5 },
      { title: 'Undated idea', status: 'doing', dueInDays: null },
    ]);
    await openDatabaseFromSidebar(page, 'Tasks');

    await page.getByRole('tab', { name: 'Kanban by status' }).click();
    const columns = page.locator('[data-testid="board-column"]');
    await expect(columns).toHaveCount(3);
    await expect(page.locator('[data-testid="board-card"]')).toHaveCount(3);

    await page.getByRole('tab', { name: 'Timeline' }).click();
    await expect(page.locator('[data-testid="database-view"]')).toHaveAttribute(
      'data-view-type',
      'timeline',
    );
    await expect(page.getByText('Plan survey').first()).toBeVisible();
    await expect(page.getByText('Undated idea')).toHaveCount(0);
  });
});

test.describe('Reminders settings', () => {
  test('the settings explain reminders and say they need the desktop app in the browser', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('tab', { name: /Reminders & capture/ }).click();
    await expect(dialog.getByText('Task reminders')).toBeVisible();
    await expect(dialog.getByTestId('notification-status')).toHaveText('Only in the desktop app');
    await expect(dialog.getByRole('button', { name: 'Send a test notification' })).toBeDisabled();
  });
});

test.describe('Quick capture settings', () => {
  test('the settings name the shortcut and say it needs the desktop app in the browser', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: /Reminders & capture/ }).click();
    await expect(dialog.getByText('Quick capture', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Ctrl+Shift+Space')).toBeVisible();
    await expect(dialog.getByTestId('quick-capture-status')).toHaveText('Only in the desktop app');
  });
});

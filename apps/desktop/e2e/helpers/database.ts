// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page } from '@playwright/test';

export interface SeededDatabase {
  databaseId: string;
  properties: {
    title: string;
    status: string;
    amount: string;
    deadline: string;
    reviewed: string;
  };
  options: Record<string, string>;
}

/** The slice of the app's data layer the tests call directly. */
interface TestIpc {
  createDatabase(input: unknown): Promise<{ id: string }>;
  createProperty(input: unknown): Promise<{ id: string }>;
  listProperties(databaseId: string): Promise<{ id: string; name: string }[]>;
}

interface TestStore {
  databases: { seedRows(id: string, rows: Record<string, unknown>[]): void };
}

/** Opens the app in the browser mock environment. */
export async function openApp(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('BROWSER CONSOLE ERROR:', msg.text());
  });
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
}

/** Creates a database through the sidebar and waits for its table to show. */
export async function createDatabaseFromSidebar(page: Page) {
  await page.locator('button[aria-label="New database"]').click();
  await expect(page.locator('[data-testid="database-view"]')).toBeVisible();
  await expect(page.locator('[data-testid="database-table"]')).toBeVisible();
}

/** Adds a property through the Properties menu. */
export async function addProperty(page: Page, name: string, type: string, options?: string[]) {
  await page.getByRole('button', { name: 'Properties' }).click();
  await page.locator('input[aria-label="New property name"]').fill(name);
  await page.locator('select[aria-label="New property type"]').selectOption(type);
  if (options) {
    await page
      .locator('textarea[aria-label="New property options, one per line"]')
      .fill(options.join('\n'));
  }
  await page.getByRole('button', { name: 'Add property' }).click();
  await expect(
    page.locator('ul[aria-label="Properties"]').getByText(name, { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
}

/**
 * Seeds a database straight into the browser mock: a title, a status, a number, a date and a
 * checkbox, with `count` rows. Returns the ids tests need.
 */
export async function seedDatabase(
  page: Page,
  { name = 'Grant Applications', count = 6 }: { name?: string; count?: number } = {},
): Promise<SeededDatabase> {
  return page.evaluate(
    async ({ name, count }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const store = (window as unknown as { __notebarn_mock_store__: TestStore })
        .__notebarn_mock_store__;
      const workspaceId = 'default-ws';
      const db = await ipc.createDatabase({ workspaceId, name });
      const make = async (n: string, type: string, config?: unknown) =>
        ipc.createProperty({
          databaseId: db.id,
          name: n,
          propertyType: type,
          config: config ? JSON.stringify(config) : null,
        });
      const status = await make('Status', 'status', {
        options: [
          { id: 'draft', name: 'Draft', color: 'gray', group: 'todo' },
          { id: 'submitted', name: 'Submitted', color: 'blue', group: 'in_progress' },
          { id: 'awarded', name: 'Awarded', color: 'green', group: 'done' },
        ],
      });
      const amount = await make('Amount', 'number');
      const deadline = await make('Deadline', 'date');
      const reviewed = await make('Reviewed', 'checkbox');
      const properties = await ipc.listProperties(db.id);
      const title = properties.find((p) => p.name === 'Name')?.id;
      if (!title) throw new Error('The database has no title property');
      const stamp = new Date();
      const month = `${stamp.getFullYear()}-${String(stamp.getMonth() + 1).padStart(2, '0')}`;
      const states = ['draft', 'submitted', 'awarded'];
      const rows = Array.from({ length: count }, (_, i) => ({
        [title]: `Grant ${String(i + 1).padStart(2, '0')}`,
        [status.id]: states[i % 3],
        [amount.id]: (i + 1) * 10_000,
        [deadline.id]: {
          start: `${month}-${String((i % 24) + 3).padStart(2, '0')}`,
          end: null,
          includeTime: false,
          reminderMinutes: null,
        },
        [reviewed.id]: i % 2 === 0,
      }));
      store.databases.seedRows(db.id, rows);
      window.dispatchEvent(
        new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
      );
      return {
        databaseId: db.id,
        properties: {
          title,
          status: status.id,
          amount: amount.id,
          deadline: deadline.id,
          reviewed: reviewed.id,
        },
        options: { draft: 'draft', submitted: 'submitted', awarded: 'awarded' },
      };
    },
    { name, count },
  );
}

/** Opens a seeded database from the sidebar. */
export async function openDatabaseFromSidebar(page: Page, name: string) {
  await page.locator('[data-testid="sidebar-databases"]').getByText(name, { exact: true }).click();
  await expect(page.locator('[data-testid="database-view"]')).toBeVisible();
}

/** Chooses a layout for the active view from the view actions menu. */
export async function switchLayout(page: Page, layout: string) {
  await page.getByRole('button', { name: 'View actions' }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${layout}`) }).click();
  await expect(page.locator('[data-testid="database-view"]')).toHaveAttribute(
    'data-view-type',
    layout.toLowerCase(),
  );
}

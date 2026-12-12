// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  listPages(workspaceId: string): Promise<{ id: string; title: string }[]>;
  listItems(workspaceId: string): Promise<{ title: string }[]>;
  createPage(input: Record<string, unknown>): Promise<{ id: string }>;
  getWorkflowDatabases(workspaceId: string): Promise<{ tasks: { id: string } }>;
  createRow(input: { databaseId: string; values: Record<string, unknown> }): Promise<unknown>;
  queryDatabaseRows(databaseId: string, spec: unknown): Promise<{ rows: { valuesJson: string }[] }>;
}

/** Opens the app as on a brand-new computer: no pages, no papers. */
async function openFresh(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
}

async function openTemplates(page: Page) {
  await page.locator('aside').getByText('Templates', { exact: true }).click();
  await expect(page.getByTestId('template-gallery')).toBeVisible();
}

async function useTemplate(page: Page, name: string) {
  await openTemplates(page);
  await page.getByRole('button', { name: `Use template: ${name}` }).click();
  await expect(page.getByTestId('template-gallery')).toHaveCount(0);
}

test.describe('Template gallery', () => {
  test('lists the six academic templates with a description each', async ({ page }) => {
    await openApp(page);
    await openTemplates(page);
    const cards = page.getByTestId('template-gallery').locator('li[data-template]');
    await expect(cards).toHaveCount(6);
    await expect(cards.locator('h3')).toHaveText([
      'Literature note',
      'Experiment log',
      'Meeting note',
      'Thesis chapter tracker',
      'Reviewer response tracker',
      'Journal club discussion',
    ]);
    const text = ((await page.getByTestId('template-gallery').textContent()) ?? '').toLowerCase();
    expect(text).not.toContain('lorem');
  });

  for (const [name, headings] of [
    [
      'Literature note',
      [
        'Summary',
        'Methodology',
        'Strengths and weaknesses',
        'Critical questions',
        'Linked reference',
      ],
    ],
    [
      'Experiment log',
      ['Hypothesis', 'Setup and apparatus', 'Raw data', 'Observations', 'Artifacts', 'Next steps'],
    ],
    ['Meeting note', ['Attendees', 'Discussion', 'Action items']],
    [
      'Journal club discussion',
      [
        'Paper',
        'Why this paper?',
        "The authors' claims",
        'Method check',
        'Questions for the group',
        'Connections to our work',
        'Takeaways',
      ],
    ],
  ] as [string, string[]][]) {
    test(`the ${name} template makes a page with its sections`, async ({ page }) => {
      await openApp(page);
      await useTemplate(page, name);
      await expect(page.getByPlaceholder('Untitled').first()).toHaveValue(name);
      const editor = page.locator('.ProseMirror');
      for (const heading of headings) {
        await expect(editor.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      }
    });
  }

  test('the Literature note has a strengths and weaknesses table', async ({ page }) => {
    await openApp(page);
    await useTemplate(page, 'Literature note');
    const table = page.locator('.ProseMirror table');
    await expect(table).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Strengths' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Weaknesses' })).toBeVisible();
  });

  test('the Thesis chapter tracker is a database of six chapters with a board by status', async ({
    page,
  }) => {
    await openApp(page);
    await useTemplate(page, 'Thesis chapter tracker');
    const block = page.getByTestId('database-block');
    await expect(block).toBeVisible();
    const table = block.locator('[data-testid="database-table"]');
    for (const chapter of [
      'Introduction',
      'Literature review',
      'Methods',
      'Results',
      'Discussion',
      'Conclusion',
    ]) {
      await expect(table.getByText(chapter, { exact: true })).toBeVisible();
    }
    for (const column of [
      'Chapter',
      'Chapter number',
      'Outline',
      'Target word count',
      'Citations',
      'Draft status',
    ]) {
      await expect(
        block.getByRole('columnheader', { name: new RegExp(column) }).first(),
      ).toBeVisible();
    }
    await block.getByRole('tab', { name: 'By draft status' }).click();
    await expect(block.getByTestId('board-column').first()).toBeVisible();
    await expect(block.getByTestId('board-card')).toHaveCount(6);
  });

  test('the Reviewer response tracker has the columns reviewers need', async ({ page }) => {
    await openApp(page);
    await useTemplate(page, 'Reviewer response tracker');
    const block = page.getByTestId('database-block');
    for (const column of [
      'Reviewer comment',
      'Reviewer',
      'Proposed revision',
      'Manuscript diff',
      'Status',
    ]) {
      await expect(
        block.getByRole('columnheader', { name: new RegExp(column) }).first(),
      ).toBeVisible();
    }
    await expect(block.getByRole('tab', { name: 'By status' })).toBeVisible();
  });
});

test.describe('First run', () => {
  // A brand-new computer: the welcome has not been answered.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('offers sample data, and a person can try it and then clear it without losing their own work', async ({
    page,
  }) => {
    await openFresh(page);
    const welcome = page.getByTestId('welcome-dialog');
    await expect(welcome).toBeVisible();
    for (const heading of [
      'Your work stays on this computer',
      'Backups happen by themselves',
      'AI is your choice',
    ]) {
      await expect(welcome.getByRole('heading', { name: heading })).toBeVisible();
    }
    // It waits for an answer, so it offers no way out that would do nothing.
    await expect(welcome.getByRole('button', { name: 'Close' })).toHaveCount(0);
    await welcome.getByRole('button', { name: 'Try with sample data' }).click();
    await expect(welcome).toHaveCount(0);

    // The walkthrough opens, with the banner above it.
    await expect(page.getByPlaceholder('Untitled').first()).toHaveValue('Welcome to Notebarn');
    await expect(page.locator('.ProseMirror').getByText('This is sample data.')).toBeVisible();
    const banner = page.getByTestId('sample-banner');
    await expect(banner).toBeVisible();

    // Real-looking papers, a project and tasks (one due today).
    const counts = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const { tasks } = await ipc.getWorkflowDatabases(ws.id);
      const rows = await ipc.queryDatabaseRows(tasks.id, { sorts: [], aggregates: [] });
      return {
        papers: (await ipc.listItems(ws.id)).map((i) => i.title),
        pages: (await ipc.listPages(ws.id)).map((p) => p.title),
        tasks: rows.rows.length,
      };
    });
    expect(counts.papers).toHaveLength(6);
    expect(counts.papers).toContain('Attention Is All You Need');
    expect(counts.pages).toEqual(
      expect.arrayContaining([
        'Welcome to Notebarn',
        'Literature note: Attention Is All You Need',
        'Research questions',
      ]),
    );
    expect(counts.tasks).toBe(4);

    // The person adds their own page and task.
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      await ipc.createPage({
        workspaceId: ws.id,
        parentPageId: null,
        title: 'My own page',
        icon: null,
        coverUrl: null,
        position: null,
      });
      const { tasks } = await ipc.getWorkflowDatabases(ws.id);
      await ipc.createRow({
        databaseId: tasks.id,
        values: { [`${tasks.id}:title`]: 'My own task', [`${tasks.id}:status`]: 'todo' },
      });
    });

    // Clearing asks first, and says what goes.
    await banner.getByRole('button', { name: 'Clear sample data' }).click();
    const confirm = page.getByTestId('clear-sample-dialog');
    await expect(confirm).toContainText('6 papers');
    await expect(confirm).toContainText('3 pages');
    await expect(confirm).toContainText('Everything you added yourself stays');
    await confirm.getByRole('button', { name: 'Clear sample data' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(banner).toHaveCount(0);

    const after = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const { tasks } = await ipc.getWorkflowDatabases(ws.id);
      const rows = await ipc.queryDatabaseRows(tasks.id, { sorts: [], aggregates: [] });
      return {
        papers: (await ipc.listItems(ws.id)).length,
        pages: (await ipc.listPages(ws.id)).map((p) => p.title),
        tasks: rows.rows.map((r) => JSON.parse(r.valuesJson)[`${tasks.id}:title`]),
      };
    });
    expect(after.papers).toBe(0);
    expect(after.pages).toEqual(['My own page']);
    expect(after.tasks).toEqual(['My own task']);
    // The tab that showed a removed page moved to the library instead of an error.
    await expect(page.getByText(/not found/i)).toHaveCount(0);
  });

  test('starting empty makes a plain welcome page and no banner', async ({ page }) => {
    await openFresh(page);
    await page.getByTestId('welcome-dialog').getByRole('button', { name: 'Start empty' }).click();
    await expect(page.getByTestId('welcome-dialog')).toHaveCount(0);
    await expect(page.getByPlaceholder('Untitled').first()).toHaveValue('Welcome to Notebarn');
    await expect(page.getByTestId('sample-banner')).toHaveCount(0);
  });

  test('the settings can clear sample data too', async ({ page }) => {
    await openFresh(page);
    await page
      .getByTestId('welcome-dialog')
      .getByRole('button', { name: 'Try with sample data' })
      .click();
    await expect(page.getByTestId('sample-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Hide' }).click();
    await expect(page.getByTestId('sample-banner')).toHaveCount(0);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: /Reminders & capture/ }).click();
    await expect(dialog.getByTestId('sample-data-status')).toContainText('still has');
    await dialog.getByRole('button', { name: 'Clear sample data' }).click();
    await page
      .getByTestId('clear-sample-dialog')
      .getByRole('button', { name: 'Clear sample data' })
      .click();
    await expect(dialog.getByTestId('sample-data-status')).toHaveText(
      'This workspace has no sample data.',
    );
  });
});

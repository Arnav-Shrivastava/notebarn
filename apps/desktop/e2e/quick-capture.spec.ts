// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  createInboxItem(input: { workspaceId: string; body: string; kind?: string }): Promise<unknown>;
  listInboxItems(
    workspaceId: string,
    status: string,
  ): Promise<{ id: string; kind: string; body: string }[]>;
  getWorkflowDatabases(workspaceId: string): Promise<{ tasks: { id: string } }>;
  queryDatabaseRows(databaseId: string, spec: unknown): Promise<{ rows: { valuesJson: string }[] }>;
  listItems(
    workspaceId: string,
    collectionId: null,
    tagId: null,
    search: null,
  ): Promise<{ title: string; itemType: string }[]>;
}

async function capture(page: Page, items: { body: string; kind?: string }[]) {
  await page.evaluate(async (list) => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    const [workspace] = await ipc.listWorkspaces();
    for (const item of list) await ipc.createInboxItem({ workspaceId: workspace.id, ...item });
  }, items);
}

async function openInbox(page: Page) {
  await page.locator('aside').getByText('Inbox', { exact: true }).click();
  await expect(page.getByTestId('inbox-view')).toBeVisible();
}

test.describe('Quick Capture window', () => {
  test('Enter saves a note and the capture is quick', { tag: '@speed' }, async ({ page }) => {
    // Typing takes the person as long as it takes; the budget covers what the app controls:
    // the window being ready, and Enter to saved-and-hidden.
    await page.goto('/?window=quick-capture');
    const box = page.getByLabel('What do you want to capture?');
    await expect(box).toBeFocused();

    const timings: number[] = [];
    for (let i = 0; i < 10; i++) {
      await box.fill(`Check the sampling plan ${i}`);
      await page.keyboard.press('Enter');
      await expect(box).toHaveValue('');
      timings.push(
        await page.evaluate(
          () => (window as unknown as { __notebarn_capture_ms: number }).__notebarn_capture_ms,
        ),
      );
    }
    const sorted = [...timings].sort((a, b) => a - b);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('notebarn:quick-capture-open')));
    const openMs = await page.evaluate(
      () => (window as unknown as { __notebarn_open_ms: number }).__notebarn_open_ms,
    );
    console.log(
      `Quick capture (browser preview): Enter to saved median ${sorted[5].toFixed(1)} ms, worst ${sorted[9].toFixed(1)} ms over 10 captures; shown to ready ${openMs.toFixed(1)} ms`,
    );
    expect(sorted[9]).toBeLessThan(500);
    expect(openMs).toBeLessThan(500);

    const stored = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [workspace] = await ipc.listWorkspaces();
      return (await ipc.listInboxItems(workspace.id, 'new')).map((i) => i.body);
    });
    expect(stored).toHaveLength(10);
    expect(stored).toContain('Check the sampling plan 0');
  });

  test('it guesses links and DOIs, and the type can be changed', async ({ page }) => {
    await page.goto('/?window=quick-capture');
    const box = page.getByLabel('What do you want to capture?');
    const type = page.getByRole('group', { name: 'Capture type' });
    await box.fill('https://example.org/dataset');
    await expect(type.getByRole('radio', { name: 'Link' })).toBeChecked();
    await box.fill('10.1038/nature14539');
    await expect(type.getByRole('radio', { name: 'DOI' })).toBeChecked();
    await box.fill('Email the committee about the deadline');
    await expect(type.getByRole('radio', { name: 'Note' })).toBeChecked();

    await type.getByText('Task', { exact: true }).click();
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('');
    const kinds = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [workspace] = await ipc.listWorkspaces();
      return (await ipc.listInboxItems(workspace.id, 'new')).map((i) => i.kind);
    });
    expect(kinds).toEqual(['task']);
  });

  test('Shift+Enter adds a line, and an empty capture says what to do', async ({ page }) => {
    await page.goto('/?window=quick-capture');
    const box = page.getByLabel('What do you want to capture?');
    await box.fill('first line');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('second line');
    await expect(box).toHaveValue('first line\nsecond line');
    await box.fill('');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Type or paste something to capture.');
  });
});

test.describe('Inbox', () => {
  test('an empty Inbox explains how to capture', async ({ page }) => {
    await openApp(page);
    await openInbox(page);
    await expect(page.getByText('Your Inbox is empty')).toBeVisible();
    await expect(page.getByText(/Shift\+Space/)).toBeVisible();
  });

  test('captures show a count, and each can become a task, a page or a library entry', async ({
    page,
  }) => {
    await openApp(page);
    await capture(page, [
      { body: 'Email the committee about the deadline', kind: 'task' },
      { body: 'Idea: compare the two sampling plans\nCheck variance first.' },
      { body: 'https://example.org/open-dataset' },
    ]);
    await expect(page.getByTestId('inbox-count')).toHaveText('3');
    await openInbox(page);
    const items = page.getByTestId('inbox-item');
    await expect(items).toHaveCount(3);

    // Task
    const taskItem = items.filter({ hasText: 'Email the committee' });
    await taskItem.getByRole('button', { name: 'Make a task' }).click();
    await expect(page.getByRole('status')).toContainText('Made a task');
    await expect(items).toHaveCount(2);
    const taskTitles = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [workspace] = await ipc.listWorkspaces();
      const { tasks } = await ipc.getWorkflowDatabases(workspace.id);
      const result = await ipc.queryDatabaseRows(tasks.id, { sorts: [], aggregates: [] });
      return result.rows.map((r) => JSON.parse(r.valuesJson)[`${tasks.id}:title`]);
    });
    expect(taskTitles).toEqual(['Email the committee about the deadline']);

    // Page
    const noteItem = items.filter({ hasText: 'Idea: compare' });
    await noteItem.getByRole('button', { name: 'Make a page' }).click();
    await expect(page.getByRole('status')).toContainText('Made a page');
    await expect(
      page.locator('aside').getByText('Idea: compare the two sampling plans'),
    ).toBeVisible();

    // Library entry
    const linkItem = items.filter({ hasText: 'open-dataset' });
    await expect(linkItem.getByRole('button', { name: 'Make a task' })).toBeVisible();
    await linkItem.getByRole('button', { name: 'Add to library' }).click();
    await expect(page.getByRole('status')).toContainText('Saved to your library');
    await expect(items).toHaveCount(0);
    await expect(page.getByText('Your Inbox is empty')).toBeVisible();

    await page.getByRole('tab', { name: 'Filed' }).click();
    await expect(items).toHaveCount(3);
    await expect(page.getByText('Made into a task')).toBeVisible();
    await expect(page.getByText('Made into a page')).toBeVisible();
    await expect(page.getByText('Added to your library')).toBeVisible();
    await expect(page.getByTestId('inbox-count')).toHaveCount(0);
  });

  test('an item can be edited, set aside and put back', async ({ page }) => {
    await openApp(page);
    await capture(page, [{ body: 'draft thought' }]);
    await openInbox(page);
    const item = page.getByTestId('inbox-item');

    await item.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Edit captured text').fill('final thought');
    await item.getByRole('button', { name: 'Save changes' }).click();
    await expect(item).toContainText('final thought');

    await item.getByRole('button', { name: 'Set aside' }).click();
    await expect(page.getByText('Your Inbox is empty')).toBeVisible();
    await page.getByRole('tab', { name: 'Set aside' }).click();
    await expect(item).toContainText('final thought');
    await item.getByRole('button', { name: 'Put back' }).click();
    await page.getByRole('tab', { name: 'To file' }).click();
    await expect(item).toContainText('final thought');
  });
});

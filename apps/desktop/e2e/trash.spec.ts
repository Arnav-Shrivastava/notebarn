// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  createPage(input: Record<string, unknown>): Promise<{ id: string }>;
  deletePage(id: string): Promise<void>;
  listPages(
    workspaceId: string,
  ): Promise<{ id: string; title: string; parentPageId: string | null }[]>;
  createItem(input: Record<string, unknown>): Promise<{ reference: { id: string } }>;
  deleteItem(id: string): Promise<void>;
  listItems(workspaceId: string): Promise<{ id: string; title: string }[]>;
  getWorkflowDatabases(workspaceId: string): Promise<{ tasks: { id: string } }>;
  createRow(input: {
    databaseId: string;
    values: Record<string, unknown>;
  }): Promise<{ id: string }>;
  deleteRow(id: string): Promise<void>;
  queryDatabaseRows(databaseId: string, spec: unknown): Promise<{ rows: { id: string }[] }>;
}

async function openTrash(page: Page) {
  await page.locator('aside').getByText('Trash', { exact: true }).click();
  await expect(page.getByTestId('trash-modal')).toBeVisible();
}

/** Makes "Chapter" with two sub-pages, then deletes the chapter (and so its sub-pages). */
async function deletedBranch(page: Page) {
  return page.evaluate(async () => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    const [ws] = await ipc.listWorkspaces();
    const make = (title: string, parentPageId: string | null) =>
      ipc.createPage({
        workspaceId: ws.id,
        parentPageId,
        title,
        icon: null,
        coverUrl: null,
        position: null,
      });
    const parent = await make('Chapter', null);
    const early = await make('Old draft', parent.id);
    await make('Methods', parent.id);
    await make('Results', parent.id);
    await ipc.deletePage(early.id);
    await new Promise((r) => setTimeout(r, 20));
    await ipc.deletePage(parent.id);
    return { parent: parent.id, early: early.id, workspace: ws.id };
  });
}

const titlesOf = (page: Page, workspace: string) =>
  page.evaluate(async (ws) => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    return (await ipc.listPages(ws)).map((p) => p.title).sort();
  }, workspace);

test.describe('Trash', () => {
  test('a deleted branch is one item, and restoring brings back what was deleted with it', async ({
    page,
  }) => {
    await openApp(page);
    const { workspace } = await deletedBranch(page);
    await openTrash(page);
    const modal = page.getByTestId('trash-modal');
    await expect(modal.getByRole('tab', { name: /Pages \(2\)/ })).toBeVisible();
    const items = modal.getByTestId('trash-item');
    await expect(items).toHaveCount(2);
    const chapter = items.filter({ hasText: 'Chapter' });
    await expect(chapter).toContainText('with 2 sub-pages');

    await chapter.getByRole('button', { name: 'Restore' }).click();
    await expect(modal.getByRole('status')).toContainText('Restored "Chapter" and 2 sub-pages');
    // "Old draft" was deleted on its own earlier, so it is still in the Trash.
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText('Old draft');
    const titles = await titlesOf(page, workspace);
    expect(titles).toEqual(expect.arrayContaining(['Chapter', 'Methods', 'Results']));
    expect(titles).not.toContain('Old draft');
  });

  test('deleting for good asks first and can be cancelled', async ({ page }) => {
    await openApp(page);
    await deletedBranch(page);
    await openTrash(page);
    const modal = page.getByTestId('trash-modal');
    const chapter = modal.getByTestId('trash-item').filter({ hasText: 'Chapter' });

    await chapter.getByRole('button', { name: 'Delete forever' }).click();
    const confirm = modal.getByTestId('trash-confirm');
    await expect(confirm).toContainText('Delete "Chapter" and its 2 sub-pages for good?');
    await expect(confirm).toContainText('cannot be undone');
    await confirm.getByRole('button', { name: 'Keep it' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(chapter).toBeVisible();

    await chapter.getByRole('button', { name: 'Delete forever' }).click();
    await modal
      .getByTestId('trash-confirm')
      .getByRole('button', { name: 'Delete forever' })
      .click();
    await expect(modal.getByRole('status')).toContainText('Deleted "Chapter" for good');
    await expect(chapter).toHaveCount(0);
    // The sub-page deleted on its own earlier is still there, waiting.
    await expect(modal.getByTestId('trash-item')).toHaveCount(1);
    await expect(modal.getByTestId('trash-item')).toContainText('Old draft');
  });

  test('references and database rows have their own tabs and can be restored', async ({ page }) => {
    await openApp(page);
    const ids = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const paper = await ipc.createItem({
        workspaceId: ws.id,
        itemType: 'journalArticle',
        title: 'A paper to delete',
        abstractText: null,
        publicationTitle: null,
        date: '2020',
        volume: null,
        issue: null,
        pages: null,
        publisher: null,
        language: null,
        doi: null,
        isbn: null,
        arxivId: null,
        pmid: null,
        url: null,
        citationKey: null,
        extraFields: null,
        status: null,
        creators: null,
        collectionIds: null,
        tags: null,
      });
      const { tasks } = await ipc.getWorkflowDatabases(ws.id);
      const task = await ipc.createRow({
        databaseId: tasks.id,
        values: { [`${tasks.id}:title`]: 'A task to delete' },
      });
      await ipc.deleteItem(paper.reference.id);
      await ipc.deleteRow(task.id);
      return { workspace: ws.id, paper: paper.reference.id };
    });

    await openTrash(page);
    const modal = page.getByTestId('trash-modal');
    await modal.getByRole('tab', { name: /References \(1\)/ }).click();
    await expect(modal.getByTestId('trash-item')).toContainText('A paper to delete');
    await modal.getByRole('button', { name: 'Restore' }).click();
    await expect(modal.getByRole('status')).toContainText(
      'Restored "A paper to delete" to your library',
    );
    const papers = await page.evaluate(async (ws) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      return (await ipc.listItems(ws)).map((i) => i.title);
    }, ids.workspace);
    expect(papers).toContain('A paper to delete');

    await modal.getByRole('tab', { name: /Database rows \(1\)/ }).click();
    await expect(modal.getByTestId('trash-item')).toContainText('A task to delete');
    await expect(modal.getByTestId('trash-item')).toContainText('From Tasks');
    await modal.getByRole('button', { name: 'Restore' }).click();
    await expect(modal.getByRole('status')).toContainText('Restored "A task to delete"');
    await expect(modal.getByRole('tab', { name: /Database rows \(0\)/ })).toBeVisible();
  });

  test('an empty Trash says so, per tab', async ({ page }) => {
    await openApp(page);
    await openTrash(page);
    const modal = page.getByTestId('trash-modal');
    await expect(modal.getByText('No pages in the Trash')).toBeVisible();
    await modal.getByRole('tab', { name: /References/ }).click();
    await expect(modal.getByText('No references in the Trash')).toBeVisible();
    await modal.getByRole('tab', { name: /Database rows/ }).click();
    await expect(modal.getByText('No database rows in the Trash')).toBeVisible();
  });

  test('automatic removal defaults to 30 days, can be changed, and is explained', async ({
    page,
  }) => {
    await openApp(page);
    await deletedBranch(page);
    await openTrash(page);
    const modal = page.getByTestId('trash-modal');
    const select = modal.getByLabel('Delete items for good after');
    await expect(select).toHaveValue('30');
    await expect(modal.getByTestId('trash-item').first()).toContainText('Removed in 30 days');

    await select.selectOption('off');
    await expect(modal.getByRole('status')).toContainText(
      'stay in the Trash until you delete them',
    );
    await expect(modal.getByTestId('trash-item').first()).not.toContainText('Removed in');
    await select.selectOption('60');
    await expect(modal.getByRole('status')).toContainText('60 days after you delete them');

    // The choice is remembered.
    await page.keyboard.press('Escape');
    await openTrash(page);
    await expect(
      page.getByTestId('trash-modal').getByLabel('Delete items for good after'),
    ).toHaveValue('60');
  });
});

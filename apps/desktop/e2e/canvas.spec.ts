// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';
import { openPageFromSidebar } from './helpers/editor';

const HOME = 'Welcome to Notebarn';

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  createCanvas(input: Record<string, unknown>): Promise<{ id: string; name: string }>;
  listCanvases(workspaceId: string): Promise<{ id: string; name: string; orderKey: string }[]>;
  createCanvasItems(input: Record<string, unknown>): Promise<{ id: string }[]>;
  createCanvasConnectors(input: Record<string, unknown>): Promise<{ id: string }[]>;
  updateCanvas(id: string, input: Record<string, unknown>): Promise<unknown>;
  listCanvasContents(id: string): Promise<unknown>;
}

const sidebarCanvases = (page: Page) => page.getByTestId('sidebar-canvases');

async function createCanvasFromSidebar(page: Page) {
  await page.getByRole('button', { name: 'New canvas' }).click();
  await expect(page.getByTestId('canvas-view')).toBeVisible();
}

async function canvasActions(page: Page, name: string) {
  await sidebarCanvases(page)
    .getByRole('button', { name: `Canvas actions: ${name}` })
    .click();
}

test.describe('Canvases in the shell', () => {
  test('a new canvas opens in a tab with an empty state, and can be renamed from the sidebar', async ({
    page,
  }) => {
    await openApp(page);
    await expect(sidebarCanvases(page)).toContainText('No canvases yet');
    await createCanvasFromSidebar(page);
    await expect(page.getByTestId('canvas-empty')).toContainText('This canvas is empty.');
    await expect(page.getByTestId('canvas-empty')).toContainText('Add a card to start.');
    const row = sidebarCanvases(page).getByTestId('canvas-item');
    await expect(row).toHaveText(/Untitled canvas/);
    await expect(row).toHaveAttribute('aria-selected', 'true');

    // Rename from the keyboard-reachable actions menu.
    await canvasActions(page, 'Untitled canvas');
    await page.getByRole('menuitem', { name: 'Rename canvas' }).click();
    const input = page.getByRole('textbox', { name: 'Canvas name' });
    await input.fill('Literature map');
    await input.press('Enter');
    await expect(row).toHaveText(/Literature map/);
    // The open tab follows the new name.
    await expect(page.getByRole('tablist', { name: 'Open tabs' })).toContainText('Literature map');
  });

  test('canvases are reordered, duplicated and opened from the command palette', async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      await ipc.createCanvas({ workspaceId: ws.id, name: 'First' });
      await ipc.createCanvas({ workspaceId: ws.id, name: 'Second' });
    });
    const rows = sidebarCanvases(page).getByTestId('canvas-item');
    await expect(rows).toHaveText([/First/, /Second/]);

    await canvasActions(page, 'Second');
    await page.getByRole('menuitem', { name: 'Move up' }).click();
    await expect(rows).toHaveText([/Second/, /First/]);

    await canvasActions(page, 'First');
    await page.getByRole('menuitem', { name: 'Duplicate canvas' }).click();
    await expect(rows).toHaveText([/Second/, /First/, /First \(copy\)/]);

    await page.keyboard.press('Control+k');
    await page.keyboard.type('Open canvas');
    await page.getByRole('option', { name: 'Open canvas: Second' }).click();
    await expect(page.getByTestId('canvas-view')).toHaveAttribute('aria-label', 'Second');

    await page.keyboard.press('Control+k');
    await page.keyboard.type('New canvas');
    await page.getByRole('option', { name: 'New canvas', exact: true }).click();
    await expect(rows).toHaveCount(4);
  });

  test('a deleted canvas goes to the Trash with its items, can be restored, and is purged only after confirming', async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const canvas = await ipc.createCanvas({ workspaceId: ws.id, name: 'Board' });
      const card = (x: number) => ({ itemType: 'card', x, y: 0, width: 200, height: 100 });
      const items = await ipc.createCanvasItems({
        workspaceId: ws.id,
        canvasId: canvas.id,
        items: [card(0), card(300), card(600)],
      });
      await ipc.createCanvasConnectors({
        workspaceId: ws.id,
        canvasId: canvas.id,
        connectors: [{ fromItemId: items[0]?.id, toItemId: items[1]?.id }],
      });
    });
    const row = sidebarCanvases(page).getByTestId('canvas-item');
    await row.click();
    await expect(page.getByTestId('canvas-view')).toBeVisible();

    await canvasActions(page, 'Board');
    await page.getByRole('menuitem', { name: 'Move canvas to Trash' }).click();
    await expect(page.getByText('Moved "Board" to the Trash.', { exact: true })).toBeVisible();
    await expect(row).toHaveCount(0);
    // The open tab says where it went instead of showing a stale canvas.
    await expect(page.getByTestId('canvas-unavailable')).toContainText('Trash');

    await page.locator('aside').getByText('Trash', { exact: true }).click();
    const modal = page.getByTestId('trash-modal');
    await modal.getByRole('tab', { name: /Canvases \(1\)/ }).click();
    const item = modal.getByTestId('trash-item').filter({ hasText: 'Board' });
    await expect(item).toContainText('3 items');

    await item.getByRole('button', { name: 'Restore' }).click();
    await expect(modal.getByRole('status')).toContainText('Restored "Board" with its items.');
    await page.keyboard.press('Escape');
    await expect(row).toHaveText(/Board/);
    await expect(page.getByTestId('canvas-view')).toBeVisible();
    await expect(page.getByTestId('canvas-card')).toHaveCount(3);

    // Delete for good: asks first.
    await canvasActions(page, 'Board');
    await page.getByRole('menuitem', { name: 'Move canvas to Trash' }).click();
    await page.locator('aside').getByText('Trash', { exact: true }).click();
    await modal.getByRole('tab', { name: /Canvases/ }).click();
    await modal.getByTestId('trash-item').getByRole('button', { name: 'Delete forever' }).click();
    const confirm = modal.getByTestId('trash-confirm');
    await expect(confirm).toContainText('Delete "Board" and its 3 items for good?');
    await confirm.getByRole('button', { name: 'Keep it' }).click();
    await expect(modal.getByTestId('trash-item')).toHaveCount(1);
    await modal.getByTestId('trash-item').getByRole('button', { name: 'Delete forever' }).click();
    await confirm.getByRole('button', { name: 'Delete forever' }).click();
    await expect(modal.getByRole('status')).toContainText('Deleted "Board" for good');
    await expect(modal.getByTestId('trash-item')).toHaveCount(0);
  });

  test('the undo toast brings a deleted canvas back', async ({ page }) => {
    await openApp(page);
    await createCanvasFromSidebar(page);
    await canvasActions(page, 'Untitled canvas');
    await page.getByRole('menuitem', { name: 'Move canvas to Trash' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(sidebarCanvases(page).getByTestId('canvas-item')).toHaveText(/Untitled canvas/);
  });

  test('[[ links a canvas, shows its live name and opens it; a deleted canvas shows as a broken link', async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      await ipc.createCanvas({ workspaceId: ws.id, name: 'Argument map' });
    });
    await openPageFromSidebar(page, HOME);
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('See [[Argument');
    const menu = page.locator('[data-testid="wikilink-menu"]');
    const option = menu.locator('[data-testid="mention-item"]', { hasText: 'Argument map' });
    await expect(option).toBeVisible();
    await option.click();

    const link = page.locator('[data-testid="wikilink"][data-target-type="canvas"]');
    await expect(link).toHaveCount(1);
    await expect(link.locator('[data-testid="wikilink-text"]')).toHaveText('Argument map');
    await expect(link).toHaveAttribute('data-broken', 'false');

    // Renaming the canvas updates the link.
    await canvasActions(page, 'Argument map');
    await page.getByRole('menuitem', { name: 'Rename canvas' }).click();
    const input = page.getByRole('textbox', { name: 'Canvas name' });
    await input.fill('Argument map v2');
    await input.press('Enter');
    await expect(link.locator('[data-testid="wikilink-text"]')).toHaveText('Argument map v2');

    // Following the link opens the canvas.
    await link.click();
    await expect(page.getByTestId('canvas-view')).toHaveAttribute('aria-label', 'Argument map v2');

    // A deleted canvas leaves the existing tombstone and repair card on the link.
    await page.getByRole('button', { name: 'Back' }).click();
    await canvasActions(page, 'Argument map v2');
    await page.getByRole('menuitem', { name: 'Move canvas to Trash' }).click();
    await expect(link).toHaveAttribute('data-broken', 'true');
    await link.click();
    await expect(page.getByTestId('broken-link-card')).toContainText('This canvas was deleted');
  });

  test('reopening a canvas shows exactly what was stored', async ({ page }) => {
    await openApp(page);
    const { id, before } = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const canvas = await ipc.createCanvas({ workspaceId: ws.id, name: 'Exact' });
      await ipc.createCanvasItems({
        workspaceId: ws.id,
        canvasId: canvas.id,
        items: [
          { itemType: 'section', x: -12.75, y: 0.3, width: 640.5, height: 400, orderKey: 'a0' },
          {
            itemType: 'card',
            x: 1e-7,
            y: 33.333,
            width: 240.25,
            height: 119.5,
            orderKey: 'a1',
            groupId: 'g',
            isLocked: true,
          },
        ],
      });
      await ipc.updateCanvas(canvas.id, { viewport: '{"x":-40.5,"y":12,"zoom":0.75}' });
      return { id: canvas.id, before: await ipc.listCanvasContents(canvas.id) };
    });
    await sidebarCanvases(page).getByTestId('canvas-item').click();
    await expect(page.getByTestId('canvas-card')).toHaveCount(2);
    // Leave the canvas and come back to it.
    await openPageFromSidebar(page, HOME);
    await expect(page.getByTestId('canvas-view')).toHaveCount(0);
    await sidebarCanvases(page).getByTestId('canvas-item').click();
    await expect(page.getByTestId('canvas-card')).toHaveCount(2);
    const after = await page.evaluate(async (canvasId) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      return ipc.listCanvasContents(canvasId);
    }, id);
    expect(after).toEqual(before);
  });
});

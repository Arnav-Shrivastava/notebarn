// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { card, openCanvasWith, surface } from './helpers/canvas';
import { openApp } from './helpers/database';
import { openEditor } from './helpers/editor';

/** The app without a mouse: every stop of the Tab key can be seen, and the main tasks work. */

const sidebarItem = (page: Page, name: string) =>
  page.locator('aside [role="treeitem"]').filter({ hasText: name }).first();

/**
 * Presses Tab up to `stops` times and returns the stops a sighted keyboard user would lose: no
 * outline, no ring and no caret, or nothing visible at all.
 */
async function lostStops(page: Page, stops: number): Promise<string[]> {
  const lost = new Set<string>();
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const problem = await page.evaluate(async () => {
      // A control that fades in with focus is read once it has arrived.
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished),
      );
      const element = document.activeElement as HTMLElement | null;
      if (!element || element === document.body) return null;
      const html = element.outerHTML.replace(/ class="[^"]*"/g, '').slice(0, 220);
      const style = getComputedStyle(element);
      let opacity = 1;
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      const box = element.getBoundingClientRect();
      if (opacity < 0.1 || box.width === 0 || box.height === 0) return `invisible: ${html}`;
      const caret = element.matches('input, textarea, [contenteditable="true"]');
      const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 1;
      const ring = style.boxShadow !== 'none';
      // These show which of their own items is current.
      const container = element.matches('[role="dialog"], [role="menu"], [role="listbox"]');
      return caret || outline || ring || container ? null : `no focus mark: ${html}`;
    });
    if (problem) lost.add(problem);
  }
  return [...lost];
}

test.describe('Keyboard only', () => {
  test('every Tab stop is visible in the editor, library and canvas', async ({ page }) => {
    test.setTimeout(180_000);
    await openApp(page);
    expect(await lostStops(page, 40), 'start page').toEqual([]);

    await sidebarItem(page, 'Library').click();
    await expect(page.getByRole('grid', { name: 'Library references database' })).toBeVisible();
    expect(await lostStops(page, 60), 'library').toEqual([]);

    await openCanvasWith(page, [card(0, 0), card(320, 0)]);
    expect(await lostStops(page, 50), 'canvas').toEqual([]);
  });

  test('every Tab stop is visible in each settings tab', async ({ page }) => {
    test.setTimeout(180_000);
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).press('Enter');
    const tabs = page.getByRole('dialog').getByRole('tab');
    const count = await tabs.count();
    expect(count).toBeGreaterThanOrEqual(10);
    await tabs.first().focus();
    for (let i = 0; i < count; i++) {
      // Arrow keys move between the tabs of a tab list, and choose as they go.
      if (i > 0) {
        await tabs.nth(i - 1).focus();
        await page.keyboard.press('ArrowRight');
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
      }
      const name = await tabs.nth(i).innerText();
      expect(await lostStops(page, 25), `settings: ${name}`).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('library: choose a view and a collection, then open and close a paper', async ({ page }) => {
    await openApp(page);
    await sidebarItem(page, 'Library').press('Enter');
    const grid = page.getByRole('grid', { name: 'Library references database' });
    await expect(grid).toBeVisible();
    const side = page.getByRole('region', { name: 'Library collections and tags navigation' });

    await side.getByRole('button', { name: /Unfiled/ }).press('Enter');
    await side.getByRole('button', { name: /All Items/ }).press(' ');

    const collections = side.getByRole('tree', { name: 'Collections' }).getByRole('treeitem');
    const parent = collections.first();
    await parent.focus();
    await page.keyboard.press('Enter');
    await expect(parent).toHaveAttribute('aria-selected', 'true');
    const before = await collections.count();
    const open = (await parent.getAttribute('aria-expanded')) === 'true';
    await page.keyboard.press(open ? 'ArrowLeft' : 'ArrowRight');
    await expect(collections).not.toHaveCount(before);
    await page.keyboard.press(open ? 'ArrowRight' : 'ArrowLeft');
    await expect(collections).toHaveCount(before);
    // The collection's own menu is reachable, and its entries answer to the arrow keys.
    await page.keyboard.press('Shift+F10');
    const entries = page.getByRole('menuitem');
    await expect(entries.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(entries.nth(1)).toBeFocused();
    await page.keyboard.press('Escape');

    await side.getByRole('button', { name: /All Items/ }).press('Enter');
    await grid.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+Enter');
    await expect(page.locator('[aria-label="Item detail"]')).toBeVisible();
  });

  test('tabs: move with the arrows and close with Delete', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'New tab' }).press('Enter');
    const tabs = page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await page.locator('[role="tablist"] [aria-selected="true"]').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Delete');
    await expect(tabs).toHaveCount(1);
  });

  test('editor: the block menu says which block is selected', async ({ page }) => {
    const editor = await openEditor(page);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const menu = page.getByRole('listbox', { name: 'Blocks' });
    await expect(menu).toBeVisible();
    const selected = async () =>
      page.locator(`[id="${await editor.getAttribute('aria-activedescendant')}"]`);
    await expect(await selected()).toHaveAttribute('aria-selected', 'true');
    const first = await editor.getAttribute('aria-activedescendant');
    await page.keyboard.press('ArrowDown');
    await expect(editor).not.toHaveAttribute('aria-activedescendant', first ?? '');
    await expect(await selected()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(editor).not.toHaveAttribute('aria-activedescendant', /./);
  });

  test('canvas: the toolbar and the cards work from the keyboard', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0, 'First'), card(320, 0, 'Second')]);
    const toolbar = page.getByRole('toolbar', { name: 'Create and select' });
    const connector = toolbar.getByTestId('canvas-tool-connector');
    await connector.press('Enter');
    await expect(connector).toHaveAttribute('aria-pressed', 'true');
    await toolbar.getByTestId('canvas-tool-shape').press('Enter');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toolbar.getByTestId('canvas-tool-shape')).toBeFocused();
    await surface(page).focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('toolbar', { name: /selection/i })).toBeVisible();
  });

  test('searching from the palette keeps the words and starts in the box', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.type('new page');
    await expect(page.getByRole('option').first()).toContainText('Search everything');
    await page.keyboard.press('Enter');
    const box = page.getByPlaceholder(/Search across references/);
    await expect(box).toHaveValue('new page');
    await expect(box).toBeFocused();
  });

  test('a new page starts in its title, and Enter moves on to the text', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Control+n');
    const title = page.getByPlaceholder('Untitled').last();
    await expect(title).toBeFocused();
    await page.keyboard.type('Named from the keyboard');
    // The title box grows with its words and never has a scrollbar of its own.
    await expect(title).toHaveCSS('overflow-y', 'hidden');
    const oneLine = (await title.boundingBox())?.height ?? 0;
    await title.fill('A much longer name, '.repeat(8));
    await expect
      .poll(async () => (await title.boundingBox())?.height ?? 0)
      .toBeGreaterThan(oneLine * 1.5);
    await page.keyboard.press('Enter');
    await expect(page.locator('.ProseMirror').last()).toBeFocused();
    // Settings opens from inside the text too, and closing it comes back.
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.ProseMirror').last()).toBeFocused();
    // And from inside the text, the same keys make the next one.
    await page.keyboard.press('Control+n');
    await expect(title).toBeFocused();
    await expect(title).toHaveValue('');
  });

  test('closing a dialog puts the keyboard back where it was', async ({ page }) => {
    await openApp(page);
    const settings = page.getByRole('button', { name: 'Settings', exact: true }).first();
    await settings.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(settings).toBeFocused();
    // The command palette is a dialog too.
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
  });
});

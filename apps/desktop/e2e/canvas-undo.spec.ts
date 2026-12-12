// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import {
  card,
  dragBetween,
  dragCard,
  fullState,
  geometry,
  live,
  openCanvasFromSidebar,
  openCanvasWith,
  positions,
  redoDepth,
  selectCard,
  selectionOf,
  storedConnectors,
  storedItems,
  surface,
  type TestEdits,
  undoDepth,
  waitForWrites,
  worldToPage,
} from './helpers/canvas';
import { openApp } from './helpers/database';

/**
 * Undo and redo on the canvas (prompt 4.3, R1). Written before the implementation: the Phase 3
 * lesson is that page undo did nothing for four stages because no test pressed Ctrl+Z.
 */
test.describe('Canvas undo and redo', () => {
  test('Ctrl+Z puts a dragged card back and Ctrl+Shift+Z moves it again', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(400, 0)]);
    const start = await positions(page, canvasId);

    await dragCard(page, ids[0] as string, 120, 80);
    await expect.poll(() => positions(page, canvasId)).not.toEqual(start);
    const moved = await positions(page, canvasId);

    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => positions(page, canvasId)).toEqual(start);
    await expect(live(page)).toContainText('Undid');

    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => positions(page, canvasId)).toEqual(moved);
    await expect(live(page)).toContainText('Redid');

    // Ctrl+Y redoes too (Windows habit): undo once more, then redo with it.
    await page.keyboard.press('Control+z');
    await expect.poll(() => positions(page, canvasId)).toEqual(start);
    await page.keyboard.press('Control+y');
    await expect.poll(() => positions(page, canvasId)).toEqual(moved);
  });

  test('Ctrl+Z is never silent: with nothing to undo it says so', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0)]);
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect(live(page)).toContainText('Nothing to undo');
    await page.keyboard.press('Control+Shift+z');
    await expect(live(page)).toContainText('Nothing to redo');
  });

  test('a delete is undone with Ctrl+Z and the card comes back where it was', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(400, 0)]);
    const start = await storedItems(page, canvasId);

    await selectCard(page, ids[0] as string);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);

    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(2);
    const after = await storedItems(page, canvasId);
    for (const before of start) {
      const now = after.find((i) => i.id === before.id);
      expect(now, `card ${before.id} is back`).toBeDefined();
      expect([now?.x, now?.y, now?.width, now?.height, now?.orderKey]).toEqual([
        before.x,
        before.y,
        before.width,
        before.height,
        before.orderKey,
      ]);
    }
  });

  test('a connector created by the keyboard is undone and redone', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(400, 0)]);
    await selectCard(page, ids[0] as string);
    await page.keyboard.press('k');
    await page.getByRole('dialog', { name: 'Connect to' }).waitFor();
    await page.keyboard.type('Card at 400');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);

    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(0);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);
  });

  test('text typed in a card is undone in that card, not on the canvas stack', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0, 'First'), card(400, 0)]);
    const start = await geometry(page, canvasId);
    await dragCard(page, ids[1] as string, 0, 150);
    await expect.poll(() => geometry(page, canvasId)).not.toEqual(start);
    const moved = await geometry(page, canvasId);

    // Edit the first card.
    await page.locator(`[data-item-id="${ids[0]}"]`).dblclick();
    const editor = page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' and more');
    await expect(editor).toContainText('First and more');

    // With the editor focused, Ctrl+Z is the card's undo: the text goes, the layout stays.
    await page.keyboard.press('Control+z');
    await expect(editor).not.toContainText('and more');
    expect(await geometry(page, canvasId)).toEqual(moved);

    // Leaving the editor sends Ctrl+Z back to the canvas, which undoes the drag.
    await page.keyboard.press('Escape');
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => geometry(page, canvasId)).toEqual(start);
  });

  test('undo in one canvas never changes another', async ({ page }) => {
    await openApp(page);
    const a = await openCanvasWith(page, [card(0, 0)], { name: 'Canvas A' });
    await dragCard(page, a.ids[0] as string, 100, 100);
    await expect.poll(() => positions(page, a.canvasId)).not.toEqual([[0, 0]]);
    const moved = await positions(page, a.canvasId);

    const b = await openCanvasWith(page, [card(0, 0)], { name: 'Canvas B' });
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect(live(page)).toContainText('Nothing to undo');
    expect(await positions(page, a.canvasId)).toEqual(moved);
    expect(await positions(page, b.canvasId)).toEqual([[0, 0]]);

    // Back on A, its own step is still there.
    await openCanvasFromSidebar(page, 'Canvas A');
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => positions(page, a.canvasId)).toEqual([[0, 0]]);
  });

  test('a scripted sequence of 20 mixed steps undoes to the exact start and redoes to the exact end', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Alpha'), card(300, 0, 'Beta'), card(600, 0, 'Gamma'), card(0, 300, 'Delta')],
      { name: 'Sequence' },
    );
    const [a, b, c, d] = ids as [string, string, string, string];
    const settle = () => waitForWrites(page);
    const startAll = await fullState(page, canvasId, { withText: true });
    const startNoText = await fullState(page, canvasId);

    // The text edits: one in Alpha now and one in Gamma later, each on that card's own history.
    const editText = async (id: string, added: string) => {
      await page.locator(`[data-item-id="${id}"]`).dblclick();
      const editor = page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]');
      await editor.click();
      await page.keyboard.press('End');
      await page.keyboard.type(added);
      await page.keyboard.press('Escape');
      await surface(page).focus();
    };
    const marquee = async (x1: number, y1: number, x2: number, y2: number) =>
      dragBetween(page, await worldToPage(page, x1, y1), await worldToPage(page, x2, y2));

    // 1 move, 2 resize, 3 group (with a text edit between)
    await dragCard(page, a, 60, 40);
    await settle();
    await editText(a, ' one');
    await settle();
    const se = await (async () => {
      await selectCard(page, b);
      return (await page.getByTestId('canvas-handle-se').boundingBox()) as {
        x: number;
        y: number;
        width: number;
        height: number;
      };
    })();
    await dragBetween(
      page,
      { x: se.x + se.width / 2, y: se.y + se.height / 2 },
      { x: se.x + se.width / 2 + 80, y: se.y + se.height / 2 + 40 },
    );
    await settle();
    await surface(page).focus();
    await marquee(-20, -20, 560, 200);
    await page.keyboard.press('Control+g');
    await settle();
    // 4 lock D
    await selectCard(page, d);
    await page.keyboard.press('Control+Shift+l');
    await settle();
    // 5 paste a copy of C, 6 delete it
    await selectCard(page, c);
    await page.keyboard.press('Control+c');
    const at = await worldToPage(page, 700, 450);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.press('Control+v');
    await settle();
    await page.keyboard.press('Delete');
    await settle();
    // 7 connect Alpha to Gamma, 8 reroute it to Delta, 9 label it
    await selectCard(page, a);
    await page.keyboard.press('k');
    await page.getByRole('dialog', { name: 'Connect to' }).waitFor();
    await page.keyboard.type('Gamma');
    await page.keyboard.press('Enter');
    await settle();
    const link = (await storedConnectors(page, canvasId))[0];
    expect(link).toBeDefined();
    await page.evaluate(
      async ([linkId, to]) => {
        const e = (window as unknown as { __notebarn_canvas_edits: TestEdits })
          .__notebarn_canvas_edits;
        await e.reroute(linkId as string, 'to', to as string, 'left');
        await e.labelConnector(linkId as string, 'supports');
      },
      [link?.id, d],
    );
    await settle();
    // 10 reorder Gamma to the front, then edit its text
    await selectCard(page, c);
    await page.keyboard.press('Shift+]');
    await settle();
    await editText(c, ' two');
    await settle();
    // 11 ungroup, 12 unlock D
    await selectCard(page, a);
    await page.keyboard.press('Control+Shift+g');
    await settle();
    await selectCard(page, d);
    await page.keyboard.press('Control+Shift+l');
    await settle();
    // 13 duplicate Gamma, 14 nudge the copy
    await selectCard(page, c);
    await page.keyboard.press('Control+d');
    await settle();
    await page.keyboard.press('Control+ArrowRight');
    await settle();
    // 15 align everything to the top edge
    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await page.getByTestId('canvas-arrange').click();
    await page.getByTestId('canvas-align-top').click();
    await settle();
    // 16 delete the connector
    await page.evaluate(async (linkId) => {
      await (
        window as unknown as { __notebarn_canvas_edits: TestEdits }
      ).__notebarn_canvas_edits.deleteConnector(linkId as string);
    }, link?.id);
    await settle();
    // 17 a sticky note, 18 resized by keys
    await surface(page).focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('s');
    const spot = await worldToPage(page, 500, 430);
    await page.mouse.click(spot.x, spot.y);
    await settle();
    // A new sticky has the cursor in it: leave it, keeping the sticky selected.
    await expect(
      page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]'),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await surface(page).focus();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await settle();
    // 19 group Gamma and its copy, 20 delete the group
    await page.keyboard.press('Escape');
    const copy = (await storedItems(page, canvasId)).find(
      (i) => i.textPreview?.includes('Gamma') && i.id !== c,
    );
    expect(copy).toBeDefined();
    // After the align the row is level; a marquee round Gamma and its copy takes just those two.
    await marquee(590, -40, 900, 60);
    expect((await selectionOf(page)).sort()).toEqual([c, copy?.id as string].sort());
    await page.keyboard.press('Control+g');
    await expect(live(page)).toContainText('Grouped 2 items');
    await settle();
    await page.keyboard.press('Delete');
    await expect(live(page)).toContainText('Deleted 2 items');
    await settle();

    await expect.poll(() => undoDepth(page)).toBe(20);
    const endNoText = await fullState(page, canvasId);
    expect(endNoText).not.toEqual(startNoText);

    // Undo all twenty with the keyboard: the canvas is as it started, every stored field.
    await surface(page).focus();
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Control+z');
      await expect.poll(() => undoDepth(page)).toBe(19 - i);
    }
    expect(await fullState(page, canvasId)).toEqual(startNoText);
    await page.keyboard.press('Control+z');
    await expect(live(page)).toContainText('Nothing to undo');

    // The two text edits are undone in their own cards, which finishes the return to the start.
    for (const id of [a, c]) {
      await page.locator(`[data-item-id="${id}"]`).dblclick();
      await page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]').click();
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Escape');
      await surface(page).focus();
    }
    await expect
      .poll(async () => await fullState(page, canvasId, { withText: true }))
      .toEqual(startAll);

    // Redo all twenty: the canvas is as it ended.
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Control+Shift+z');
      await expect.poll(() => redoDepth(page)).toBe(19 - i);
    }
    expect(await fullState(page, canvasId)).toEqual(endNoText);
    await page.keyboard.press('Control+Shift+z');
    await expect(live(page)).toContainText('Nothing to redo');
  });
});

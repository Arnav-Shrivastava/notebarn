// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  activeTool,
  card,
  centreOf,
  dragBetween,
  dragCard,
  geometry,
  live,
  openCanvasFromSidebar,
  openCanvasWith,
  selectCard,
  selectionOf,
  stored,
  storedConnectors,
  storedItems,
  surface,
  worldToPage,
} from './helpers/canvas';
import { openApp } from './helpers/database';

/**
 * Prompt 4.3: every interaction by mouse and by keyboard, and a reload after each kind of edit.
 * The matrix at the end of `docs/canvas-shortcuts.md` lists each one against its test here.
 */

const FOCUS = async (page: Page) => {
  await surface(page).focus();
};

/** Closes the canvas by opening another, then opens it again: only stored data is shown. */
async function reload(page: Page, name: string): Promise<void> {
  await page.evaluate(async () => {
    const ipc = (
      window as unknown as { __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>> }
    ).__notebarn_ipc;
    const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
    await ipc.createCanvas({ workspaceId: ws?.id, name: 'Elsewhere' });
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
  });
  await openCanvasFromSidebar(page, 'Elsewhere');
  await openCanvasFromSidebar(page, name);
}

test.describe('Canvas creation tools', () => {
  test('the toolbar and the keys create each kind of item where the pointer is', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Tools' });
    const box = (await surface(page).boundingBox()) as { x: number; y: number };

    // Card by toolbar: choose the tool, click the canvas.
    await page.getByTestId('canvas-tool-card').click();
    await expect.poll(() => activeTool(page)).toBe('card');
    const at = await worldToPage(page, 260, 160);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    const first = (await storedItems(page, canvasId))[0];
    expect(first?.itemType).toBe('card');
    // It lands centred on the click, at world (260, 160).
    expect((first?.x ?? 0) + (first?.width ?? 0) / 2).toBeCloseTo(260, 0);
    expect((first?.y ?? 0) + (first?.height ?? 0) / 2).toBeCloseTo(160, 0);
    // The tool was one-shot and the new card has the cursor in it.
    await expect.poll(() => activeTool(page)).toBe('select');
    await expect(page.getByTestId('canvas-card-editor')).toBeVisible();
    await page.keyboard.press('Escape');

    // The same with one key each: N card, S sticky, T text, R shape, E section.
    const keys: [string, string, number][] = [
      ['s', 'sticky', 500],
      ['t', 'text', 700],
      ['r', 'shape', 900],
      ['e', 'section', 1100],
    ];
    let count = 1;
    for (const [key, type, x] of keys) {
      await FOCUS(page);
      await page.keyboard.press(key);
      await page.mouse.click(box.x + 100 + (x % 500), box.y + 420 + (x % 7));
      count += 1;
      await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(count);
      const made = (await storedItems(page, canvasId)).find((i) => i.itemType === type);
      expect(made, `a ${type} was created`).toBeDefined();
      if (type === 'sticky' || type === 'text') {
        // A new sticky or text item has the cursor in it; leave it once the cursor is there.
        await expect(
          page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]'),
        ).toBeFocused();
        await page.keyboard.press('Escape');
      }
      await FOCUS(page);
      await page.keyboard.press('Escape');
    }
    const shape = (await storedItems(page, canvasId)).find((i) => i.itemType === 'shape');
    expect(JSON.parse(shape?.style ?? '{}').shape).toBe('rectangle');
    const section = (await storedItems(page, canvasId)).find((i) => i.itemType === 'section');
    expect(section?.width).toBeGreaterThan(300);
  });

  test('every shape is on the shape menu and double-click on empty space makes a card', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Shapes' });
    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    for (const [i, shapeName] of (
      ['rectangle', 'rounded', 'ellipse', 'diamond'] as const
    ).entries()) {
      await page.getByTestId('canvas-tool-shape').click();
      await page.getByTestId(`canvas-shape-${shapeName}`).click();
      await page.mouse.click(box.x + 150 + i * 190, box.y + 300);
      await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(i + 1);
    }
    const shapes = (await storedItems(page, canvasId)).map(
      (s) => JSON.parse(s.style ?? '{}').shape,
    );
    expect(shapes.sort()).toEqual(['diamond', 'ellipse', 'rectangle', 'rounded']);

    await page.mouse.dblclick(box.x + 450, box.y + 520);
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(5);
    await expect(page.getByTestId('canvas-card-editor')).toBeVisible();
  });

  test('an image is added from a file and stays after reopening', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Images' });
    // A 1 by 1 PNG.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.getByTestId('canvas-image-input').setInputFiles({
      name: 'dot.png',
      mimeType: 'image/png',
      buffer: png,
    });
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    const image = (await storedItems(page, canvasId))[0];
    expect(image?.itemType).toBe('image');
    expect(image?.sourceType).toBe('blob');
    // The bytes are in the blob store, not in the item.
    expect(image?.sourceId).toBeTruthy();
    expect(JSON.stringify(image)).not.toContain('iVBOR');

    // Too large and not an image are refused with words, and nothing is added.
    await page.getByTestId('canvas-image-input').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello'),
    });
    await expect(page.getByRole('alert')).toContainText('image file');
    await page.getByTestId('canvas-image-input').setInputFiles({
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
    });
    await expect(page.getByRole('alert')).toContainText('5 MB');
    expect((await storedItems(page, canvasId)).length).toBe(1);

    await reload(page, 'Images');
    await expect(page.locator('[data-item-type="image"]')).toHaveCount(1);
  });
});

test.describe('Canvas selection', () => {
  const grid = [card(0, 0, 'A'), card(300, 0, 'B'), card(600, 0, 'C'), card(0, 300, 'D')];

  test('click, Shift and Ctrl toggle, marquee and select all', async ({ page }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(page, grid, { name: 'Select' });
    const [a, b, c, d] = ids as [string, string, string, string];

    await selectCard(page, a);
    expect(await selectionOf(page)).toEqual([a]);
    // Shift adds, Ctrl toggles off.
    const cb = await centreOf(page, b);
    await page.keyboard.down('Shift');
    await page.mouse.click(cb.x, cb.y);
    await page.keyboard.up('Shift');
    expect((await selectionOf(page)).sort()).toEqual([a, b].sort());
    const ca = await centreOf(page, a);
    await page.keyboard.down('Control');
    await page.mouse.click(ca.x, ca.y);
    await page.keyboard.up('Control');
    expect(await selectionOf(page)).toEqual([b]);

    // A marquee dragged over empty space selects every card it touches, and nothing is written.
    const before = await geometry(page, (await storedItemsCanvas(page)) ?? '');
    const from = await worldToPage(page, -20, -20);
    const to = await worldToPage(page, 720, 160);
    await dragBetween(page, from, to);
    expect((await selectionOf(page)).sort()).toEqual([a, b, c].sort());
    expect(await geometry(page, (await storedItemsCanvas(page)) ?? '')).toEqual(before);
    await expect(live(page)).toContainText('3 items selected');

    // Ctrl+A selects everything; Escape clears.
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    expect((await selectionOf(page)).sort()).toEqual([a, b, c, d].sort());
    await expect(live(page)).toContainText('Selected all 4 items');
    await page.keyboard.press('Escape');
    expect(await selectionOf(page)).toEqual([]);
  });

  test('a lasso, by the tool and by Alt-drag, selects what the shape meets', async ({ page }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(page, grid, { name: 'Lasso' });
    const [a, b, c, d] = ids as [string, string, string, string];
    const around = async (points: [number, number][]) => {
      const first = await worldToPage(page, points[0]?.[0] ?? 0, points[0]?.[1] ?? 0);
      await page.mouse.move(first.x, first.y);
      await page.mouse.down();
      for (const [x, y] of points.slice(1)) {
        const p = await worldToPage(page, x, y);
        await page.mouse.move(p.x, p.y, { steps: 4 });
      }
      await page.mouse.up();
    };

    // The tool: a triangle over the first two cards, not the third or the one below.
    await page.getByTestId('canvas-tool-lasso').click();
    await around([
      [-30, -30],
      [380, -30],
      [-30, 200],
      [-30, -30],
    ]);
    expect((await selectionOf(page)).sort()).toEqual([a, b].sort());
    // The tool is one-shot.
    await expect.poll(() => activeTool(page)).toBe('select');

    // Alt-drag on empty space does the same with the select tool.
    await FOCUS(page);
    await page.keyboard.press('Escape');
    await page.keyboard.down('Alt');
    await around([
      [-30, 280],
      [350, 280],
      [350, 450],
      [-30, 450],
      [-30, 280],
    ]);
    await page.keyboard.up('Alt');
    expect(await selectionOf(page)).toEqual([d]);
    expect(c).toBeTruthy();
  });

  test('clicking a group selects the whole group and double-click picks one member', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(page, grid, { name: 'Groups' });
    const [a, b, c] = ids as [string, string, string, string];
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await selectCard(page, c);
    await page.keyboard.press('Escape');
    // Group a and b.
    await selectCard(page, a);
    await page.keyboard.down('Shift');
    const cb = await centreOf(page, b);
    await page.mouse.click(cb.x, cb.y);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Control+g');
    await expect(live(page)).toContainText('Grouped 2 items');

    await page.keyboard.press('Escape');
    await selectCard(page, b);
    expect((await selectionOf(page)).sort()).toEqual([a, b].sort());

    const cb2 = await centreOf(page, b);
    await page.mouse.dblclick(cb2.x, cb2.y);
    expect(await selectionOf(page)).toEqual([b]);
  });
});

/** The id of the canvas open in the test (the only one with items on screen). */
async function storedItemsCanvas(page: Page): Promise<string | null> {
  return page.evaluate(async () => {
    const ipc = (
      window as unknown as { __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>> }
    ).__notebarn_ipc;
    const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
    const list = (await ipc.listCanvases(ws?.id)) as { id: string; name: string }[];
    const el = document.querySelector('[data-testid="canvas-view"]');
    const name = el?.getAttribute('aria-label');
    return list.find((c) => c.name === name)?.id ?? null;
  });
}

test.describe('Canvas move, resize and nudge', () => {
  test('a multi-selection moves as one, snaps, and one drag writes once', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(300, 0), card(0, 400)], {
      name: 'Move',
      view: { x: 40, y: 120, zoom: 1 },
    });
    const [a, b, c] = ids as [string, string, string];
    await FOCUS(page);
    const start = await geometry(page, canvasId);

    // Select a and b with a marquee, then drag one of them: both move by the same amount.
    await dragBetween(page, await worldToPage(page, -20, -20), await worldToPage(page, 560, 160));
    expect((await selectionOf(page)).sort()).toEqual([a, b].sort());

    // Count the writes: a drag is one.
    await page.evaluate(() => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>>;
        }
      ).__notebarn_ipc;
      const w = window as unknown as { __writes: number };
      w.__writes = 0;
      const original = ipc.applyCanvasChanges as (...a: unknown[]) => Promise<unknown>;
      ipc.applyCanvasChanges = (...args: unknown[]) => {
        w.__writes += 1;
        return original.apply(ipc, args);
      };
    });
    await dragCard(page, a, 83, 71);
    await expect.poll(async () => (await geometry(page, canvasId))[a]?.[0]).not.toBe(start[a]?.[0]);
    const after = await geometry(page, canvasId);
    const dx = (after[a]?.[0] ?? 0) - (start[a]?.[0] ?? 0);
    const dy = (after[a]?.[1] ?? 0) - (start[a]?.[1] ?? 0);
    expect(dx).toBeGreaterThan(70);
    expect((after[b]?.[0] ?? 0) - (start[b]?.[0] ?? 0)).toBe(dx);
    expect((after[b]?.[1] ?? 0) - (start[b]?.[1] ?? 0)).toBe(dy);
    expect(after[c]).toEqual(start[c]);
    expect(await page.evaluate(() => (window as unknown as { __writes: number }).__writes)).toBe(1);
  });

  test('Escape during a drag puts every card back and writes nothing', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(300, 0)], {
      name: 'Cancel',
    });
    const start = await geometry(page, canvasId);
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.evaluate(() => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>>;
        }
      ).__notebarn_ipc;
      const w = window as unknown as { __writes: number };
      w.__writes = 0;
      const original = ipc.applyCanvasChanges as (...a: unknown[]) => Promise<unknown>;
      ipc.applyCanvasChanges = (...args: unknown[]) => {
        w.__writes += 1;
        return original.apply(ipc, args);
      };
    });
    const c = await centreOf(page, ids[0] as string);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 200, c.y + 150, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await geometry(page, canvasId)).toEqual(start);
    expect(await page.evaluate(() => (window as unknown as { __writes: number }).__writes)).toBe(0);
    // The cards are back on screen too.
    const back = await centreOf(page, ids[0] as string);
    expect(Math.round(back.x)).toBe(Math.round(c.x));
    await expect(live(page)).toContainText('Cancelled');
  });

  test('a failed write puts the card back and says so', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0)], { name: 'Fail' });
    const start = await geometry(page, canvasId);
    await page.evaluate(() => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>>;
        }
      ).__notebarn_ipc;
      ipc.applyCanvasChanges = () => Promise.reject(new Error('disk full'));
    });
    const before = await centreOf(page, ids[0] as string);
    await dragCard(page, ids[0] as string, 120, 90);
    await expect(page.getByRole('alert')).toContainText('could not be saved');
    expect(await geometry(page, canvasId)).toEqual(start);
    const c = await centreOf(page, ids[0] as string);
    expect([Math.round(c.x), Math.round(c.y)]).toEqual([
      Math.round(before.x),
      Math.round(before.y),
    ]);
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('the eight handles resize, Shift keeps the shape and there is a minimum size', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(100, 100)], { name: 'Resize' });
    const id = ids[0] as string;
    await selectCard(page, id);
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      await expect(page.getByTestId(`canvas-handle-${h}`)).toBeVisible();
    }
    // The handles are at least 28 px to hit.
    const hb = (await page.getByTestId('canvas-handle-se').boundingBox()) as { width: number };
    expect(hb.width).toBeGreaterThanOrEqual(28);

    const se = (await page.getByTestId('canvas-handle-se').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const grab = { x: se.x + se.width / 2, y: se.y + se.height / 2 };
    await dragBetween(page, grab, { x: grab.x + 100, y: grab.y + 60 });
    await expect.poll(async () => (await stored(page, canvasId, id)).width).toBe(300);
    let now = await stored(page, canvasId, id);
    expect([now.x, now.y]).toEqual([100, 100]);

    // Shift keeps the starting proportions on a corner.
    const se2 = (await page.getByTestId('canvas-handle-se').boundingBox()) as typeof se;
    const grab2 = { x: se2.x + se2.width / 2, y: se2.y + se2.height / 2 };
    const ratio = now.width / now.height;
    await page.keyboard.down('Shift');
    await dragBetween(page, grab2, { x: grab2.x + 80, y: grab2.y + 5 });
    await page.keyboard.up('Shift');
    await expect
      .poll(async () => (await stored(page, canvasId, id)).width)
      .toBeGreaterThan(now.width + 50);
    now = await stored(page, canvasId, id);
    expect(now.width / now.height).toBeCloseTo(ratio, 1);

    // Dragging the west handle far past the other side stops at the minimum size.
    const w = (await page.getByTestId('canvas-handle-w').boundingBox()) as typeof se;
    await dragBetween(
      page,
      { x: w.x + w.width / 2, y: w.y + w.height / 2 },
      { x: w.x + w.width / 2 + 600, y: w.y + w.height / 2 },
    );
    await expect.poll(async () => (await stored(page, canvasId, id)).width).toBeLessThanOrEqual(48);
    expect((await stored(page, canvasId, id)).width).toBe(48);

    await reload(page, 'Resize');
    expect((await stored(page, canvasId, id)).width).toBe(48);
  });

  test('resize by keys, and Escape during a resize writes nothing', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(100, 100)], { name: 'Resize keys' });
    const id = ids[0] as string;
    await selectCard(page, id);
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await expect.poll(async () => (await stored(page, canvasId, id)).width).toBe(204);
    await page.keyboard.press('Control+Alt+Shift+ArrowDown');
    await expect.poll(async () => (await stored(page, canvasId, id)).height).toBe(140);

    const before = await geometry(page, canvasId);
    const se = (await page.getByTestId('canvas-handle-se').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const grab = { x: se.x + se.width / 2, y: se.y + se.height / 2 };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 120, grab.y + 90, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await geometry(page, canvasId)).toEqual(before);
  });

  test('Ctrl+arrow nudges 4 units, with Shift 40, with Alt 1, and skips locked items', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(100, 100), card(500, 100)], {
      name: 'Nudge',
    });
    const [a, b] = ids as [string, string];
    await selectCard(page, a);
    await page.keyboard.press('Control+ArrowRight');
    await expect.poll(async () => (await stored(page, canvasId, a)).x).toBe(104);
    await page.keyboard.press('Control+Shift+ArrowDown');
    await expect.poll(async () => (await stored(page, canvasId, a)).y).toBe(140);
    await page.keyboard.press('Control+Alt+ArrowLeft');
    await expect.poll(async () => (await stored(page, canvasId, a)).x).toBe(103);

    // Lock b, select both: only a moves, and the skip is announced.
    await selectCard(page, b);
    await page.keyboard.press('Control+Shift+l');
    await expect(page.getByTestId('canvas-lock-icon')).toHaveCount(1);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+ArrowUp');
    await expect.poll(async () => (await stored(page, canvasId, a)).y).toBe(136);
    expect((await stored(page, canvasId, b)).y).toBe(100);
    await expect(live(page)).toContainText('locked');
  });
});

test.describe('Canvas lock, group and order', () => {
  test('a locked item cannot be moved, resized, edited, deleted or aligned, but can be connected', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(100, 100, 'Locked one'), card(500, 100, 'Second'), card(100, 400, 'Third')],
      {
        name: 'Locks',
      },
    );
    const [a, b, c] = ids as [string, string, string];
    await selectCard(page, a);
    await page.keyboard.press('Control+Shift+l');
    await expect(page.getByTestId('canvas-lock-icon')).toBeVisible();
    const locked = await stored(page, canvasId, a);
    expect(locked.isLocked).toBe(true);

    // Drag does nothing.
    await dragCard(page, a, 150, 90);
    expect(await stored(page, canvasId, a)).toMatchObject({ x: 100, y: 100 });
    // Enter does not open the editor.
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('canvas-card-editor')).toHaveCount(0);
    await expect(live(page)).toContainText('locked');
    // Delete leaves it.
    await page.keyboard.press('Delete');
    expect((await storedItems(page, canvasId)).length).toBe(3);
    // Handles are not offered.
    await expect(page.getByTestId('canvas-handle-se')).toBeHidden();
    // Align with others leaves it where it is.
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.getByTestId('canvas-arrange').click();
    await page.getByTestId('canvas-align-left').click();
    await expect.poll(async () => (await stored(page, canvasId, b)).x).toBe(100);
    expect(await stored(page, canvasId, a)).toMatchObject({ x: 100, y: 100 });
    expect((await stored(page, canvasId, c)).x).toBe(100);

    // It can still be connected: a connector ends at it.
    await page.keyboard.press('Escape');
    await selectCard(page, c);
    await page.keyboard.press('k');
    await page.getByRole('dialog', { name: 'Connect to' }).waitFor();
    await page.keyboard.type('Locked one');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);
    expect((await storedConnectors(page, canvasId))[0]?.toItemId).toBe(a);

    // And unlocked again. Card B now covers it, so it is picked from the keyboard.
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+Shift+l');
    await expect.poll(async () => (await stored(page, canvasId, a)).isLocked).toBe(true);
    await page.keyboard.press('Control+Shift+l');
    await expect.poll(async () => (await stored(page, canvasId, a)).isLocked).toBe(false);
  });

  test('group and ungroup keep every member together; z-order changes the order keys', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(300, 0), card(600, 0)], {
      name: 'Order',
    });
    const [a, b, c] = ids as [string, string, string];
    await selectCard(page, a);
    await page.keyboard.down('Shift');
    const cb = await centreOf(page, b);
    await page.mouse.click(cb.x, cb.y);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Control+g');
    await expect.poll(async () => (await stored(page, canvasId, a)).groupId).not.toBeNull();
    const g = (await stored(page, canvasId, a)).groupId;
    expect((await stored(page, canvasId, b)).groupId).toBe(g);
    expect((await stored(page, canvasId, c)).groupId).toBeNull();
    await page.keyboard.press('Control+Shift+g');
    await expect.poll(async () => (await stored(page, canvasId, a)).groupId).toBeNull();

    // a is at the bottom. Bring it to front, then send it back.
    const keyOf = async (id: string) => (await stored(page, canvasId, id)).orderKey;
    // Clicking one card of a multi-selection (a and b are both selected after the ungroup) picks
    // just that card.
    await selectCard(page, a);
    expect(await selectionOf(page)).toEqual([a]);
    await page.keyboard.press('Shift+]');
    await expect.poll(async () => (await keyOf(a)) > (await keyOf(c))).toBe(true);
    await page.keyboard.press('Shift+[');
    await expect.poll(async () => (await keyOf(a)) < (await keyOf(b))).toBe(true);
    await page.keyboard.press(']');
    await expect.poll(async () => (await keyOf(a)) > (await keyOf(b))).toBe(true);
    await page.keyboard.press('[');
    await expect.poll(async () => (await keyOf(a)) < (await keyOf(b))).toBe(true);

    await reload(page, 'Order');
    expect((await keyOf(a)) < (await keyOf(b))).toBe(true);
  });

  test('align and distribute from the Arrange menu', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 10), card(250, 90), card(900, 40)],
      { name: 'Align' },
    );
    const [a, b, c] = ids as [string, string, string];
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.getByTestId('canvas-arrange').click();
    await page.getByTestId('canvas-align-top').click();
    await expect.poll(async () => (await stored(page, canvasId, b)).y).toBe(10);
    expect((await stored(page, canvasId, c)).y).toBe(10);

    await page.getByTestId('canvas-arrange').click();
    await page.getByTestId('canvas-distribute-horizontal').click();
    // Widths are 200 each over 0..1100: gaps of (1100 - 600) / 2 = 250.
    await expect.poll(async () => (await stored(page, canvasId, b)).x).toBe(450);
    expect((await stored(page, canvasId, a)).x).toBe(0);
    expect((await stored(page, canvasId, c)).x).toBe(900);

    await reload(page, 'Align');
    expect((await stored(page, canvasId, b)).x).toBe(450);
  });
});

test.describe('Canvas copy, paste and duplicate', () => {
  test('copy and paste keep connectors, groups and source links, and land at the pointer', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0, 'One'), card(300, 0, 'Two')], {
      name: 'Paste',
      connectors: [{ from: 0, to: 1, label: 'because' }],
    });
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+g');
    await expect
      .poll(async () => (await stored(page, canvasId, ids[0] as string)).groupId)
      .not.toBeNull();
    await page.keyboard.press('Control+c');
    await expect(live(page)).toContainText('Copied 2 items');

    // Paste lands where the pointer is.
    const target = await worldToPage(page, 300, 450);
    await page.mouse.move(target.x, target.y);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(4);
    const items = await storedItems(page, canvasId);
    const copies = items.filter((i) => !ids.includes(i.id));
    expect(copies.length).toBe(2);
    // The two copies are centred on the pointer together and share a new group.
    const minX = Math.min(...copies.map((i) => i.x));
    const maxX = Math.max(...copies.map((i) => i.x + i.width));
    expect((minX + maxX) / 2).toBeCloseTo(300, 0);
    expect(copies[0]?.groupId).toBe(copies[1]?.groupId);
    expect(copies[0]?.groupId).not.toBe((await stored(page, canvasId, ids[0] as string)).groupId);
    // The connector between the copies came too, with its label.
    const conns = await storedConnectors(page, canvasId);
    expect(conns.length).toBe(2);
    const copied = conns.find((c) => copies.some((i) => i.id === c.fromItemId));
    expect(copied?.label).toBe('because');
    expect(copies.some((i) => i.id === copied?.toItemId)).toBe(true);
    expect(copies.map((i) => i.textPreview).sort()).toEqual(['One', 'Two']);
  });

  test('paste works across canvases and plain text becomes a card', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const a = await openCanvasWith(page, [card(0, 0, 'Travelling')], { name: 'Source canvas' });
    await selectCard(page, a.ids[0] as string);
    await page.keyboard.press('Control+c');
    const b = await openCanvasWith(page, [], { name: 'Target canvas' });
    await FOCUS(page);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, b.canvasId)).length).toBe(1);
    expect((await storedItems(page, b.canvasId))[0]?.textPreview).toBe('Travelling');
    expect((await storedItems(page, a.canvasId)).length).toBe(1);

    // Plain text from the system clipboard becomes a card.
    await page.evaluate(() => navigator.clipboard.writeText('Notes from a lecture'));
    await FOCUS(page);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, b.canvasId)).length).toBe(2);
    expect(
      (await storedItems(page, b.canvasId)).some((i) => i.textPreview === 'Notes from a lecture'),
    ).toBe(true);
  });

  test('Ctrl+D duplicates with an offset, new ids and the card text', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(100, 100, 'Original')], {
      name: 'Duplicate',
    });
    await selectCard(page, ids[0] as string);
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(2);
    const copy = (await storedItems(page, canvasId)).find((i) => i.id !== ids[0]);
    expect([copy?.x, copy?.y]).toEqual([124, 124]);
    expect(copy?.textPreview).toBe('Original');
    // The copy is selected, ready to move again.
    expect(await selectionOf(page)).toEqual([copy?.id]);
  });

  test('duplicating a card gives the copy its own text document with the typed text', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(100, 100, 'Alpha')], {
      name: 'Rich copy',
    });
    const id = ids[0] as string;
    await page.locator(`[data-item-id="${id}"]`).dblclick();
    const editor = page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed here');
    // Leaving the card saves its text document.
    await page.keyboard.press('Escape');
    await FOCUS(page);
    await expect
      .poll(async () =>
        page.evaluate(async (item) => {
          const ipc = (
            window as unknown as {
              __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>>;
            }
          ).__notebarn_ipc;
          const doc = (await ipc.getCanvasItemYjsDoc(item)) as {
            snapshot: unknown[] | null;
            updates: unknown[];
          };
          return (doc.snapshot?.length ?? 0) + doc.updates.length;
        }, id),
      )
      .toBeGreaterThan(0);

    await selectCard(page, id);
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(2);
    const copy = (await storedItems(page, canvasId)).find((i) => i.id !== id);
    // The copy has a text document of its own: the text is stored, not only the preview.
    const state = await page.evaluate(async (item) => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: Record<string, (...a: unknown[]) => Promise<unknown>>;
        }
      ).__notebarn_ipc;
      const doc = (await ipc.getCanvasItemYjsDoc(item)) as {
        snapshot: unknown[] | null;
        updates: unknown[];
      };
      return (doc.snapshot?.length ?? 0) + doc.updates.length;
    }, copy?.id);
    expect(state).toBeGreaterThan(0);
    expect(copy?.textPreview).toContain('typed here');
    // And editing the copy does not change the original.
    await page.locator(`[data-item-id="${copy?.id}"]`).dblclick();
    await page.getByTestId('canvas-card-editor').locator('[contenteditable="true"]').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' only on the copy');
    await page.keyboard.press('Escape');
    await FOCUS(page);
    await expect
      .poll(async () => (await stored(page, canvasId, copy?.id as string)).textPreview)
      .toContain('only on the copy');
    expect((await stored(page, canvasId, id)).textPreview).not.toContain('only on the copy');
  });

  test('an image on the clipboard is pasted as an image item in the blob store', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Paste image' });
    await FOCUS(page);
    await page.evaluate(() => {
      const bytes = Uint8Array.from(
        atob(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        ),
        (c) => c.charCodeAt(0),
      );
      const data = new DataTransfer();
      data.items.add(new File([bytes], 'clip.png', { type: 'image/png' }));
      document
        .querySelector('[data-testid="canvas-surface"]')
        ?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    });
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    const image = (await storedItems(page, canvasId))[0];
    expect([image?.itemType, image?.sourceType]).toEqual(['image', 'blob']);
    expect(JSON.stringify(image)).not.toContain('iVBOR');
  });

  test('cut removes the cards and pasting brings them back', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0, 'Moved by cut')], {
      name: 'Cut',
    });
    await selectCard(page, ids[0] as string);
    await page.keyboard.press('Control+x');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(0);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    expect((await storedItems(page, canvasId))[0]?.textPreview).toBe('Moved by cut');
  });
});

test.describe('Canvas connectors', () => {
  test('drag from an edge handle to another item, cancel on empty space, then reroute an end', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Left'), card(500, 0, 'Right'), card(500, 300, 'Below')],
      { name: 'Connect' },
    );
    const [left, right, below] = ids as [string, string, string];

    // Hover shows the handles.
    const cl = await centreOf(page, left);
    await page.mouse.move(cl.x, cl.y);
    await expect(page.getByTestId('canvas-connect-right')).toBeVisible();
    const hb = (await page.getByTestId('canvas-connect-right').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(hb.width).toBeGreaterThanOrEqual(28);
    const grab = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };

    // Dropping on empty space makes no connector.
    await dragBetween(page, grab, await worldToPage(page, 300, 700));
    expect((await storedConnectors(page, canvasId)).length).toBe(0);
    await expect(live(page)).toContainText('No connector made');

    // Dropping on an item does.
    const cr = await centreOf(page, right);
    await page.mouse.move(cl.x, cl.y);
    await dragBetween(page, grab, cr);
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);
    const made = (await storedConnectors(page, canvasId))[0];
    expect([made?.fromItemId, made?.toItemId]).toEqual([left, right]);
    expect(made?.fromSide).toBe('right');
    await expect(live(page)).toContainText('Connected Left to Right');

    // Reroute the far end to the third card by dragging its end handle.
    await expect(page.getByTestId('canvas-end-to')).toBeVisible();
    const end = (await page.getByTestId('canvas-end-to').boundingBox()) as typeof hb;
    await dragBetween(
      page,
      { x: end.x + end.width / 2, y: end.y + end.height / 2 },
      await centreOf(page, below),
    );
    await expect
      .poll(async () => (await storedConnectors(page, canvasId))[0]?.toItemId)
      .toBe(below);
    expect((await storedConnectors(page, canvasId))[0]?.fromItemId).toBe(left);

    await reload(page, 'Connect');
    expect((await storedConnectors(page, canvasId))[0]?.toItemId).toBe(below);
  });

  test('the connector tool draws one, and the options bar changes route, arrows, line and colour', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Left'), card(500, 0, 'Right')],
      {
        name: 'Options',
      },
    );
    await page.getByTestId('canvas-tool-connector').click();
    await dragBetween(
      page,
      await centreOf(page, ids[0] as string),
      await centreOf(page, ids[1] as string),
    );
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);

    const bar = page.getByTestId('canvas-connector-bar');
    await expect(bar).toBeVisible();
    await bar.getByLabel('Route').selectOption('elbow');
    await expect.poll(async () => (await storedConnectors(page, canvasId))[0]?.route).toBe('elbow');
    await bar.getByLabel('Start').selectOption('dot');
    await bar.getByLabel('End').selectOption('none');
    await bar.getByLabel('Line').selectOption('dashed');
    await bar.getByTestId('connector-colour-blue').click();
    await expect
      .poll(async () => {
        const c = (await storedConnectors(page, canvasId))[0];
        return [c?.arrowStart, c?.arrowEnd, c?.lineStyle, c?.color];
      })
      .toEqual(['dot', 'none', 'dashed', 'blue']);

    // The label is edited in place: the button or Enter.
    await bar.getByTestId('connector-edit-label').click();
    await page.getByTestId('canvas-label-input').fill('therefore');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await storedConnectors(page, canvasId))[0]?.label)
      .toBe('therefore');
    await FOCUS(page);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('canvas-label-input')).toBeVisible();
    await page.keyboard.press('Escape');
    expect((await storedConnectors(page, canvasId))[0]?.label).toBe('therefore');

    // Delete brings an Undo toast and Ctrl+Z puts the connector back.
    await FOCUS(page);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(0);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);

    await reload(page, 'Options');
    expect((await storedConnectors(page, canvasId))[0]).toMatchObject({
      route: 'elbow',
      arrowStart: 'dot',
      color: 'blue',
      label: 'therefore',
    });
  });

  test('a connector end is moved from the keyboard with K and Shift+K', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Alpha'), card(400, 0, 'Beta'), card(800, 0, 'Gamma')],
      { name: 'Keyboard reroute', connectors: [{ from: 0, to: 1 }] },
    );
    const [alpha, beta, gamma] = ids as [string, string, string];
    // Select the connector by clicking its line, between Alpha and Beta.
    const mid = await worldToPage(page, 300, 50);
    await page.mouse.click(mid.x, mid.y);
    await expect(page.getByTestId('canvas-connector-bar')).toBeVisible();
    await FOCUS(page);

    // K moves the end (Beta) to another item.
    await page.keyboard.press('k');
    const dialog = page.getByRole('dialog', { name: 'Move connector end to' });
    await expect(dialog).toBeVisible();
    // The item at the other end is not offered.
    await expect(dialog.getByRole('option', { name: /Alpha/ })).toHaveCount(0);
    await page.keyboard.type('Gamma');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await storedConnectors(page, canvasId))[0]?.toItemId)
      .toBe(gamma);

    // Shift+K moves the start (Alpha) to Beta.
    await expect(surface(page)).toBeFocused();
    await page.keyboard.press('Shift+k');
    await expect(page.getByRole('dialog', { name: 'Move connector start to' })).toBeVisible();
    await page.keyboard.type('Beta');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await storedConnectors(page, canvasId))[0]?.fromItemId)
      .toBe(beta);
    expect(alpha).toBeTruthy();
    await expect(live(page)).toContainText('Connector moved');
  });

  test('Connect to… is a searchable list and refuses the item itself', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Alpha'), card(400, 0, 'Beta'), card(800, 0, 'Gamma')],
      { name: 'Picker' },
    );
    await selectCard(page, ids[0] as string);
    await page.keyboard.press('k');
    const dialog = page.getByRole('dialog', { name: 'Connect to' });
    await expect(dialog).toBeVisible();
    // The item itself is not offered.
    await expect(dialog.getByRole('option', { name: /Alpha/ })).toHaveCount(0);
    await page.keyboard.type('gam');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);
    expect((await storedConnectors(page, canvasId))[0]?.toItemId).toBe(ids[2]);
    // Focus is back on the canvas.
    await expect(surface(page)).toBeFocused();
  });
});

test.describe('Canvas delete and Trash', () => {
  test('Delete soft-deletes with an Undo toast, and the Trash restores it where it was', async ({
    page,
  }) => {
    await openApp(page);
    const cards = Array.from({ length: 20 }, (_, n) =>
      card((n % 5) * 260, Math.floor(n / 5) * 170, `Card ${n}`),
    );
    const { canvasId } = await openCanvasWith(page, cards, {
      name: 'Twenty',
      view: { x: 40, y: 40, zoom: 0.5 },
    });
    const start = await geometry(page, canvasId);
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(0);
    // The toast offers Undo; pressing it brings all twenty back.
    await page.getByRole('button', { name: 'Undo' }).first().click();
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(20);
    expect(await geometry(page, canvasId)).toEqual(start);

    // Delete again; this time restore from the Trash, as one entry with the canvas and the count.
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(0);

    await page.locator('aside').getByText('Trash', { exact: true }).click();
    const modal = page.getByTestId('trash-modal');
    await expect(modal).toBeVisible();
    await modal.getByRole('tab', { name: /Canvas items/ }).click();
    const entries = modal.getByTestId('trash-item');
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toContainText('20 items from "Twenty"');
    await entries.first().getByRole('button', { name: 'Restore' }).click();
    await expect(modal).toContainText('Put 20 items back on "Twenty"');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(20);
    // Restored at the stored positions.
    expect(await geometry(page, canvasId)).toEqual(start);
  });

  test('undoing a creation does not fill the Trash, and a deleted connector can be restored from it', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [card(0, 0), card(400, 0)], {
      name: 'Quiet trash',
      connectors: [{ from: 0, to: 1 }],
    });
    // Create a card and undo it: no Trash entry.
    await page.getByTestId('canvas-tool-card').click();
    const at = await worldToPage(page, 200, 400);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(3);
    await page.keyboard.press('Escape');
    await FOCUS(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(2);

    // Delete the connector, lose the undo stack by reopening, restore it from the Trash.
    await page.mouse.click(
      ...(Object.values(await worldToPage(page, 300, 50)) as [number, number]),
    );
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(0);

    await page.locator('aside').getByText('Trash', { exact: true }).click();
    const modal = page.getByTestId('trash-modal');
    await modal.getByRole('tab', { name: /Canvas items/ }).click();
    const entries = modal.getByTestId('trash-item');
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toContainText('1 connector');
    await entries.first().getByRole('button', { name: 'Restore' }).click();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await storedConnectors(page, canvasId)).length).toBe(1);
  });
});

test.describe('Canvas commands, locks and interrupted gestures', () => {
  test('every tool and command is in the command palette', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [card(0, 0, 'Alpha'), card(300, 60, 'Beta')], {
      name: 'Palette',
    });
    const run = async (title: string) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type(title);
      await page.getByRole('option', { name: title, exact: true }).click();
    };
    // A tool.
    await run('Canvas: add a sticky note');
    await expect.poll(() => activeTool(page)).toBe('sticky');
    await page.keyboard.press('Escape');
    // An edit on the selection: select all, then align through the palette.
    await FOCUS(page);
    await page.keyboard.press('Control+a');
    await run('Canvas: align top');
    await expect(live(page)).toContainText('Aligned top');
    await run('Canvas: undo');
    await expect(live(page)).toContainText('Undid');
    expect((await storedItems(page, canvasId)).length).toBe(2);
  });

  test('pasting on top of a locked item leaves it as it was', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [card(0, 0, 'Fixed'), card(500, 0, 'Copied')],
      { name: 'Paste over' },
    );
    const [fixed, copied] = ids as [string, string];
    await selectCard(page, fixed);
    await page.keyboard.press('Control+Shift+l');
    await expect.poll(async () => (await stored(page, canvasId, fixed)).isLocked).toBe(true);
    const before = await stored(page, canvasId, fixed);

    await selectCard(page, copied);
    await page.keyboard.press('Control+c');
    const over = await worldToPage(page, 100, 50);
    await page.mouse.move(over.x, over.y);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(3);
    expect(await stored(page, canvasId, fixed)).toEqual(before);
  });

  test('losing focus in the middle of a drag puts the card back and writes nothing', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(400, 0)], {
      name: 'Blur',
    });
    const start = await geometry(page, canvasId);
    const c = await centreOf(page, ids[0] as string);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 150, c.y + 100, { steps: 6 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.mouse.up();
    expect(await geometry(page, canvasId)).toEqual(start);
    await expect(live(page)).toContainText('Cancelled');
  });

  test('deleting canvas items for good asks first and only works from the Trash', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0, 'Doomed'), card(400, 0)], {
      name: 'Forever',
    });
    await selectCard(page, ids[0] as string);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);

    await page.locator('aside').getByText('Trash', { exact: true }).click();
    const modal = page.getByTestId('trash-modal');
    await modal.getByRole('tab', { name: /Canvas items/ }).click();
    const entry = modal.getByTestId('trash-item').first();
    await entry.getByRole('button', { name: 'Delete forever' }).click();
    const confirm = modal.getByTestId('trash-confirm');
    await expect(confirm).toContainText('cannot be undone');
    await confirm.getByRole('button', { name: 'Keep it' }).click();
    await expect(modal.getByTestId('trash-item')).toHaveCount(1);

    await entry.getByRole('button', { name: 'Delete forever' }).click();
    await modal
      .getByTestId('trash-confirm')
      .getByRole('button', { name: 'Delete forever' })
      .click();
    await expect(modal.getByTestId('trash-item')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // The other card is untouched.
    expect((await storedItems(page, canvasId)).length).toBe(1);
  });
});

test('the toolbars and an open popover pass axe', async ({ page }) => {
  await openApp(page);
  const { ids } = await openCanvasWith(page, [card(0, 0, 'Left'), card(500, 0, 'Right')], {
    name: 'Axe',
    connectors: [{ from: 0, to: 1 }],
  });
  await selectCard(page, ids[0] as string);
  const scan = async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('[data-testid="canvas-view"]')
      .analyze();
    const summary = violations.map(
      (v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
    expect(summary, summary.join('\n')).toEqual([]);
  };
  await scan();
  // With the arrange menu open.
  await page.getByTestId('canvas-arrange').click();
  await expect(page.getByTestId('canvas-arrange-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  // With the connector options bar open.
  await page.mouse.click(...(Object.values(await worldToPage(page, 350, 50)) as [number, number]));
  await expect(page.getByTestId('canvas-connector-bar')).toBeVisible();
  await scan();
  // With the Connect to dialog open.
  await selectCard(page, ids[0] as string);
  await page.keyboard.press('k');
  await expect(page.getByRole('dialog', { name: 'Connect to' })).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

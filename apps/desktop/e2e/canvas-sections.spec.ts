// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  card,
  dragBetween,
  fullState,
  type Ipc,
  live,
  openCanvasFromSidebar,
  openCanvasWith,
  storedItems,
  surface,
  undoDepth,
  waitForWrites,
  worldToPage,
} from './helpers/canvas';
import { openApp } from './helpers/database';

/**
 * Prompt 4.5: sections (title, colour, collapse, membership), arranging a section, and layout
 * suggestions. Every test reloads the canvas where the stored data matters.
 */

const SEC = 'section-1';

const section = (over: Record<string, unknown> = {}) => ({
  id: SEC,
  itemType: 'section',
  x: 0,
  y: 0,
  width: 600,
  height: 400,
  content: 'Methods',
  ...over,
});

const member = (x: number, y: number, text: string, parent = SEC) => ({
  ...card(x, y, text),
  parentItemId: parent,
});

/** Closes the canvas by opening another, then opens it again: only stored data is shown. */
async function reload(page: Page, name: string): Promise<void> {
  await page.evaluate(async () => {
    const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
    const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
    await ipc.createCanvas({ workspaceId: ws?.id, name: 'Elsewhere' });
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
  });
  await openCanvasFromSidebar(page, 'Elsewhere');
  await openCanvasFromSidebar(page, name);
}

async function clickHeader(page: Page, x = 300, y = 20): Promise<void> {
  const at = await worldToPage(page, x, y);
  await page.mouse.click(at.x, at.y);
}

const cardsOnScreen = (page: Page) => page.getByTestId('canvas-card');

type Style = { color?: string; collapsed?: boolean; layout?: string };
const styleOf = (i: { style: string | null }): Style => JSON.parse(i.style ?? '{}');

async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include('[data-testid="canvas-view"]')
    .analyze();
  const summary = violations.map(
    (v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(summary, summary.join('\n')).toEqual([]);
}

test.describe('Canvas sections', () => {
  test('a section has an editable title and a colour, collapses and expands, and keeps all of it after a reload', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, name } = await openCanvasWith(
      page,
      [
        section(),
        member(30, 70, 'One'),
        member(260, 70, 'Two'),
        member(30, 220, 'Three'),
        card(800, 70, 'Outside'),
      ],
      { name: 'Sections' },
    );
    await expect(cardsOnScreen(page)).toHaveCount(5);
    await expect(page.getByTestId('section-count')).toHaveText('3 cards');

    // Rename in place: double-click the title, type, Enter.
    await page.getByTestId('section-title').dblclick();
    await page.getByTestId('section-title-input').fill('Results');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await storedItems(page, canvasId)).find((i) => i.id === SEC)?.content)
      .toBe('Results');
    await expect(live(page)).toContainText('Renamed the section "Results"');

    // A colour from the nine highlight names.
    await clickHeader(page);
    await page.getByTestId('canvas-section-colour').click();
    await page.getByTestId('canvas-colour-green').click();
    await expect
      .poll(async () =>
        styleOf((await storedItems(page, canvasId)).find((i) => i.id === SEC) ?? { style: null }),
      )
      .toMatchObject({ color: 'green' });

    // Collapse: the members leave the screen, the badge keeps the count.
    await page.getByTestId('section-toggle').click();
    await expect
      .poll(async () =>
        styleOf((await storedItems(page, canvasId)).find((i) => i.id === SEC) ?? { style: null }),
      )
      .toMatchObject({ collapsed: true, color: 'green' });
    await expect(cardsOnScreen(page)).toHaveCount(2);
    await expect(page.locator(`[data-item-id="${SEC}"]`)).toHaveAttribute('data-collapsed', 'true');
    await expect(page.getByTestId('section-count')).toHaveText('3 cards');
    await expect(live(page)).toContainText('Collapsed "Results". 3 hidden.');

    // Everything survives a reload.
    await waitForWrites(page);
    await reload(page, name);
    await expect(cardsOnScreen(page)).toHaveCount(2);
    await expect(page.getByTestId('section-title')).toHaveText('Results');
    await expect(page.locator(`[data-item-id="${SEC}"]`)).toHaveAttribute('data-collapsed', 'true');

    // Expand from the keyboard (Shift+E) with the section selected.
    await clickHeader(page, 300, 20);
    await page.keyboard.press('Shift+E');
    await expect(cardsOnScreen(page)).toHaveCount(5);
    await expect(live(page)).toContainText('Expanded "Results"');
    const after = (await storedItems(page, canvasId)).find((i) => i.id === SEC);
    expect(styleOf(after ?? { style: null }).collapsed).toBeUndefined();
    expect(styleOf(after ?? { style: null }).color).toBe('green');
  });

  test('a collapsed section is not mounted, not selectable and not in the items list; connectors run to its edge', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(
      page,
      [
        section(),
        member(30, 70, 'Inner one'),
        member(260, 70, 'Inner two'),
        card(800, 70, 'Outside'),
      ],
      {
        name: 'Hidden',
        connectors: [
          { from: 1, to: 3 },
          { from: 1, to: 2 },
        ],
      },
    );
    const [, inner] = ids as [string, string];
    const drawn = () =>
      page.evaluate(
        () =>
          (window as unknown as { __notebarn_canvas_debug: { connectorsDrawn: number } })
            .__notebarn_canvas_debug.connectorsDrawn,
      );
    await expect.poll(drawn).toBe(2);

    await clickHeader(page);
    await page.getByTestId('canvas-section-collapse').click();
    await expect(cardsOnScreen(page)).toHaveCount(2);
    await expect(page.locator(`[data-item-id="${inner}"]`)).toHaveCount(0);
    // The connector between the two hidden cards is not drawn; the one to the outside is, to the
    // edge of the section.
    await expect.poll(drawn).toBe(1);

    // Select all picks only what is on show.
    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await expect(live(page)).toContainText('Selected all 2 items');
    // The items list does not offer the hidden cards.
    await page.getByRole('button', { name: 'Items list' }).click();
    await expect(page.getByTestId('canvas-outline-item')).toHaveCount(2);
    // Where a hidden card was is empty space now.
    const where = await worldToPage(page, 100, 120);
    await page.mouse.click(where.x, where.y);
    await expect(live(page)).toContainText('Selection cleared');

    // Open it again: everything is back and the second connector is drawn.
    await clickHeader(page);
    await page.keyboard.press('Shift+E');
    await expect(cardsOnScreen(page)).toHaveCount(4);
    await expect.poll(drawn).toBe(2);
  });

  test('moving cards into and out of a section sets and clears membership, and moving a section moves its cards, in one undo step each', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [
        section(),
        member(30, 70, 'Inside'),
        card(800, 70, 'Visitor'),
        section({ id: 'section-2', x: 700, y: 400, width: 400, height: 300, content: 'Other' }),
      ],
      { name: 'Membership', view: { x: 40, y: 120, zoom: 0.8 } },
    );
    const [, inside, visitor] = ids as [string, string, string];
    const read = async () => {
      const items = await storedItems(page, canvasId);
      const get = (id: string) => items.find((i) => i.id === id);
      return { sec: get(SEC), inside: get(inside), visitor: get(visitor), other: get('section-2') };
    };

    // Drag the visitor into the section: it joins.
    const v = await worldToPage(page, 900, 120);
    const into = await worldToPage(page, 400, 300);
    const depth = await undoDepth(page);
    await dragBetween(page, v, into);
    await expect.poll(async () => (await read()).visitor?.parentItemId).toBe(SEC);
    await expect(live(page)).toContainText('Added 1 to the section "Methods"');
    expect(await undoDepth(page)).toBe(depth + 1);

    // Drag it out again: it leaves.
    const from = await worldToPage(page, 400, 300);
    const out = await worldToPage(page, 900, 100);
    await dragBetween(page, from, out);
    await expect.poll(async () => (await read()).visitor?.parentItemId).toBeNull();

    // Moving the section moves the card inside it by the same distance, as one step.
    const before = await read();
    const handle = await worldToPage(page, 300, 20);
    const depth2 = await undoDepth(page);
    await dragBetween(page, handle, { x: handle.x + 96, y: handle.y + 64 });
    await expect.poll(async () => (await read()).sec?.x).not.toBe(before.sec?.x);
    const after = await read();
    const dx = (after.sec?.x ?? 0) - (before.sec?.x ?? 0);
    const dy = (after.sec?.y ?? 0) - (before.sec?.y ?? 0);
    expect(dx).not.toBe(0);
    expect((after.inside?.x ?? 0) - (before.inside?.x ?? 0)).toBeCloseTo(dx, 5);
    expect((after.inside?.y ?? 0) - (before.inside?.y ?? 0)).toBeCloseTo(dy, 5);
    expect(after.inside?.parentItemId).toBe(SEC);
    // Resizing is not a move, so it never changes who belongs to a section.
    expect(after.visitor?.x).toBe(before.visitor?.x);
    expect(await undoDepth(page)).toBe(depth2 + 1);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await read()).sec?.x).toBe(before.sec?.x);
    expect((await read()).inside?.x).toBe(before.inside?.x);

    // A section dragged into another section is refused with a message, and nothing changes.
    const snapshot = await fullState(page, canvasId);
    const other = await worldToPage(page, 900, 420);
    const target = await worldToPage(page, 300, 200);
    await dragBetween(page, other, target);
    await expect(live(page)).toContainText('A section cannot go inside another section');
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(snapshot);
    expect((await read()).other?.parentItemId).toBeNull();
  });

  test('nudging a section moves its cards with it; a locked card stays where it is and leaves the section', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [
        section(),
        member(30, 70, 'Free'),
        { ...member(260, 70, 'Locked'), isLocked: true },
        member(30, 220, 'Also free'),
      ],
      { name: 'Nudge section' },
    );
    const [, free, locked, alsoFree] = ids as string[];
    const initial = await fullState(page, canvasId);
    const read = async () => {
      const items = await storedItems(page, canvasId);
      const at = (id: string | undefined) => items.find((i) => i.id === id);
      return { sec: at(SEC), free: at(free), locked: at(locked), alsoFree: at(alsoFree) };
    };
    const before = await read();
    await clickHeader(page);
    const depth = await undoDepth(page);
    // Ctrl+Shift+Right: 40 units to the right.
    await page.keyboard.press('Control+Shift+ArrowRight');
    await expect.poll(async () => (await read()).sec?.x).toBe((before.sec?.x ?? 0) + 40);
    const after = await read();
    expect(after.free?.x).toBe((before.free?.x ?? 0) + 40);
    expect(after.alsoFree?.x).toBe((before.alsoFree?.x ?? 0) + 40);
    expect(after.free?.parentItemId).toBe(SEC);
    // The locked card did not move and is no longer in the section.
    expect(after.locked?.x).toBe(before.locked?.x);
    expect(after.locked?.parentItemId).toBeNull();
    expect(await undoDepth(page)).toBe(depth + 1);
    // One undo puts everything back, including the locked card's section.
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await read()).sec?.x).toBe(before.sec?.x);
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(initial);
  });

  test('resizing a section never changes which cards belong to it', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(
      page,
      [section(), member(30, 70, 'Left'), member(360, 70, 'Right')],
      { name: 'Resize section' },
    );
    const [, left, right] = ids as string[];
    await clickHeader(page);
    // Shrink the section from the keyboard (Ctrl+Alt+Shift+Left, 40 units each) until the right
    // card is outside it.
    for (let i = 0; i < 9; i++) await page.keyboard.press('Control+Alt+Shift+ArrowLeft');
    await waitForWrites(page);
    const items = await storedItems(page, canvasId);
    const sec = items.find((i) => i.id === SEC);
    const rightCard = items.find((i) => i.id === right);
    expect(sec?.width).toBeLessThan(300);
    expect((rightCard?.x ?? 0) > (sec?.x ?? 0) + (sec?.width ?? 0)).toBe(true);
    expect(rightCard?.parentItemId).toBe(SEC);
    expect(items.find((i) => i.id === left)?.parentItemId).toBe(SEC);
  });

  test('deleting a section asks whether to keep its cards; either answer is one undo step and goes to the Trash', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, workspaceId } = await openCanvasWith(
      page,
      [section(), member(30, 70, 'One'), member(260, 70, 'Two'), member(30, 220, 'Three')],
      { name: 'Delete section' },
    );
    const count = async () => (await storedItems(page, canvasId)).length;
    const initial = await fullState(page, canvasId);

    // Cancel: nothing changes.
    await clickHeader(page);
    await page.keyboard.press('Delete');
    const dialog = page.getByTestId('canvas-section-delete');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete the section "Methods"?');
    await expect(dialog).toContainText('3 cards');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await count()).toBe(4);

    // Keep the cards (the default button has focus): the section goes, the cards stay, free.
    await clickHeader(page);
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('canvas-section-delete-keep')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(count).toBe(3);
    expect((await storedItems(page, canvasId)).every((i) => i.parentItemId === null)).toBe(true);
    await expect(live(page)).toContainText('Its 3 cards stay on the canvas');
    // One undo brings the section back and the cards into it.
    await page.keyboard.press('Control+z');
    await expect.poll(count).toBe(4);
    expect(await fullState(page, canvasId)).toEqual(initial);

    // Delete the cards too: everything goes to the Trash as one entry, and one undo restores it.
    await clickHeader(page);
    await page.keyboard.press('Delete');
    await page.getByTestId('canvas-section-delete-cards').click();
    await expect.poll(count).toBe(0);
    const trash = await page.evaluate(async (ws) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return (await ipc.listTrashContents(ws)) as {
        canvasItems: { itemCount: number }[];
      };
    }, workspaceId);
    expect(trash.canvasItems.map((e) => e.itemCount)).toEqual([4]);
    await page.keyboard.press('Control+z');
    await expect.poll(count).toBe(4);
    expect(await fullState(page, canvasId)).toEqual(initial);
  });
});

test.describe('Arrange a section', () => {
  const scattered = () => [
    section({ width: 700, height: 500, content: 'Arrange me' }),
    member(300, 60, 'B'),
    member(30, 300, 'D'),
    member(40, 70, 'A'),
    member(480, 310, 'E'),
    member(330, 330, 'C'),
  ];

  const arrangeWith = async (page: Page, mode: 'grid' | 'list' | 'row' | 'mindmap') => {
    await page.getByTestId('canvas-arrange-section').click();
    await page.getByTestId(`canvas-arrange-${mode}`).click();
  };

  test('grid, list and row put the cards in order, fit the section, are the same every time and are one undo step each', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, scattered(), { name: 'Arrange' });
    const initial = await fullState(page, canvasId);
    const geometry = async () =>
      (await storedItems(page, canvasId)).map((i) => [i.id, i.x, i.y, i.width, i.height, i.style]);
    const start = await geometry();
    const cards = () =>
      storedItems(page, canvasId).then((items) =>
        items.filter((i) => i.itemType === 'card').sort((a, b) => a.y - b.y || a.x - b.x),
      );

    await clickHeader(page);
    const depth = await undoDepth(page);
    await arrangeWith(page, 'grid');
    await expect(live(page)).toContainText('Arranged "Arrange me" as a grid. 5 cards moved.');
    expect(await undoDepth(page)).toBe(depth + 1);
    const grid = await geometry();
    // Three columns fit a 700 wide section; five cards fill two rows.
    const placed = await cards();
    const columns = [...new Set(placed.map((c) => c.x))].sort((a, b) => a - b);
    expect(columns).toHaveLength(3);
    expect(columns[1] - columns[0]).toBe(224);
    expect([...new Set(placed.map((c) => c.y))]).toHaveLength(2);
    const sec = (await storedItems(page, canvasId)).find((i) => i.id === SEC);
    for (const c of placed) {
      expect(c.x).toBeGreaterThanOrEqual(sec?.x ?? 0);
      expect(c.x + c.width).toBeLessThanOrEqual((sec?.x ?? 0) + (sec?.width ?? 0));
      expect(c.y + c.height).toBeLessThanOrEqual((sec?.y ?? 0) + (sec?.height ?? 0));
    }
    expect(styleOf(sec ?? { style: null }).layout).toBe('grid');

    // Undo puts every card back exactly; doing it again gives exactly the same grid.
    await page.keyboard.press('Control+z');
    await expect.poll(geometry).toEqual(start);
    expect(await fullState(page, canvasId)).toEqual(initial);
    await arrangeWith(page, 'grid');
    await expect.poll(geometry).toEqual(grid);

    // A column: one x for every card, in reading order (A and B share the top band; D, C and E the lower band, left to right).
    await arrangeWith(page, 'list');
    await expect(live(page)).toContainText('as a list');
    const column = await cards();
    expect(new Set(column.map((c) => c.x)).size).toBe(1);
    expect(column.map((c) => c.textPreview)).toEqual(['A', 'B', 'D', 'C', 'E']);

    // A row: one y for every card.
    await arrangeWith(page, 'row');
    const row = await cards();
    expect(new Set(row.map((c) => c.y)).size).toBe(1);
    expect(row.map((c) => c.textPreview)).toEqual(['A', 'B', 'D', 'C', 'E']);
  });

  test('a mind map needs connectors: with none it says so and changes nothing; with some it builds a tree from the selected card', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, scattered(), { name: 'Mind map' });
    await clickHeader(page);
    const before = await fullState(page, canvasId);
    const depth = await undoDepth(page);
    await arrangeWith(page, 'mindmap');
    await expect(live(page)).toContainText('No mind map');
    await expect(live(page)).toContainText('have no connectors between them. Nothing moved.');
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(before);
    expect(await undoDepth(page)).toBe(depth);

    // Join the cards: A (index 3) to B, C and D; B to E.
    const [, b, d, a, e, c] = ids as string[];
    await page.evaluate(
      async ({ canvas, pairs }) => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
        await ipc.createCanvasConnectors({
          workspaceId: ws?.id,
          canvasId: canvas,
          connectors: pairs.map(([from, to]) => ({ fromItemId: from, toItemId: to })),
        });
      },
      {
        canvas: canvasId,
        pairs: [
          [a, b],
          [a, c],
          [a, d],
          [b, e],
        ],
      },
    );
    await reload(page, 'Mind map');
    // Select card A, which becomes the root.
    const aCard = page.locator(`[data-item-id="${a}"]`);
    await aCard.click();
    const depth2 = await undoDepth(page);
    await arrangeWith(page, 'mindmap');
    await expect(live(page)).toContainText('as a mind map');
    expect(await undoDepth(page)).toBe(depth2 + 1);
    const items = await storedItems(page, canvasId);
    const at = (id: string) => items.find((i) => i.id === id) as (typeof items)[number];
    // The root is leftmost; its three neighbours are one column right; B's child E one more.
    expect(at(b).x).toBeGreaterThan(at(a).x);
    expect(at(c).x).toBe(at(b).x);
    expect(at(d).x).toBe(at(b).x);
    expect(at(e).x).toBeGreaterThan(at(b).x);
    // Undo brings it back exactly.
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => (await storedItems(page, canvasId)).find((i) => i.id === a)?.x)
      .toBe(40);
  });

  test('a locked card stays where it is and is reported', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, scattered(), { name: 'Locked arrange' });
    const [, , d] = ids as string[];
    await page.locator(`[data-item-id="${d}"]`).click();
    await page.keyboard.press('Control+Shift+l');
    await expect
      .poll(async () => (await storedItems(page, canvasId)).find((i) => i.id === d)?.isLocked)
      .toBe(true);
    const lockedBefore = (await storedItems(page, canvasId)).find((i) => i.id === d);
    await clickHeader(page);
    await arrangeWith(page, 'grid');
    await expect(live(page)).toContainText('1 locked');
    const lockedAfter = (await storedItems(page, canvasId)).find((i) => i.id === d);
    expect([lockedAfter?.x, lockedAfter?.y]).toEqual([lockedBefore?.x, lockedBefore?.y]);
    // No other card sits on it.
    const others = (await storedItems(page, canvasId)).filter(
      (i) => i.itemType === 'card' && i.id !== d,
    );
    for (const o of others) {
      const overlap =
        o.x < (lockedBefore?.x ?? 0) + 200 &&
        o.x + o.width > (lockedBefore?.x ?? 0) &&
        o.y < (lockedBefore?.y ?? 0) + 100 &&
        o.y + o.height > (lockedBefore?.y ?? 0);
      expect(overlap).toBe(false);
    }
  });

  test('every section action is in the command palette', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, scattered(), { name: 'Palette sections' });
    await clickHeader(page, 100, 20);
    const run = async (title: string) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type(title);
      await page.getByRole('option', { name: title, exact: true }).click();
    };
    await run('Canvas: arrange the section as a list');
    await expect(live(page)).toContainText('as a list');
    await clickHeader(page, 100, 20);
    await run('Canvas: section colour blue');
    await expect
      .poll(async () =>
        styleOf((await storedItems(page, canvasId)).find((i) => i.id === SEC) ?? { style: null }),
      )
      .toMatchObject({ color: 'blue' });
    await clickHeader(page, 100, 20);
    await run('Canvas: collapse or expand the selected section');
    await expect(page.locator(`[data-item-id="${SEC}"]`)).toHaveAttribute('data-collapsed', 'true');
    await clickHeader(page, 100, 20);
    await run('Canvas: rename the selected section');
    await expect(page.getByTestId('section-title-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await run('Canvas: show or hide layout suggestions');
    await expect(page.getByTestId('canvas-suggestions')).toBeVisible();
  });
});

test.describe('Layout suggestions', () => {
  /** Papers in the library with tags, and a canvas with a paper card for each. */
  async function paperCanvas(page: Page, name: string) {
    const papers = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const make = async (title: string, tags: string[] | null) => {
        const made = (await ipc.createItem({
          workspaceId: 'default-ws',
          itemType: 'book',
          title,
          creators: null,
          collectionIds: null,
          tags,
          extraFields: null,
        })) as { reference: { id: string } };
        return made.reference.id;
      };
      return [
        await make('Attention one', ['attention']),
        await make('Attention two', ['attention', 'memory']),
        await make('Attention three', ['attention']),
        await make('Unrelated', null),
      ];
    });
    const refs = papers.map((id, n) => ({
      itemType: 'reference',
      sourceType: 'reference',
      sourceId: id,
      sourceSnapshot: JSON.stringify({
        title: ['Attention one', 'Attention two', 'Attention three', 'Unrelated'][n],
      }),
      x: n * 300,
      y: n === 3 ? 600 : 0,
      width: 240,
      height: 120,
    }));
    return openCanvasWith(page, refs, { name });
  }

  test('suggestions say why, move nothing until accepted, and can be accepted and undone', async ({
    page,
  }) => {
    const external: string[] = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol === 'data:') {
        return route.continue();
      }
      external.push(route.request().url());
      return route.abort();
    });
    await openApp(page);
    const { canvasId } = await paperCanvas(page, 'Suggest');
    const initial = await fullState(page, canvasId);

    await page.getByTestId('canvas-suggestions-toggle').click();
    const panel = page.getByTestId('canvas-suggestions');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('These are suggestions, not findings');
    await expect(panel.getByTestId('canvas-suggestion')).toHaveCount(1);
    await expect(panel.getByTestId('suggestion-reason')).toHaveText(
      '3 cards share the tag attention.',
    );
    // Looking at a suggestion changes nothing.
    await panel.getByTestId('canvas-suggestion').hover();
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(initial);

    // Accept: a section called "attention" with the three papers in it.
    const depth = await undoDepth(page);
    await panel.getByTestId('suggestion-accept').click();
    await expect(live(page)).toContainText('Made the section "attention" with 3 cards.');
    expect(await undoDepth(page)).toBe(depth + 1);
    const items = await storedItems(page, canvasId);
    const made = items.find((i) => i.itemType === 'section');
    expect(made).toBeDefined();
    const inside = items.filter((i) => i.parentItemId === made?.id);
    expect(inside).toHaveLength(3);
    // The unrelated paper did not move.
    expect(items.find((i) => i.y === 600)?.parentItemId).toBeNull();
    // One undo takes the whole thing back.
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(4);
    expect(await fullState(page, canvasId)).toEqual(initial);
    expect(external).toEqual([]);
  });

  test('a rejected suggestion is remembered after a reload, and can be offered again', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, name } = await paperCanvas(page, 'Reject');
    const initial = await fullState(page, canvasId);
    await page.getByTestId('canvas-suggestions-toggle').click();
    const panel = page.getByTestId('canvas-suggestions');
    await panel.getByTestId('suggestion-reject').click();
    await expect(live(page)).toContainText('Rejected the suggestion');
    await expect(panel.getByTestId('canvas-suggestion')).toHaveCount(0);
    await expect(panel.getByTestId('canvas-rejected')).toContainText('Rejected (1)');
    // Rejecting changes nothing on the canvas.
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(initial);
    const stored = await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return ((await ipc.getCanvas(id)) as { settings: string }).settings;
    }, canvasId);
    expect(JSON.parse(stored).dismissed).toHaveLength(1);

    // Reload: still rejected.
    await reload(page, name);
    await page.getByTestId('canvas-suggestions-toggle').click();
    await expect(page.getByTestId('canvas-suggestion')).toHaveCount(0);
    await expect(page.getByTestId('canvas-rejected')).toContainText('Rejected (1)');

    // Offer it again.
    await page.getByTestId('suggestion-restore').click();
    await expect(page.getByTestId('canvas-suggestion')).toHaveCount(1);
    await expect(page.getByTestId('canvas-rejected')).toHaveCount(0);
  });

  test('Accept all makes every section in one undo step, and Reject all rejects every suggestion without changing the canvas', async ({
    page,
  }) => {
    await openApp(page);
    const papers = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const out: string[] = [];
      for (const [tag, count] of [
        ['attention', 3],
        ['ocean', 3],
      ] as const) {
        for (let n = 0; n < count; n++) {
          const made = (await ipc.createItem({
            workspaceId: 'default-ws',
            itemType: 'book',
            title: `${tag} ${n}`,
            creators: null,
            collectionIds: null,
            tags: [tag],
            extraFields: null,
          })) as { reference: { id: string } };
          out.push(made.reference.id);
        }
      }
      return out;
    });
    const { canvasId } = await openCanvasWith(
      page,
      papers.map((id, n) => ({
        itemType: 'reference',
        sourceType: 'reference',
        sourceId: id,
        sourceSnapshot: JSON.stringify({
          title: `${n < 3 ? 'attention' : 'ocean'} ${n % 3}`,
        }),
        x: (n % 3) * 300,
        y: n < 3 ? 0 : 400,
        width: 240,
        height: 120,
      })),
      { name: 'Two groups' },
    );
    const initial = await fullState(page, canvasId);
    await page.getByTestId('canvas-suggestions-toggle').click();
    const panel = page.getByTestId('canvas-suggestions');
    await expect(panel.getByTestId('canvas-suggestion')).toHaveCount(2);

    // Reject all: both are remembered, nothing on the canvas changes.
    await panel.getByTestId('canvas-suggestions-reject-all').click();
    await expect(live(page)).toContainText('Rejected 2 suggestions');
    await expect(panel.getByTestId('canvas-rejected')).toContainText('Rejected (2)');
    await waitForWrites(page);
    expect(await fullState(page, canvasId)).toEqual(initial);
    await panel.getByTestId('suggestion-restore').first().click();
    await panel.getByTestId('suggestion-restore').first().click();
    await expect(panel.getByTestId('canvas-suggestion')).toHaveCount(2);

    // Accept all: two sections, six cards in them, one undo step.
    const depth = await undoDepth(page);
    await panel.getByTestId('canvas-suggestions-accept-all').click();
    await expect(live(page)).toContainText('Made 2 sections');
    expect(await undoDepth(page)).toBe(depth + 1);
    const items = await storedItems(page, canvasId);
    const sections = items.filter((i) => i.itemType === 'section');
    expect(sections).toHaveLength(2);
    expect(items.filter((i) => i.parentItemId).length).toBe(6);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(6);
    expect(await fullState(page, canvasId)).toEqual(initial);
  });

  test('locked cards are never moved or grouped by a suggestion', async ({ page }) => {
    await openApp(page);
    const { canvasId, ids } = await paperCanvas(page, 'Locked suggest');
    await page.locator(`[data-item-id="${ids[0]}"]`).click();
    await page.keyboard.press('Control+Shift+l');
    await expect
      .poll(async () => (await storedItems(page, canvasId)).find((i) => i.id === ids[0])?.isLocked)
      .toBe(true);
    await page.getByTestId('canvas-suggestions-toggle').click();
    // Two unlocked papers are fewer than the three a suggestion needs.
    await expect(page.getByTestId('canvas-suggestions-none')).toBeVisible();
  });

  test('a canvas with sections and suggestions open passes axe in light and dark', async ({
    page,
  }) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await openApp(page);
      await openCanvasWith(
        page,
        [
          section({ style: '{"color":"green"}' }),
          member(30, 70, 'One'),
          member(260, 70, 'Two'),
          section({
            id: 'section-2',
            x: 700,
            y: 0,
            width: 300,
            height: 300,
            content: 'Shut',
            style: '{"color":"purple","collapsed":true}',
          }),
          { ...member(720, 80, 'Hidden', 'section-2') },
        ],
        { name: `Axe ${scheme}` },
      );
      await clickHeader(page);
      await scan(page);
      await page.getByTestId('canvas-suggestions-toggle').click();
      await expect(page.getByTestId('canvas-suggestions')).toBeVisible();
      await scan(page);
    }
  });
});

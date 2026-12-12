// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';
import { openPageFromSidebar } from './helpers/editor';

const HOME = 'Welcome to Notebarn';

interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

const surface = (page: Page) => page.getByTestId('canvas-surface');

async function viewport(page: Page): Promise<Viewport> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return page.evaluate(
    () =>
      (window as unknown as { __notebarn_canvas_debug: { viewport: Viewport } })
        .__notebarn_canvas_debug.viewport,
  );
}

/**
 * Creates a canvas with the given items, connectors (`from` and `to` are item positions in
 * `items`) and saved view, and opens it.
 */
async function openCanvasWith(
  page: Page,
  items: Record<string, unknown>[],
  view: Viewport | null = { x: 40, y: 40, zoom: 1 },
  connectors: { from: number; to: number; [field: string]: unknown }[] = [],
): Promise<{ canvasId: string; ids: string[]; workspaceId: string }> {
  const created = await page.evaluate(
    async ({ items: list, view: v, links }) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const canvas = (await ipc.createCanvas({ workspaceId: ws?.id, name: 'Engine test' })) as {
        id: string;
      };
      const made = (await ipc.createCanvasItems({
        workspaceId: ws?.id,
        canvasId: canvas.id,
        items: list,
      })) as { id: string }[];
      if (links.length > 0) {
        await ipc.createCanvasConnectors({
          workspaceId: ws?.id,
          canvasId: canvas.id,
          connectors: links.map(({ from, to, ...rest }) => ({
            ...rest,
            fromItemId: made[from]?.id,
            toItemId: made[to]?.id,
          })),
        });
      }
      if (v) await ipc.updateCanvas(canvas.id, { viewport: JSON.stringify(v) });
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
      return { canvasId: canvas.id, ids: made.map((m) => m.id), workspaceId: ws?.id ?? '' };
    },
    { items, view, links: connectors },
  );
  await page.getByTestId('sidebar-canvases').getByText('Engine test').click();
  await expect(surface(page)).toBeVisible();
  return created;
}

const card = (x: number, y: number, text = `Card at ${x}`) => ({
  itemType: 'card',
  x,
  y,
  width: 200,
  height: 100,
  textPreview: text,
});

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

test.describe('Canvas engine', () => {
  test('pans with the wheel, Space-drag and middle-drag, and zooms about the cursor', async ({
    page,
  }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0), card(400, 0)]);
    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    await page.mouse.move(box.x + 300, box.y + 200);

    const before = await viewport(page);
    await page.mouse.wheel(120, 80);
    const panned = await viewport(page);
    expect(panned.x).toBeCloseTo(before.x - 120, 0);
    expect(panned.y).toBeCloseTo(before.y - 80, 0);
    expect(panned.zoom).toBe(before.zoom);

    // Ctrl+wheel zooms and keeps the world point under the cursor in place.
    const cursor = { x: 300, y: 200 };
    const worldBefore = {
      x: (cursor.x - panned.x) / panned.zoom,
      y: (cursor.y - panned.y) / panned.zoom,
    };
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -60);
    await page.keyboard.up('Control');
    const zoomed = await viewport(page);
    expect(zoomed.zoom).toBeGreaterThan(panned.zoom);
    expect((cursor.x - zoomed.x) / zoomed.zoom).toBeCloseTo(worldBefore.x, 1);
    expect((cursor.y - zoomed.y) / zoomed.zoom).toBeCloseTo(worldBefore.y, 1);

    // Space + drag on empty space pans.
    await surface(page).focus();
    await page.keyboard.down('Space');
    await page.mouse.move(box.x + 600, box.y + 500);
    await page.mouse.down();
    await page.mouse.move(box.x + 650, box.y + 540, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const spaced = await viewport(page);
    expect(spaced.x - zoomed.x).toBeCloseTo(50, 0);
    expect(spaced.y - zoomed.y).toBeCloseTo(40, 0);

    // Middle button drag pans too.
    await page.mouse.move(box.x + 600, box.y + 500);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(box.x + 570, box.y + 480, { steps: 3 });
    await page.mouse.up({ button: 'middle' });
    const middled = await viewport(page);
    expect(middled.x - spaced.x).toBeCloseTo(-30, 0);
  });

  test('a macOS trackpad pinch (gesture events) zooms about the fingers', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0)], { x: 0, y: 0, zoom: 1 });
    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    // WebKit sends gesturestart and gesturechange with a scale; Chromium has no GestureEvent,
    // so plain events carrying the same fields drive the same handler. Not a real trackpad.
    await page.evaluate(
      ({ x, y }) => {
        const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
        const fire = (type: string, scale: number) => {
          const e = new Event(type, { bubbles: true, cancelable: true });
          Object.assign(e, { scale, clientX: x, clientY: y });
          el.dispatchEvent(e);
        };
        fire('gesturestart', 1);
        fire('gesturechange', 1.5);
        fire('gesturechange', 2);
        fire('gestureend', 2);
      },
      { x: box.x + 200, y: box.y + 100 },
    );
    const v = await viewport(page);
    expect(v.zoom).toBeCloseTo(2, 9);
    // The world point under the fingers, (200, 100) at 100 %, stays there.
    expect((200 - v.x) / v.zoom).toBeCloseTo(200, 6);
    expect((100 - v.y) / v.zoom).toBeCloseTo(100, 6);
  });

  test('a connector is drawn on the canvas layer and a click on it selects it', async ({
    page,
  }) => {
    await openApp(page);
    // A straight line from (200, 50) to (400, 50) in world units; at 100 % with the view at
    // (40, 40) its middle is at (340, 90) on screen.
    await openCanvasWith(page, [card(0, 0, 'Left'), card(400, 0, 'Right')], undefined, [
      { from: 0, to: 1, fromSide: 'right', toSide: 'left', route: 'straight' },
    ]);
    await viewport(page);
    const pixel = (x: number, y: number) =>
      page.evaluate(
        ({ x: px, y: py }) => {
          const c = document.querySelector(
            '[data-testid="canvas-surface"] > canvas',
          ) as HTMLCanvasElement;
          const dpr = c.width / c.clientWidth;
          const d = c.getContext('2d')?.getImageData(px * dpr, py * dpr, 1, 1).data;
          return d ? Array.from(d) : [];
        },
        { x, y },
      );
    const drawn = await page.evaluate(
      () =>
        (window as unknown as { __notebarn_canvas_debug: { connectorsDrawn: number } })
          .__notebarn_canvas_debug.connectorsDrawn,
    );
    expect(drawn).toBe(1);
    const before = await pixel(340, 90);
    expect(before[3]).toBeGreaterThan(0);

    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    await page.mouse.click(box.x + 340, box.y + 92);
    await expect(page.getByTestId('canvas-live')).toHaveText(
      'Selected connector from Left to Right.',
    );
    await viewport(page);
    const selected = await page.evaluate(
      () =>
        (window as unknown as { __notebarn_canvas_debug: { selectedConnectorId: string | null } })
          .__notebarn_canvas_debug.selectedConnectorId,
    );
    expect(selected).not.toBeNull();
    expect(await pixel(340, 90)).not.toEqual(before);

    // Empty space clears it.
    await page.mouse.click(box.x + 340, box.y + 400);
    await expect(page.getByTestId('canvas-live')).toHaveText('Selection cleared.');
  });

  test('zooms, resets and fits from the keyboard and the toolbar, within 10 % to 400 %', async ({
    page,
  }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0), card(3000, 2000)]);
    await surface(page).focus();
    await page.keyboard.press('0');
    expect((await viewport(page)).zoom).toBe(1);
    await page.keyboard.press('+');
    expect((await viewport(page)).zoom).toBeCloseTo(1.2, 6);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    expect((await viewport(page)).zoom).toBeCloseTo(1 / 1.2, 6);
    for (let i = 0; i < 20; i++) await page.keyboard.press('-');
    expect((await viewport(page)).zoom).toBe(0.1);
    await page.getByTestId('canvas-zoom-level').click();
    expect((await viewport(page)).zoom).toBe(1);
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
    expect((await viewport(page)).zoom).toBe(4);
    await expect(page.getByTestId('canvas-zoom-level')).toHaveText('400 %');

    // Fit all shows both cards; with reduced motion it is instant.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await surface(page).focus();
    await page.keyboard.press('Shift+Digit1');
    const fitted = await viewport(page);
    const size = (await surface(page).boundingBox()) as { width: number; height: number };
    for (const [x, y] of [
      [0, 0],
      [3200, 2100],
    ] as const) {
      expect(x * fitted.zoom + fitted.x).toBeGreaterThanOrEqual(0);
      expect(x * fitted.zoom + fitted.x).toBeLessThanOrEqual(size.width);
      expect(y * fitted.zoom + fitted.y).toBeGreaterThanOrEqual(0);
      expect(y * fitted.zoom + fitted.y).toBeLessThanOrEqual(size.height);
    }
    await expect(page.getByTestId('canvas-live')).toContainText('Showing all 2 items');

    // Fit selection needs a selection, says so, then frames the selected card.
    await page.getByRole('button', { name: 'Zoom to fit selection' }).click();
    await expect(page.getByTestId('canvas-live')).toContainText('Select an item first');
    await surface(page).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Digit2');
    const framed = await viewport(page);
    expect(framed.zoom).toBeGreaterThan(fitted.zoom);
  });

  test('arrow keys move the selection to the nearest item and Enter edits a card', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(page, [
      card(0, 0, 'Top left'),
      card(300, 0, 'Top right'),
      card(0, 250, 'Bottom left'),
    ]);
    await surface(page).focus();
    await expect(surface(page)).toBeFocused();
    // With nothing selected, the first arrow picks the item nearest the middle of the screen.
    await page.keyboard.press('ArrowRight');
    const live = page.getByTestId('canvas-live');
    await expect(live).toContainText('Selected Card: Top right. 2 of 3.');
    await page.keyboard.press('ArrowLeft');
    await expect(live).toContainText('Selected Card: Top left. 1 of 3.');
    await page.keyboard.press('ArrowRight');
    await expect(live).toContainText('Selected Card: Top right. 2 of 3.');
    await page.keyboard.press('Escape');
    await expect(live).toContainText('Selection cleared');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await expect(live).toContainText('Selected Card: Bottom left. 3 of 3.');
    await expect(page.getByTestId('canvas-selection')).toBeVisible();

    // Enter mounts the editor on this card only; typing is saved as its text.
    await page.keyboard.press('Enter');
    const editor = page.getByTestId('canvas-card-editor');
    await expect(editor).toHaveCount(1);
    await expect(editor.locator('.ProseMirror')).toContainText('Bottom left');
    await page.keyboard.type(' and more');
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(surface(page)).toBeFocused();
    await expect
      .poll(
        async () =>
          page.evaluate(async (id) => {
            const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
            const all = (await ipc.listCanvasContents(
              (
                (await ipc.listCanvases(
                  ((await ipc.listWorkspaces()) as { id: string }[])[0]?.id,
                )) as { id: string; name: string }[]
              ).find((c) => c.name === 'Engine test')?.id,
            )) as { items: { id: string; textPreview: string | null }[] };
            return all.items.find((i) => i.id === id)?.textPreview ?? '';
          }, ids[2]),
        { timeout: 5000 },
      )
      .toBe('Bottom left and more');
  });

  test('a card drags with the mouse, snaps to its neighbour, moves freely with Alt, and Escape cancels', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids } = await openCanvasWith(page, [card(0, 0), card(0, 300)], {
      x: 0,
      y: 0,
      zoom: 1,
    });
    const stored = async () =>
      page.evaluate(async (id) => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        const c = (await ipc.listCanvasContents(id)) as { items: { x: number; y: number }[] };
        return c.items.map((i) => [i.x, i.y]);
      }, canvasId);
    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    const second = page.locator(`[data-item-id="${ids[1]}"]`);
    await expect(second).toBeVisible();

    // Dropped 4 px right of the first card's left edge: snaps back to x = 0.
    await page.mouse.move(box.x + 50, box.y + 350);
    await page.mouse.down();
    await page.mouse.move(box.x + 54, box.y + 380, { steps: 6 });
    await page.mouse.up();
    await expect.poll(stored).toEqual([
      [0, 0],
      [0, 330],
    ]);
    await expect(page.getByTestId('canvas-live')).toContainText('Moved');

    // With Alt held it lands exactly where it was dropped.
    await page.mouse.move(box.x + 50, box.y + 380);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(box.x + 54, box.y + 390, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(stored).toEqual([
      [0, 0],
      [4, 340],
    ]);

    // Escape during a drag puts it back and writes nothing.
    await page.mouse.move(box.x + 60, box.y + 390);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, box.y + 500, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await stored()).toEqual([
      [0, 0],
      [4, 340],
    ]);
    await expect(second).toHaveCSS('left', '4px');
  });

  test('the minimap moves the view by mouse and keyboard and can be hidden', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0), card(6000, 4000)], { x: 0, y: 0, zoom: 1 });
    const minimap = page.getByTestId('canvas-minimap');
    await expect(minimap).toBeVisible();
    const before = await viewport(page);
    const mb = (await minimap.boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    await page.mouse.click(mb.x + mb.width - 12, mb.y + mb.height - 12);
    const clicked = await viewport(page);
    expect(clicked.x).toBeLessThan(before.x - 1000);
    expect(clicked.y).toBeLessThan(before.y - 1000);

    await minimap.focus();
    await page.keyboard.press('ArrowLeft');
    const nudged = await viewport(page);
    expect(nudged.x).toBeGreaterThan(clicked.x);

    await page.getByRole('button', { name: 'Minimap' }).click();
    await expect(minimap).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Minimap' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  test('the items list reads in order, selects with Enter, and the view is saved and restored', async ({
    page,
  }) => {
    await openApp(page);
    await openCanvasWith(page, [
      card(400, 0, 'Second'),
      card(0, 0, 'First'),
      card(0, 500, 'Third'),
    ]);
    await page.getByRole('button', { name: 'Items list' }).click();
    const list = page.getByTestId('canvas-outline-list');
    await expect(page.getByTestId('canvas-outline-item')).toHaveText([/First/, /Second/, /Third/]);
    await list.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('canvas-live')).toContainText('Selected Card: Third. 3 of 3.');
    await expect(page.getByTestId('canvas-outline-item').nth(2)).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // The view is saved shortly after a change and comes back when the canvas reopens.
    await surface(page).focus();
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    const saved = await viewport(page);
    await page.waitForTimeout(700);
    await openPageFromSidebar(page, HOME);
    await page.getByTestId('sidebar-canvases').getByText('Engine test').click();
    await expect(surface(page)).toBeVisible();
    const restored = await viewport(page);
    expect(restored.zoom).toBeCloseTo(saved.zoom, 9);
    expect(restored.x).toBeCloseTo(saved.x, 6);
    expect(restored.y).toBeCloseTo(saved.y, 6);
  });

  test('every item type renders, source problems show in words, and far out cards are drawn, not mounted', async ({
    page,
  }) => {
    await openApp(page);
    const sources = await page.evaluate(async () => {
      const w = window as unknown as {
        __notebarn_ipc: Ipc;
        __notebarn_mock_store__: { canvases: { registerBlob(id: string, url: string): void } };
      };
      const ipc = w.__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const pageRow = (await ipc.createPage({
        workspaceId: ws?.id,
        parentPageId: null,
        title: 'Linked page',
        icon: null,
        coverUrl: null,
        position: null,
      })) as { id: string };
      const nested = (await ipc.createCanvas({ workspaceId: ws?.id, name: 'Inner canvas' })) as {
        id: string;
      };
      const db = (await ipc.createDatabase({ workspaceId: ws?.id, name: 'Linked database' })) as {
        id: string;
      };
      const paper = (await ipc.createItem({
        workspaceId: ws?.id,
        itemType: 'journalArticle',
        title: 'Trashed paper',
        abstractText: null,
        publicationTitle: null,
        date: '2021',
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
      })) as { reference: { id: string } };
      w.__notebarn_mock_store__.canvases.registerBlob(
        'img-1',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mN4+PbH74/HGSAUAE0fCvMnTcejAAAAAElFTkSuQmCC',
      );
      return { page: pageRow.id, nested: nested.id, db: db.id, paper: paper.reference.id };
    });
    const linked = (
      itemType: string,
      sourceType: string,
      sourceId: string,
      x: number,
      y: number,
      extra = {},
    ) => ({
      itemType,
      sourceType,
      sourceId,
      sourceSnapshot: JSON.stringify({
        title: `${itemType} title`,
        quote: 'A quoted line',
        pageNumber: 14,
      }),
      x,
      y,
      width: 220,
      height: 140,
      ...extra,
    });
    const { ids } = await openCanvasWith(
      page,
      [
        card(0, 0, 'Plain card'),
        linked('note', 'page', sources.page, 260, 0),
        linked('reference', 'reference', sources.paper, 520, 0),
        linked('highlight', 'annotation', 'gone-annotation', 780, 0),
        linked('image', 'blob', 'img-1', 0, 200),
        linked('database_view', 'database', sources.db, 260, 200),
        { itemType: 'section', x: 520, y: 200, width: 220, height: 140, content: 'A section' },
        {
          itemType: 'sticky',
          x: 780,
          y: 200,
          width: 140,
          height: 140,
          textPreview: 'Sticky words',
        },
        { itemType: 'shape', x: 0, y: 400, width: 140, height: 100, style: '{"shape":"diamond"}' },
        { itemType: 'text', x: 260, y: 400, width: 200, height: 60, textPreview: 'Loose text' },
        linked('canvas', 'canvas', sources.nested, 520, 400),
      ],
      { x: 20, y: 20, zoom: 1 },
    );
    expect(ids).toHaveLength(11);
    const cards = page.getByTestId('canvas-card');
    await expect(cards).toHaveCount(11);
    for (const type of [
      'card',
      'note',
      'reference',
      'highlight',
      'image',
      'database_view',
      'section',
      'sticky',
      'shape',
      'text',
      'canvas',
    ]) {
      await expect(
        page.locator(`[data-testid="canvas-card"][data-item-type="${type}"]`),
      ).toHaveCount(1);
    }
    await expect(page.locator('[data-item-type="image"] img')).toHaveAttribute(
      'src',
      /^data:image\/png/,
    );
    await expect(page.locator('[data-item-type="highlight"]')).toContainText('p. 14');

    // The annotation never existed: "Source missing". The paper goes to the Trash: "In Trash".
    const highlight = page.locator('[data-item-type="highlight"]');
    await expect(highlight.getByTestId('source-badge')).toHaveText('Source missing');
    await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      await ipc.deleteItem(id);
    }, sources.paper);
    await expect(
      page.locator('[data-item-type="reference"]').getByTestId('source-badge'),
    ).toContainText('In Trash');
    await expect(page.locator('[data-item-type="note"] [data-testid="source-badge"]')).toHaveCount(
      0,
    );

    // Far out, nothing is mounted: cards are drawn on the canvas.
    await surface(page).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('-');
    await expect(page.getByTestId('canvas-view')).toHaveAttribute('data-low-detail', 'true');
    await expect(cards).toHaveCount(0);
    // Clicking where a card is drawn still selects it.
    const v = await viewport(page);
    const box = (await surface(page).boundingBox()) as { x: number; y: number };
    await page.mouse.click(box.x + v.x + 100 * v.zoom, box.y + v.y + 50 * v.zoom);
    await expect(page.getByTestId('canvas-live')).toContainText('Plain card');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the canvas, its toolbar, minimap and items list pass axe (${scheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openApp(page);
      await openCanvasWith(page, [card(0, 0, 'One'), card(300, 0, 'Two')]);
      await page.getByRole('button', { name: 'Items list' }).click();
      await surface(page).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('canvas-selection')).toBeVisible();
      await scan(page);
    });
  }

  test('rendering a 2,000-card canvas makes no request outside the app', async ({ page }) => {
    const external: string[] = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (
        url.hostname === '127.0.0.1' ||
        url.hostname === 'localhost' ||
        url.protocol === 'data:'
      ) {
        return route.continue();
      }
      external.push(route.request().url());
      return route.abort();
    });
    await openApp(page);
    await page.evaluate(async () => {
      const w = window as unknown as {
        __notebarn_ipc: Ipc;
        __notebarn_mock_store__: {
          canvases: { seedBench(ws: string, n: number, c: number): string };
        };
      };
      const [ws] = (await w.__notebarn_ipc.listWorkspaces()) as { id: string }[];
      w.__notebarn_mock_store__.canvases.seedBench(ws?.id ?? '', 2000, 1400);
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    });
    await page.getByTestId('sidebar-canvases').getByText('Benchmark: 2000 cards').click();
    await surface(page).focus();
    await page.keyboard.press('0');
    await expect(page.locator('[data-testid="canvas-card"]').first()).toBeVisible();
    await page.mouse.wheel(800, 400);
    await page.keyboard.press('Shift+Digit1');
    await page.waitForTimeout(500);
    expect(external).toEqual([]);
  });
});

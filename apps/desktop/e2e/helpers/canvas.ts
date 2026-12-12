// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page } from '@playwright/test';

export type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

export interface StoredItem {
  id: string;
  itemType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  orderKey: string;
  groupId: string | null;
  isLocked: boolean;
  textPreview: string | null;
  parentItemId: string | null;
  sourceId: string | null;
  sourceType: string | null;
  sourceSnapshot: string | null;
  style: string | null;
  deletedAt: string | null;
}

export interface StoredConnector {
  id: string;
  fromItemId: string;
  toItemId: string;
  fromSide: string;
  toSide: string;
  route: string;
  label: string | null;
  arrowEnd: string;
  arrowStart: string;
  lineStyle: string;
  color: string | null;
}

export const surface = (page: Page) => page.getByTestId('canvas-surface');
export const live = (page: Page) => page.getByTestId('canvas-live');

/** One card at a world position. */
export const card = (x: number, y: number, text = `Card at ${x}`) => ({
  itemType: 'card',
  x,
  y,
  width: 200,
  height: 100,
  textPreview: text,
});

/**
 * Creates a canvas with the given items, connectors (`from` and `to` are positions in `items`)
 * and saved view, and opens it from the sidebar.
 */
export async function openCanvasWith(
  page: Page,
  items: Record<string, unknown>[],
  options: {
    name?: string;
    view?: { x: number; y: number; zoom: number } | null;
    connectors?: { from: number; to: number; [field: string]: unknown }[];
  } = {},
): Promise<{ canvasId: string; ids: string[]; workspaceId: string; name: string }> {
  const name = options.name ?? 'Interaction test';
  // The view starts below the two toolbars along the top, so no test presses under one.
  const view = options.view === undefined ? { x: 40, y: 120, zoom: 1 } : options.view;
  const created = await page.evaluate(
    async ({ list, v, links, canvasName }) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const canvas = (await ipc.createCanvas({ workspaceId: ws?.id, name: canvasName })) as {
        id: string;
      };
      const made =
        list.length > 0
          ? ((await ipc.createCanvasItems({
              workspaceId: ws?.id,
              canvasId: canvas.id,
              items: list,
            })) as { id: string }[])
          : [];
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
    { list: items, v: view, links: options.connectors ?? [], canvasName: name },
  );
  await openCanvasFromSidebar(page, name);
  return { ...created, name };
}

export async function openCanvasFromSidebar(page: Page, name: string): Promise<void> {
  await page.getByTestId('sidebar-canvases').getByText(name, { exact: true }).click();
  await expect(surface(page)).toBeVisible();
}

/** Live items of a canvas as stored (read through the same IPC the app uses). */
export async function storedItems(page: Page, canvasId: string): Promise<StoredItem[]> {
  return page.evaluate(async (id) => {
    const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
    const c = (await ipc.listCanvasContents(id)) as { items: StoredItem[] };
    return c.items;
  }, canvasId);
}

export async function storedConnectors(page: Page, canvasId: string): Promise<StoredConnector[]> {
  return page.evaluate(async (id) => {
    const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
    const c = (await ipc.listCanvasContents(id)) as { connectors: StoredConnector[] };
    return c.connectors;
  }, canvasId);
}

/** Positions of every live item, in item order of creation, as `[x, y]`. */
export async function positions(page: Page, canvasId: string): Promise<number[][]> {
  const items = await storedItems(page, canvasId);
  return items
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => [i.x, i.y]);
}

/** The screen centre of a card, from its element. The card must be mounted and visible. */
export async function centreOf(page: Page, id: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(`[data-item-id="${id}"]`).boundingBox();
  if (!box) throw new Error(`Card ${id} is not on screen.`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drags a card by mouse from its centre by `dx`, `dy` screen pixels. */
export async function dragCard(page: Page, id: string, dx: number, dy: number): Promise<void> {
  const c = await centreOf(page, id);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + dx, c.y + dy, { steps: 6 });
  await page.mouse.up();
}

/** Clicks a card to select it and leaves keyboard focus on the canvas. */
export async function selectCard(page: Page, id: string): Promise<void> {
  const c = await centreOf(page, id);
  await page.mouse.click(c.x, c.y);
}

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

type DebugWindow = {
  __notebarn_canvas_debug: { viewport: CanvasViewport; selection: string[]; tool: string };
};

/** Waits for the next frame, so the page has drawn what was just done. */
async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}

export async function viewportOf(page: Page): Promise<CanvasViewport> {
  await nextFrame(page);
  return page.evaluate(() => (window as unknown as DebugWindow).__notebarn_canvas_debug.viewport);
}

export async function selectionOf(page: Page): Promise<string[]> {
  await nextFrame(page);
  return page.evaluate(() => [
    ...(window as unknown as DebugWindow).__notebarn_canvas_debug.selection,
  ]);
}

export async function activeTool(page: Page): Promise<string> {
  await nextFrame(page);
  return page.evaluate(() => (window as unknown as DebugWindow).__notebarn_canvas_debug.tool);
}

/** Where a world point is on the page, at the current view. */
export async function worldToPage(
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const box = await surface(page).boundingBox();
  if (!box) throw new Error('The canvas is not on screen.');
  const v = await viewportOf(page);
  return { x: box.x + v.x + x * v.zoom, y: box.y + v.y + y * v.zoom };
}

/** One stored item by id. */
export async function stored(page: Page, canvasId: string, id: string): Promise<StoredItem> {
  const item = (await storedItems(page, canvasId)).find((i) => i.id === id);
  if (!item) throw new Error(`Item ${id} is not on the canvas.`);
  return item;
}

/** Every stored item as `[x, y, width, height]`, by id. */
export async function geometry(page: Page, canvasId: string): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {};
  for (const i of await storedItems(page, canvasId)) out[i.id] = [i.x, i.y, i.width, i.height];
  return out;
}

/** Drags with the left button from one page point to another. */
export async function dragBetween(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** Closes the canvas and opens it again from the sidebar, so only stored data is shown. */
export async function reopen(page: Page, name: string, otherName = 'Reopen helper'): Promise<void> {
  await openCanvasFromSidebar(page, otherName).catch(() => undefined);
  await openCanvasFromSidebar(page, name);
}

type Row = Record<string, unknown>;

/**
 * Every stored field of every live item and connector, sorted by id, without the fields a write
 * is meant to change (the clock and the update time) and, when asked, the text preview.
 */
export async function fullState(
  page: Page,
  canvasId: string,
  options: { withText?: boolean } = {},
): Promise<{ items: Row[]; connectors: Row[] }> {
  return page.evaluate(
    async ({ id, withText }) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const c = (await ipc.listCanvasContents(id)) as { items: Row[]; connectors: Row[] };
      const strip = (r: Row) => {
        const { hlc, updatedAt, ...rest } = r;
        if (!withText) delete rest.textPreview;
        return rest;
      };
      const byId = (a: Row, b: Row) => (String(a.id) < String(b.id) ? -1 : 1);
      return {
        items: c.items.map(strip).sort(byId),
        connectors: c.connectors.map(strip).sort(byId),
      };
    },
    { id: canvasId, withText: options.withText === true },
  );
}

/** The canvas edits and history of the open canvas, for steps that other tests cover by gesture. */
export interface TestEdits {
  history: { undoDepth: number; redoDepth: number };
  flush(): Promise<unknown>;
  reroute(id: string, end: 'from' | 'to', itemId: string, side?: string): Promise<boolean>;
  labelConnector(id: string, label: string): Promise<boolean>;
  deleteConnector(id: string): Promise<void>;
}

export async function waitForWrites(page: Page): Promise<void> {
  await page.evaluate(() =>
    (window as unknown as { __notebarn_canvas_edits: TestEdits }).__notebarn_canvas_edits.flush(),
  );
}

export async function undoDepth(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { __notebarn_canvas_edits: TestEdits }).__notebarn_canvas_edits.history
        .undoDepth,
  );
}

export async function redoDepth(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { __notebarn_canvas_edits: TestEdits }).__notebarn_canvas_edits.history
        .redoDepth,
  );
}

/** Creates a canvas with items and connectors without opening it, and returns its id. */
export async function createCanvasWith(
  page: Page,
  name: string,
  items: Record<string, unknown>[] = [],
): Promise<{ canvasId: string; ids: string[] }> {
  const created = await page.evaluate(
    async ({ list, canvasName }) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const canvas = (await ipc.createCanvas({ workspaceId: ws?.id, name: canvasName })) as {
        id: string;
      };
      const made =
        list.length > 0
          ? ((await ipc.createCanvasItems({
              workspaceId: ws?.id,
              canvasId: canvas.id,
              items: list,
            })) as { id: string }[])
          : [];
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
      return { canvasId: canvas.id, ids: made.map((m) => m.id) };
    },
    { list: items, canvasName: name },
  );
  return created;
}

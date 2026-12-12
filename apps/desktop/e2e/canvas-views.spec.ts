// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  card,
  type Ipc,
  live,
  openCanvasWith,
  selectionOf,
  storedItems,
  surface,
} from './helpers/canvas';
import { openApp } from './helpers/database';

/**
 * Prompt 4.6: the same canvas items shown as a table, as a graph, and built from a collection,
 * without copying anything.
 */

const SEC = 'section-views';

const section = {
  id: SEC,
  itemType: 'section',
  x: 0,
  y: 0,
  width: 460,
  height: 220,
  content: 'Methods',
};

const member = (x: number, y: number, text: string) => ({
  ...card(x, y, text),
  parentItemId: SEC,
});

/** Selects cards by clicking each with Shift held (the first plain, so it replaces the selection). */
async function selectCards(page: Page, ids: string[]): Promise<void> {
  for (const [n, id] of ids.entries()) {
    await page
      .locator(`[data-item-id="${id}"]`)
      .click({ modifiers: n === 0 ? [] : ['Shift'], position: { x: 20, y: 20 } });
  }
}

async function scan(page: Page, within: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include(within)
    .analyze();
  const summary = violations.map(
    (v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(summary, summary.join('\n')).toEqual([]);
}

const tab = (page: Page, name: RegExp | string) => page.getByRole('tab', { name });

/** The ids of the hidden databases behind selection tables (the preview's own registry). */
const selectionDatabases = (page: Page) =>
  page.evaluate(() => {
    const store = (
      window as unknown as {
        __notebarn_mock_store__: { databases: { selections: Map<string, unknown> } };
      }
    ).__notebarn_mock_store__;
    return [...store.databases.selections.keys()];
  });

test.describe('Open selection as table', () => {
  test('a table of exactly the selected items, live, read-only, revealing items, discarded on close', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId, ids, name } = await openCanvasWith(
      page,
      [
        section,
        member(30, 70, 'Alpha'),
        member(260, 70, 'Beta'),
        card(520, 70, 'Gamma'),
        card(520, 250, 'Delta'),
        card(760, 70, 'Epsilon'),
        card(760, 250, 'Not selected'),
      ],
      { name: 'Views table', view: { x: 40, y: 120, zoom: 0.7 } },
    );
    const [, alpha, beta, gamma, delta, epsilon] = ids as string[];
    await selectCards(page, [alpha, beta, gamma, delta, epsilon] as string[]);
    expect((await selectionOf(page)).length).toBe(5);
    await page.getByTestId('canvas-open-table').click();

    // A tab of its own, named after the canvas, with exactly the five cards.
    await expect(tab(page, /Selection from Views table/)).toBeVisible();
    const table = page.getByTestId('database-table');
    await expect(table).toBeVisible();
    for (const text of ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']) {
      await expect(table.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(table.getByText('Not selected')).toHaveCount(0);
    // Correct values: type, section.
    await expect(table.getByText('Card', { exact: true })).toHaveCount(5);
    await expect(table.getByText('Methods', { exact: true })).toHaveCount(2);
    // Read-only: there is no way to add a row.
    await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0);
    await expect(table.getByText('New row')).toHaveCount(0);
    expect(await selectionDatabases(page)).toHaveLength(1);

    // Filter, sort and group run through the ordinary engine.
    const engine = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const store = (
        window as unknown as {
          __notebarn_mock_store__: { databases: { selections: Map<string, unknown> } };
        }
      ).__notebarn_mock_store__;
      const [databaseId] = [...store.databases.selections.keys()] as [string];
      const props = (await ipc.listProperties(databaseId)) as { id: string; name: string }[];
      const id = (n: string) => (props.find((p) => p.name === n) as { id: string }).id;
      type Result = { total: number; rows: { valuesJson: string }[]; groups: { count: number }[] };
      const query = async (spec: Record<string, unknown>) =>
        (await ipc.queryDatabaseRows(databaseId, {
          sorts: [],
          aggregates: [],
          limit: 100,
          offset: 0,
          ...spec,
        })) as Result;
      const titles = (r: Result) =>
        r.rows.map(
          (x) => (JSON.parse(x.valuesJson) as Record<string, string>)[id('Title or text')],
        );
      const filtered = await query({
        filter: {
          kind: 'condition',
          propertyId: id('Section'),
          operator: 'equals',
          value: 'Methods',
        },
      });
      const sorted = await query({
        sorts: [{ propertyId: id('Title or text'), direction: 'desc' }],
      });
      const grouped = await query({ groupBy: { propertyId: id('Type'), direction: 'asc' } });
      return {
        filtered: filtered.total,
        sorted: titles(sorted),
        groups: grouped.groups.map((g) => g.count),
      };
    });
    expect(engine.filtered).toBe(2);
    expect(engine.sorted).toEqual(['Gamma', 'Epsilon', 'Delta', 'Beta', 'Alpha']);
    expect(engine.groups).toEqual([5]);

    // Live: a change made on the canvas shows without opening the table again.
    await page.evaluate(
      async ({ id }) => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        await ipc.updateCanvasItems([{ id, textPreview: 'Gamma renamed on the canvas' }]);
        window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
      },
      { id: gamma },
    );
    await expect(table.getByText('Gamma renamed on the canvas')).toBeVisible();
    expect((await storedItems(page, canvasId)).find((i) => i.id === gamma)?.textPreview).toBe(
      'Gamma renamed on the canvas',
    );

    // A click on a row shows the item on its canvas.
    await table.getByText('Delta', { exact: true }).hover();
    await page.getByRole('button', { name: 'Open Delta' }).click();
    await expect(surface(page)).toBeVisible();
    await expect(live(page)).toContainText('Showing "Delta" on the canvas');
    await expect.poll(() => selectionOf(page)).toEqual([delta]);

    // Closing the table discards it: the hidden database is gone and nothing else changed.
    await tab(page, /Selection from Views table/).hover();
    await page
      .getByRole('tab', { name: /Selection from Views table/ })
      .getByTestId('tab-close')
      .click();
    await expect.poll(() => selectionDatabases(page)).toEqual([]);
    expect(await storedItems(page, canvasId)).toHaveLength(7);
    await expect(tab(page, new RegExp(name))).toBeVisible();
  });

  test('a deleted source shows "Source missing" and the row stays; an empty selection says so', async ({
    page,
  }) => {
    await openApp(page);
    await openCanvasWith(
      page,
      [
        {
          itemType: 'highlight',
          sourceType: 'annotation',
          sourceId: 'gone-annotation',
          sourceSnapshot: JSON.stringify({ quote: 'A lost quote', pageNumber: 9 }),
          x: 0,
          y: 0,
          width: 240,
          height: 120,
        },
      ],
      { name: 'Missing source' },
    );
    await surface(page).focus();
    // Nothing selected: the command says so and opens nothing.
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Canvas: open the selection as a table');
    await page
      .getByRole('option', { name: 'Canvas: open the selection as a table', exact: true })
      .click();
    await expect(live(page)).toContainText('Select an item first.');
    expect(await selectionDatabases(page)).toEqual([]);

    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Canvas: open the selection as a table');
    await page
      .getByRole('option', { name: 'Canvas: open the selection as a table', exact: true })
      .click();
    const table = page.getByTestId('database-table');
    await expect(table.getByText('A lost quote')).toBeVisible();
    await expect(table.getByText('Source missing')).toBeVisible();
    await expect(table.getByText('9', { exact: true })).toBeVisible();
  });
});

test.describe('Open selection as graph', () => {
  test('nodes are the selected items and edges the connectors between them; a click shows the item', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(
      page,
      [
        card(0, 0, 'Alpha'),
        card(300, 0, 'Beta'),
        card(600, 0, 'Gamma'),
        card(900, 0, 'Outside'),
        card(0, 250, 'Lonely one'),
        card(300, 250, 'Lonely two'),
      ],
      {
        name: 'Views graph',
        view: { x: 40, y: 120, zoom: 0.6 },
        connectors: [
          { from: 0, to: 1 },
          { from: 1, to: 2 },
          { from: 0, to: 3 },
        ],
      },
    );
    const [alpha, beta, gamma, , lonely1, lonely2] = ids as string[];
    await selectCards(page, [alpha, beta, gamma] as string[]);
    await page.getByTestId('canvas-open-graph').click();
    await expect(tab(page, /Graph of the selection from Views graph/)).toBeVisible();
    await expect(page.getByTestId('graph-stats')).toContainText('3 nodes · 2 links');
    const graph = page.getByTestId('graph-canvas');
    await expect(graph).toHaveAttribute('data-node-count', '3');
    await expect(graph).toHaveAttribute('data-edge-count', '2');
    await expect(graph).toHaveAttribute('data-settled', 'true', { timeout: 30_000 });
    // The type filters of the workspace graph are not offered.
    await expect(page.getByTestId('graph-type-page')).toBeHidden();

    // Search for a node, then click it: the canvas shows that card.
    await page.getByTestId('graph-search').fill('Beta');
    await page.getByTestId('graph-search-result').first().click();
    await page.waitForTimeout(300);
    const box = await graph.boundingBox();
    if (!box) throw new Error('The graph has no box.');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('graph-hover-card')).toContainText('Beta');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(surface(page)).toBeVisible();
    await expect.poll(() => selectionOf(page)).toEqual([beta]);

    // Items with no connectors between them say so.
    await selectCards(page, [lonely1, lonely2] as string[]);
    await page.getByTestId('canvas-open-graph').click();
    await expect(page.getByTestId('graph-no-edges')).toContainText('no connectors or source links');
    await expect(page.getByTestId('graph-stats')).toContainText('2 nodes · 0 links');
  });

  test('the table and the graph pass axe', async ({ page }) => {
    await openApp(page);
    const { ids } = await openCanvasWith(page, [card(0, 0, 'Alpha'), card(300, 0, 'Beta')], {
      name: 'Axe views',
      connectors: [{ from: 0, to: 1 }],
    });
    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await page.getByTestId('canvas-open-table').click();
    await expect(page.getByTestId('database-table')).toBeVisible();
    await scan(page, '[data-testid="database-view"]');
    await page.getByRole('tab', { name: 'Axe views', exact: true }).click();
    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await page.getByTestId('canvas-open-graph').click();
    await expect(page.getByTestId('graph-canvas')).toBeVisible();
    await scan(page, '[data-testid="graph-view"]');
    expect(ids).toHaveLength(2);
  });
});

test.describe('Canvas from collection', () => {
  async function seedCollection(page: Page) {
    return page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const parent = (await ipc.createCollection('default-ws', 'Attention', null)) as {
        id: string;
      };
      // The preview names a collection by the clock in milliseconds, so leave a gap.
      await new Promise((r) => setTimeout(r, 10));
      const child = (await ipc.createCollection('default-ws', 'Deep', parent.id)) as {
        id: string;
      };
      const paper = async (title: string, collection: string | null) =>
        (
          (await ipc.createItem({
            workspaceId: 'default-ws',
            itemType: 'book',
            title,
            creators: null,
            collectionIds: collection ? [collection] : null,
            tags: null,
            extraFields: null,
          })) as { reference: { id: string } }
        ).reference.id;
      const direct = [
        await paper('Zebra paper', parent.id),
        await paper('alpha paper', parent.id),
        await paper('Middle paper', parent.id),
      ];
      const deep = await paper('Deep paper', child.id);
      const trashed = await paper('Trashed paper', parent.id);
      await ipc.deleteItem(trashed);
      await paper('Elsewhere paper', null);
      return { collectionId: parent.id, direct, deep };
    });
  }

  test('one card per live paper in one action, the library untouched, and another canvas each time', async ({
    page,
  }) => {
    await openApp(page);
    const { collectionId, direct, deep } = await seedCollection(page);
    const library = () =>
      page.evaluate(async () => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        return JSON.stringify(
          {
            items: await ipc.listItems('default-ws'),
            collections: await ipc.listCollections('default-ws'),
          },
          (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
        );
      });
    const before = await library();

    // From the library: right-click the collection, choose the action, create.
    await page.locator('aside').getByRole('treeitem', { name: 'Library' }).click();
    await page.getByText('Attention', { exact: true }).first().click({ button: 'right' });
    await page.getByTestId('collection-context-canvas').click();
    const dialog = page.getByTestId('canvas-from-collection-dialog');
    await expect(dialog).toContainText('Make a canvas from "Attention"');
    await dialog.getByTestId('from-collection-create').click();
    await expect(surface(page)).toBeVisible();
    await expect(page.getByTestId('canvas-card')).toHaveCount(3);
    const first = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const list = (await ipc.listCanvases(ws?.id)) as { id: string; name: string }[];
      return list.filter((c) => c.name === 'Attention').map((c) => c.id);
    });
    expect(first).toHaveLength(1);
    const items = await storedItems(page, first[0] as string);
    expect(items.map((i) => i.itemType)).toEqual(['reference', 'reference', 'reference']);
    expect(items.map((i) => i.sourceId).sort()).toEqual([...direct].sort());
    // Alphabetical, ignoring case, left to right.
    const byPlace = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
    expect(byPlace.map((i) => JSON.parse(i.sourceSnapshot ?? '{}').title)).toEqual([
      'alpha paper',
      'Middle paper',
      'Zebra paper',
    ]);
    expect(await library()).toBe(before);

    // Again: a second canvas, the first untouched.
    await page.evaluate(
      async ({ id }) => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
        await ipc.createCanvasFromCollection({
          workspaceId: ws?.id,
          collectionId: id,
          includeSubcollections: true,
          includeHighlights: false,
        });
      },
      { id: collectionId },
    );
    const all = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const list = (await ipc.listCanvases(ws?.id)) as { id: string; name: string }[];
      return list.filter((c) => c.name === 'Attention').map((c) => c.id);
    });
    expect(all).toHaveLength(2);
    expect(await storedItems(page, first[0] as string)).toHaveLength(3);
    const second = await storedItems(page, all.find((id) => id !== first[0]) as string);
    // Sub-collections add the deep paper.
    expect(second.map((i) => i.sourceId)).toContain(deep);
    expect(second).toHaveLength(4);
    expect(await library()).toBe(before);
  });

  test('the command palette makes one from any collection, with its options', async ({ page }) => {
    await openApp(page);
    await seedCollection(page);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Library: create a canvas from a collection');
    await page
      .getByRole('option', { name: 'Library: create a canvas from a collection…', exact: true })
      .click();
    const picker = page.getByTestId('collection-picker');
    await picker.getByRole('combobox').fill('Attention');
    await picker
      .getByRole('option', { name: /Attention/ })
      .first()
      .click();
    const dialog = page.getByTestId('canvas-from-collection-dialog');
    await dialog.getByTestId('from-collection-subs').check();
    await dialog.getByTestId('from-collection-create').click();
    await expect(surface(page)).toBeVisible();
    // Three papers in the collection and one in its sub-collection.
    await expect(page.getByTestId('canvas-card')).toHaveCount(4);
    await expect(live(page)).toBeAttached();
  });
});

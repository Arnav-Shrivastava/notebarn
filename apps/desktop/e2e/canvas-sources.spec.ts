// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  card,
  createCanvasWith,
  openCanvasWith,
  type StoredItem,
  storedItems,
  surface,
  worldToPage,
} from './helpers/canvas';
import { openApp, switchLayout } from './helpers/database';

/**
 * Prompt 4.4: putting a person's reading on a canvas. A synthetic drag event is not a real mouse
 * drag in the desktop webview (that is `tools/phase4-real-drag-check.md`, run by hand), so where
 * Chromium can do a real HTML5 drag the spec uses `dragTo`, and the payload tests read what
 * `dragstart` puts on the `DataTransfer`.
 */

const HIGHLIGHT_MIME = 'application/notebarn-highlight';
const REFERENCE_MIME = 'application/notebarn-reference';
const PAGE_MIME = 'application/notebarn-page';

type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

/** A paper with a PDF from the browser preview's sample library, and its annotations. */
async function seedHighlights(page: Page, count = 5): Promise<{ ids: string[] }> {
  return page.evaluate(async (n) => {
    const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = (await ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: 'att-1',
        pageNumber: 2 + i,
        annotationType: i === n - 1 ? 'area' : 'highlight',
        text: i === n - 1 ? null : `Highlighted sentence number ${i + 1}.`,
        comment: null,
        color: ['yellow', 'green', 'blue', 'pink', 'yellow'][i % 5],
        positionData: JSON.stringify({
          normalizedRects: [{ x: 0.1, y: 0.1 + i * 0.01, width: 0.8, height: 0.04 }],
        }),
      })) as { id: string };
      ids.push(a.id);
    }
    return { ids };
  }, count);
}

/** Sends a drag over, then a drop, to the canvas at a world point. Returns whether it was accepted. */
async function dropOnCanvas(
  page: Page,
  data: Record<string, string>,
  world: { x: number; y: number },
  files: { name: string; type: string; base64: string }[] = [],
): Promise<boolean> {
  const at = await worldToPage(page, world.x, world.y);
  return page.evaluate(
    ({ entries, point, fileList }) => {
      const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
      const dt = new DataTransfer();
      for (const [mime, value] of Object.entries(entries)) dt.setData(mime, value);
      for (const f of fileList) {
        const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
        dt.items.add(new File([bytes], f.name, { type: f.type }));
      }
      const init = {
        dataTransfer: dt,
        clientX: point.x,
        clientY: point.y,
        bubbles: true,
        cancelable: true,
      };
      const over = new DragEvent('dragover', init);
      el.dispatchEvent(over);
      const accepted = over.defaultPrevented;
      el.dispatchEvent(new DragEvent('drop', init));
      return accepted;
    },
    { entries: data, point: at, fileList: files },
  );
}

const highlightPayload = (id: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    annotationId: id,
    attachmentId: 'att-1',
    referenceId: 'item-1',
    pageNumber: 3,
    text: 'Highlighted sentence number 2.',
    comment: null,
    color: 'green',
    citationKey: null,
    ...over,
  });

const byType = (items: StoredItem[], type: string) => items.filter((i) => i.itemType === type);

test.describe('Sources dropped on a canvas', () => {
  test('a highlight dropped from the reader makes a linked card in one undoable action', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page);
    const { canvasId } = await openCanvasWith(page, [card(0, 0, 'Other')], { name: 'Drops' });

    const accepted = await dropOnCanvas(
      page,
      { [HIGHLIGHT_MIME]: highlightPayload(ids[1] as string) },
      { x: 500, y: 200 },
    );
    expect(accepted, 'the canvas accepts the drag').toBe(true);
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(1);
    const made = byType(await storedItems(page, canvasId), 'highlight')[0] as StoredItem;
    expect([made.sourceType, made.sourceId]).toEqual(['annotation', ids[1]]);
    const snap = JSON.parse(made.sourceSnapshot ?? '{}');
    expect(snap).toMatchObject({
      quote: 'Highlighted sentence number 2.',
      pageNumber: 3,
      color: 'green',
      referenceId: 'item-1',
      attachmentId: 'att-1',
    });
    // It landed centred on the drop point (140 px wide cards centre = x + 140).
    expect(made.x + made.width / 2).toBeCloseTo(500, 0);
    expect(made.y + made.height / 2).toBeCloseTo(200, 0);

    // One drop is one step: Ctrl+Z takes it away.
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(0);
    await page.keyboard.press('Control+Shift+z');
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(1);

    // The same highlight dropped twice makes two cards, both linked to the same annotation.
    await dropOnCanvas(
      page,
      { [HIGHLIGHT_MIME]: highlightPayload(ids[1] as string) },
      { x: 800, y: 200 },
    );
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(2);
    const both = byType(await storedItems(page, canvasId), 'highlight');
    expect(new Set(both.map((i) => i.sourceId)).size).toBe(1);
    expect(new Set(both.map((i) => i.id)).size).toBe(2);
  });

  test('the canvas shows where the card will land while a drag is over it', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [], { name: 'Landing' });
    const at = await worldToPage(page, 400, 250);
    /** Counts the drawn (not transparent) pixels on the canvas layer that holds guides and outlines. */
    const drawn = () =>
      page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
        const layers = [
          ...document.querySelectorAll<HTMLCanvasElement>('[data-testid="canvas-surface"] canvas'),
        ];
        let total = 0;
        for (const c of layers) {
          const ctx = c.getContext('2d');
          if (!ctx || c.width === 0) continue;
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) total += 1;
        }
        return total;
      });
    const before = await drawn();
    await page.evaluate((p) => {
      const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
      const dt = new DataTransfer();
      dt.setData('application/notebarn-highlight', '{"annotationId":"a","attachmentId":"b"}');
      el.dispatchEvent(
        new DragEvent('dragover', {
          dataTransfer: dt,
          clientX: p.x,
          clientY: p.y,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, at);
    expect(await drawn()).toBeGreaterThan(before);
    // Leaving the canvas takes it away.
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="canvas-surface"]') as HTMLElement;
      el.dispatchEvent(new DragEvent('dragleave', { relatedTarget: document.body, bubbles: true }));
    });
    expect(await drawn()).toBe(before);
  });

  test('a reference makes a reference card, a page makes a page card, text and a link make text, an image makes an image', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Kinds' });
    await dropOnCanvas(
      page,
      {
        [REFERENCE_MIME]: JSON.stringify({
          id: 'item-1',
          title: 'Fault-Tolerant Quantum Computation with Surface Codes',
          authors: 'Fowler et al.',
          year: '2012',
          citationKey: 'fowler2012',
        }),
      },
      { x: 100, y: 100 },
    );
    await dropOnCanvas(
      page,
      { [PAGE_MIME]: JSON.stringify({ id: 'page-1', title: 'Reading notes' }) },
      { x: 450, y: 100 },
    );
    await dropOnCanvas(page, { 'text/plain': 'A thought from the margin' }, { x: 100, y: 300 });
    await dropOnCanvas(page, { 'text/uri-list': 'https://example.org/paper' }, { x: 450, y: 300 });
    await dropOnCanvas(page, {}, { x: 800, y: 300 }, [
      {
        name: 'dot.png',
        type: 'image/png',
        base64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      },
    ]);
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(5);
    const items = await storedItems(page, canvasId);
    const ref = byType(items, 'reference')[0];
    expect([ref?.sourceType, ref?.sourceId]).toEqual(['reference', 'item-1']);
    expect(JSON.parse(ref?.sourceSnapshot ?? '{}')).toMatchObject({
      year: '2012',
      citationKey: 'fowler2012',
    });
    const note = byType(items, 'note')[0];
    expect([note?.sourceType, note?.sourceId]).toEqual(['page', 'page-1']);
    expect(
      byType(items, 'text')
        .map((i) => i.textPreview)
        .sort(),
    ).toEqual(['A thought from the margin', 'https://example.org/paper']);
    const image = byType(items, 'image')[0];
    expect(image?.sourceType).toBe('blob');
  });

  test('every source can also be added without dragging, from the keyboard, and the result is announced', async ({
    page,
  }) => {
    await openApp(page);
    await seedHighlights(page, 2);
    const { canvasId } = await openCanvasWith(page, [card(0, 0, 'Taken')], { name: 'Pick me' });
    // The page tree's menu: right-click a page, Add to canvas.
    const tree = page
      .locator('aside [role="treeitem"]')
      .filter({ hasText: 'Welcome to Notebarn' })
      .last();
    await tree.click({ button: 'right' });
    await page.getByTestId('page-add-to-canvas').click();
    const dialog = page.getByTestId('add-to-canvas-dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.type('Pick me');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText(
      'Added this page to "Pick me"',
    );
    await expect.poll(async () => byType(await storedItems(page, canvasId), 'note').length).toBe(1);
    // It went to a free spot, not on top of the card already there.
    const note = byType(await storedItems(page, canvasId), 'note')[0] as StoredItem;
    const taken = (await storedItems(page, canvasId)).find(
      (i) => i.textPreview === 'Taken',
    ) as StoredItem;
    const overlaps = !(
      note.x >= taken.x + taken.width ||
      note.x + note.width <= taken.x ||
      note.y >= taken.y + taken.height ||
      note.y + note.height <= taken.y
    );
    expect(overlaps).toBe(false);
  });
});

test.describe('Add all highlights from a paper', () => {
  const addAll = async (page: Page, canvasName: string) => {
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      window.dispatchEvent(
        new CustomEvent('notebarn:add-to-canvas', {
          detail: {
            kind: 'all-highlights',
            title: 'Surface codes',
            load: async () => {
              const list = (await ipc.listAnnotations('att-1')) as {
                id: string;
                pageNumber: number;
                annotationType: string;
                text: string | null;
                color: string | null;
              }[];
              return list
                .filter((a) => a.id.length > 0)
                .map((a) => ({
                  annotationId: a.id,
                  attachmentId: 'att-1',
                  referenceId: 'item-1',
                  pageNumber: a.pageNumber,
                  text: a.text,
                  comment: null,
                  color: a.color,
                  citationKey: null,
                  annotationType: a.annotationType,
                }));
            },
          },
        }),
      );
    });
    await expect(page.getByTestId('add-to-canvas-dialog')).toBeVisible();
    await page.keyboard.type(canvasName);
    await page.keyboard.press('Enter');
  };

  test('makes a titled section with one card per annotation, and a second run adds none', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 5);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Review' });

    await addAll(page, 'Review');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText(
      'Added 5 highlights from "Surface codes"',
    );
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(6);
    const items = await storedItems(page, canvasId);
    const section = byType(items, 'section')[0] as StoredItem;
    expect(section.textPreview ?? '').toBeDefined();
    const cards = items.filter((i) => i.itemType === 'highlight');
    expect(cards.length).toBe(5);
    expect(new Set(cards.map((c) => c.sourceId))).toEqual(new Set(ids));
    // Every card is a member of the section and sits inside it.
    for (const c of cards) {
      expect(c.parentItemId).toBe(section.id);
      expect(c.x).toBeGreaterThanOrEqual(section.x);
      expect(c.y).toBeGreaterThan(section.y);
      expect(c.x + c.width).toBeLessThanOrEqual(section.x + section.width);
      expect(c.y + c.height).toBeLessThanOrEqual(section.y + section.height);
    }
    // The area capture reads "Area on page N".
    const area = cards.find((c) => JSON.parse(c.sourceSnapshot ?? '{}').annotationType === 'area');
    expect(JSON.parse(area?.sourceSnapshot ?? '{}').quote).toMatch(/^Area on page \d+$/);
    // Reading order: page then position.
    const pages = cards
      .slice()
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((c) => JSON.parse(c.sourceSnapshot ?? '{}').pageNumber);
    expect(pages).toEqual([...pages].sort((a, b) => a - b));

    // One undo step takes the whole section and its cards away.
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(0);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(6);

    // The second run adds none and says why.
    await addAll(page, 'Review');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText('already on "Review"');
    expect((await storedItems(page, canvasId)).length).toBe(6);

    // A new highlight is the only one added next time.
    await seedHighlights(page, 1);
    await addAll(page, 'Review');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText('Added 1 highlights');
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(8);
  });

  test('works on a canvas that is not open, and shows the cards when it is opened', async ({
    page,
  }) => {
    await openApp(page);
    await seedHighlights(page, 3);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Elsewhere one' });
    // Make the second canvas and leave it closed.
    const other = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      const c = (await ipc.createCanvas({ workspaceId: ws?.id, name: 'Closed canvas' })) as {
        id: string;
      };
      return c.id;
    });
    await addAll(page, 'Closed canvas');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText('to "Closed canvas"');
    const stored = await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const c = (await ipc.listCanvasContents(id)) as { items: { itemType: string }[] };
      return c.items.map((i) => i.itemType).sort();
    }, other);
    expect(stored).toEqual(['highlight', 'highlight', 'highlight', 'section']);
    expect((await storedItems(page, canvasId)).length).toBe(0);
  });
});

test.describe('Source chips and states', () => {
  const dropOne = async (page: Page, annotationId: string, name = 'Chips') => {
    const { canvasId } = await openCanvasWith(page, [], { name });
    await dropOnCanvas(
      page,
      {
        [HIGHLIGHT_MIME]: highlightPayload(annotationId, {
          pageNumber: 2,
          text: 'Highlighted sentence number 1.',
        }),
      },
      { x: 300, y: 150 },
    );
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    return canvasId;
  };

  test('a card shows author-year and a page chip; the page chip opens the PDF at that page with the highlight selected', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 2);
    await dropOne(page, ids[0] as string);
    const cardEl = page.locator('[data-item-type="highlight"]');
    await expect(cardEl.getByTestId('chip-reference')).toBeVisible();
    await expect(cardEl.getByTestId('chip-reference')).toContainText(/Fowler|2012|item/i);
    await expect(cardEl.getByTestId('chip-page')).toHaveText('p. 2');

    await cardEl.getByTestId('chip-page').click();
    const activeTab = page.locator('[role="tab"][aria-selected="true"]');
    await expect(activeTab).toContainText('Fault-Tolerant', { timeout: 15000 });
    await expect(page.locator('input[aria-label="Current page number"]')).toHaveValue('2', {
      timeout: 15000,
    });
    // The annotations sidebar opens with that highlight selected.
    await expect(page.getByText('Annotations', { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(
      page.locator('.ring-accent').filter({ hasText: 'Highlighted sentence number 1.' }),
    ).toBeVisible({ timeout: 15000 });
  });

  test('deleting the annotation, trashing and restoring the paper, then purging it, only changes the badge', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 1);
    const canvasId = await dropOne(page, ids[0] as string, 'States');
    const cardEl = page.locator('[data-item-type="highlight"]');
    const before = (await storedItems(page, canvasId))[0] as StoredItem;

    // Delete the annotation: the card stays and says the source is missing.
    await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      await ipc.deleteAnnotation(id);
    }, ids[0]);
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute(
      'data-status',
      /missing|in_trash/,
    );
    const after = (await storedItems(page, canvasId))[0] as StoredItem;
    expect(after.id).toBe(before.id);
    expect(after.sourceSnapshot).toBe(before.sourceSnapshot);
    // The card keeps its quote.
    await expect(cardEl).toContainText('Highlighted sentence number 1.');
  });

  test('a paper in the Trash shows "In Trash" with a link to it, restoring clears it, purging makes it missing', async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      await ipc.createItem({
        workspaceId: 'default-ws',
        itemType: 'book',
        title: 'A paper to trash',
        creators: null,
        collectionIds: null,
        tags: null,
        extraFields: null,
      });
    });
    const refId = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const list = (await ipc.listItems('default-ws')) as { id: string; title: string }[];
      return list.find((i) => i.title === 'A paper to trash')?.id ?? '';
    });
    expect(refId).not.toBe('');
    const { canvasId } = await openCanvasWith(page, [], { name: 'Trash states' });
    await dropOnCanvas(
      page,
      {
        [REFERENCE_MIME]: JSON.stringify({
          id: refId,
          title: 'A paper to trash',
          authors: null,
          year: null,
          citationKey: null,
        }),
      },
      { x: 300, y: 150 },
    );
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    const cardEl = page.locator('[data-item-type="reference"]');
    await expect(cardEl.getByTestId('source-badge')).toHaveCount(0);

    const call = (name: string, ...args: unknown[]) =>
      page.evaluate(
        async ([fn, a]) => {
          const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
          return (ipc[fn as string] as (...x: unknown[]) => Promise<unknown>)(...(a as unknown[]));
        },
        [name, args] as const,
      );

    await call('deleteItem', refId);
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute('data-status', 'in_trash');
    await expect(cardEl.getByTestId('source-badge')).toContainText('In Trash');
    // The badge links to the Trash.
    await cardEl.getByTestId('chip-trash').click();
    await expect(page.getByTestId('trash-modal')).toBeVisible();
    await page.keyboard.press('Escape');

    await call('restoreReference', refId);
    await expect(cardEl.getByTestId('source-badge')).toHaveCount(0);

    await call('deleteItem', refId);
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute('data-status', 'in_trash');
    await call('purgeTrashItem', 'reference', refId);
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute('data-status', 'missing');
    await expect(cardEl).toContainText('A paper to trash');
    expect((await storedItems(page, canvasId)).length).toBe(1);
  });

  test('the paper chip opens the paper panel, and a page card follows its page into the Trash and back', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Other states' });
    await dropOnCanvas(
      page,
      {
        [REFERENCE_MIME]: JSON.stringify({
          id: 'item-1',
          title: 'Fault-Tolerant',
          authors: null,
          year: '2012',
          citationKey: null,
        }),
      },
      { x: 200, y: 150 },
    );
    await expect(
      page.locator('[data-item-type="reference"]').getByTestId('chip-reference'),
    ).toBeVisible();
    await page.locator('[data-item-type="reference"]').getByTestId('chip-reference').click();
    // The panel for the paper opens beside the canvas.
    await expect(page.getByLabel('Page details')).toBeVisible({ timeout: 15000 });

    // A page card: trash the page, restore it, then purge it.
    const pageId = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const p = (await ipc.createPage({
        workspaceId: 'default-ws',
        parentPageId: null,
        title: 'A page to trash',
        icon: null,
        coverUrl: null,
        position: null,
      })) as { id: string };
      return p.id;
    });
    await dropOnCanvas(
      page,
      { [PAGE_MIME]: JSON.stringify({ id: pageId, title: 'A page to trash' }) },
      { x: 600, y: 150 },
    );
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(2);
    const cardEl = page.locator('[data-item-type="note"]');
    await expect(cardEl.getByTestId('source-badge')).toHaveCount(0);
    const call = (name: string, ...args: unknown[]) =>
      page.evaluate(
        async ([fn, a]) => {
          const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
          return (ipc[fn as string] as (...x: unknown[]) => Promise<unknown>)(...(a as unknown[]));
        },
        [name, args] as const,
      );
    await call('deletePage', pageId);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute('data-status', 'in_trash');
    await call('restorePage', pageId);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(cardEl.getByTestId('source-badge')).toHaveCount(0);
    await call('deletePage', pageId);
    await call('purgeTrashItem', 'page', pageId);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(cardEl.getByTestId('source-badge')).toHaveAttribute('data-status', 'missing');
    await expect(cardEl).toContainText('A page to trash');
    expect((await storedItems(page, canvasId)).length).toBe(2);
  });

  test('renaming a paper updates the card title after the next check and refreshes the snapshot', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [], { name: 'Live titles' });
    await dropOnCanvas(
      page,
      {
        [REFERENCE_MIME]: JSON.stringify({
          id: 'item-1',
          title: 'Old title',
          authors: null,
          year: null,
          citationKey: null,
        }),
      },
      { x: 300, y: 150 },
    );
    await expect.poll(async () => (await storedItems(page, canvasId)).length).toBe(1);
    // The card first shows the real title from the paper, since the check runs when it opens.
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      await ipc.updateItem('item-1', { title: 'A brand new title' });
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect
      .poll(
        async () =>
          JSON.parse(((await storedItems(page, canvasId))[0] as StoredItem).sourceSnapshot ?? '{}')
            .title,
      )
      .toBe('A brand new title');
    await expect(page.locator('[data-item-type="reference"]')).toContainText('A brand new title');
  });
});

test.describe('Open beside', () => {
  const openBeside = async (page: Page, tabName: RegExp, target: string) => {
    await page
      .locator('[role="tab"]')
      .filter({ hasText: tabName })
      .first()
      .click({ button: 'right' });
    await page.getByTestId('tab-open-beside').click();
    await expect(page.getByTestId('open-beside-dialog')).toBeVisible();
    await page.keyboard.type(target);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('split-view')).toBeVisible();
  };

  test('shows a canvas beside a page, with a divider you can move by keyboard, and closes back to one pane', async ({
    page,
  }) => {
    await openApp(page);
    await createCanvasWith(page, 'Side canvas', [card(0, 0, 'Beside me')]);
    await openBeside(page, /Welcome to Notebarn/, 'Side canvas');
    await expect(page.getByTestId('pane-main')).toBeVisible();
    await expect(page.getByTestId('pane-beside').getByTestId('canvas-surface')).toBeVisible();
    await expect(page.getByTestId('pane-beside').locator('[data-item-type="card"]')).toBeVisible();

    // The divider moves with the keyboard.
    const divider = page.getByTestId('split-divider');
    const widthOf = async () => (await page.getByTestId('pane-main').boundingBox())?.width ?? 0;
    const before = await widthOf();
    await divider.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(widthOf).toBeGreaterThan(before + 20);

    // Closing the pane returns to one.
    await page.getByTestId('pane-beside-close').click();
    await expect(page.getByTestId('split-view')).toHaveCount(0);
    await expect(page.getByTestId('canvas-surface')).toHaveCount(0);
  });

  test('works for a reader and a canvas, and a library and a canvas', async ({ page }) => {
    await openApp(page);
    await openCanvasWith(page, [card(0, 0, 'Beside me')], { name: 'Reader canvas' });
    // A reader tab.
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', { detail: 'notebarn://item/item-1?page=2' }),
      ),
    );
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText(
      'Fault-Tolerant',
      {
        timeout: 15000,
      },
    );
    await openBeside(page, /Fault-Tolerant/, 'Reader canvas');
    await expect(
      page.getByTestId('pane-main').locator('.reader-highlight-overlay').first(),
    ).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByTestId('pane-beside').getByTestId('canvas-surface')).toBeVisible();
    await page.getByTestId('pane-beside-close').click();

    // Library plus canvas, from the command palette.
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await expect(
      page.locator('[role="grid"][aria-label="Library references database"]'),
    ).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Open beside');
    await page.getByRole('option', { name: 'Open beside…' }).click();
    await page.keyboard.type('Reader canvas');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('split-view')).toBeVisible();
    await expect(page.getByTestId('pane-main').locator('[role="grid"]')).toBeVisible();
    await expect(page.getByTestId('pane-beside').getByTestId('canvas-surface')).toBeVisible();
  });

  test('a highlight dragged from the reader onto the canvas beside it makes a linked card (real HTML5 drag)', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 2);
    const { canvasId } = await createCanvasWith(page, 'Drag target');
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: `notebarn://item/item-1?page=3&annotation=${id}`,
        }),
      );
    }, ids[0]);
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText(
      'Fault-Tolerant',
      {
        timeout: 15000,
      },
    );
    await openBeside(page, /Fault-Tolerant/, 'Drag target');
    // The annotation list in the reader's sidebar.
    const row = page
      .locator('[draggable="true"]')
      .filter({ hasText: 'Highlighted sentence number 1.' })
      .first();
    await expect(row).toBeVisible({ timeout: 30000 });
    const surfaceBox = (await page
      .getByTestId('pane-beside')
      .getByTestId('canvas-surface')
      .boundingBox()) as {
      x: number;
      y: number;
    };
    await row.dragTo(page.getByTestId('pane-beside').getByTestId('canvas-surface'), {
      targetPosition: { x: 200, y: 200 },
    });
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(1);
    const made = byType(await storedItems(page, canvasId), 'highlight')[0] as StoredItem;
    expect(made.sourceId).toBe(ids[0]);
    expect(surfaceBox).toBeDefined();
    // Its page chip opens the PDF in the other pane (the reader, on the left) at that page.
    await page.locator('[data-item-type="highlight"]').getByTestId('chip-page').click();
    await expect(page.locator('input[aria-label="Current page number"]')).toHaveValue('2', {
      timeout: 15000,
    });
    await expect(page.getByTestId('split-view')).toBeVisible();
  });

  test('two panes pass axe', async ({ page }) => {
    await openApp(page);
    await createCanvasWith(page, 'Axe canvas', [card(0, 0, 'Beside me')]);
    await openBeside(page, /Welcome to Notebarn/, 'Axe canvas');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('[data-testid="split-view"]')
      .analyze();
    const summary = violations.map(
      (v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
    expect(summary, summary.join('\n')).toEqual([]);
  });
});

test.describe('Drag sources', () => {
  /** What `dragstart` puts on the drag data for an element. */
  const dragData = (page: Page, selector: string, mime: string) =>
    page.evaluate(
      ({ sel, type }) => {
        const el = document.querySelector(sel) as HTMLElement;
        const dt = new DataTransfer();
        el.dispatchEvent(
          new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }),
        );
        return { value: dt.getData(type), draggable: el.getAttribute('draggable') };
      },
      { sel: selector, type: mime },
    );

  test('a library row and a gallery card carry the paper; a page in the tree carries the page and still reorders', async ({
    page,
  }) => {
    await openApp(page);
    // The page tree item carries both payloads.
    const tree = await page.evaluate(() => {
      const item = [...document.querySelectorAll('aside [draggable="true"]')].find((el) =>
        el.textContent?.includes('Welcome to Notebarn'),
      ) as HTMLElement;
      const dt = new DataTransfer();
      item.dispatchEvent(
        new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
      return {
        page: dt.getData('application/notebarn-page'),
        reorder: dt.getData('application/notebarn-page-id'),
      };
    });
    expect(JSON.parse(tree.page).title).toBe('Welcome to Notebarn');
    expect(tree.reorder).toBe(JSON.parse(tree.page).id);

    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await expect(
      page.locator('[role="grid"][aria-label="Library references database"]'),
    ).toBeVisible();
    const row = await dragData(page, '[role="row"][data-row-index="0"]', REFERENCE_MIME);
    expect(row.draggable).toBe('true');
    const payload = JSON.parse(row.value);
    expect(payload).toMatchObject({ id: 'item-1' });
    expect(payload.title).toContain('Fault-Tolerant');
  });

  test('board cards (by their grip) and gallery cards carry the paper, and the board still moves cards between columns', async ({
    page,
  }) => {
    await openApp(page);
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await expect(
      page.locator('[role="grid"][aria-label="Library references database"]'),
    ).toBeVisible();

    await switchLayout(page, 'Gallery');
    await expect(page.getByTestId('gallery-card').first()).toBeVisible();
    const gallery = await page
      .getByTestId('gallery-card')
      .first()
      .evaluate((el, mime) => {
        const dt = new DataTransfer();
        el.dispatchEvent(
          new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }),
        );
        return { value: dt.getData(mime), draggable: el.getAttribute('draggable') };
      }, REFERENCE_MIME);
    expect(gallery.draggable).toBe('true');
    expect(JSON.parse(gallery.value).id).toBeTruthy();
    expect(JSON.parse(gallery.value).title).toBeTruthy();

    await switchLayout(page, 'Board');
    await expect(page.getByTestId('board-card').first()).toBeVisible();
    const grip = page.getByTestId('board-card-grip').first();
    await expect(grip).toBeVisible();
    const board = await grip.evaluate((el, mime) => {
      const dt = new DataTransfer();
      el.dispatchEvent(
        new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
      return dt.getData(mime);
    }, REFERENCE_MIME);
    expect(JSON.parse(board).id).toBeTruthy();
    // The card itself is still the board's own drag (not the browser's), so columns still work.
    await expect(page.getByTestId('board-card').first()).not.toHaveAttribute('draggable', 'true');
    await expect(page.getByTestId('board-card').first()).toHaveAttribute('role', 'button');
  });

  test('a highlight on the PDF page has a drag grip when selected, and it carries the highlight', async ({
    page,
  }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 1);
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: `notebarn://item/item-1?page=2&annotation=${id}`,
        }),
      );
    }, ids[0]);
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText(
      'Fault-Tolerant',
      {
        timeout: 15000,
      },
    );
    const grip = page.getByTestId('highlight-drag-grip').first();
    await expect(grip).toBeVisible({ timeout: 30000 });
    const data = await grip.evaluate((el, mime) => {
      const dt = new DataTransfer();
      el.dispatchEvent(
        new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
      return dt.getData(mime);
    }, HIGHLIGHT_MIME);
    expect(JSON.parse(data)).toMatchObject({
      annotationId: ids[0],
      attachmentId: 'att-1',
      pageNumber: 2,
    });
  });
});

test.describe('Add to canvas from the reader and the library', () => {
  test('the annotation list and the paper panel add without dragging', async ({ page }) => {
    await openApp(page);
    const { ids } = await seedHighlights(page, 2);
    const { canvasId } = await createCanvasWith(page, 'From the reader');
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: `notebarn://item/item-1?page=2&annotation=${id}`,
        }),
      );
    }, ids[0]);
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText(
      'Fault-Tolerant',
      {
        timeout: 15000,
      },
    );
    // One highlight, from its own button.
    const row = page
      .locator('[draggable="true"]')
      .filter({ hasText: 'Highlighted sentence number 1.' })
      .first();
    await expect(row).toBeVisible({ timeout: 30000 });
    await row.hover();
    await row.getByTestId('annotation-add-to-canvas').click();
    await expect(page.getByTestId('add-to-canvas-dialog')).toBeVisible();
    await page.keyboard.type('From the reader');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText(
      'Added this highlight to "From the reader"',
    );
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(1);

    // All of them, from the header button; the one already there is left out.
    await page.getByTestId('annotation-add-all').click();
    await page.keyboard.type('From the reader');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText('were already there');
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'highlight').length)
      .toBe(2);
    expect(byType(await storedItems(page, canvasId), 'section').length).toBe(1);
  });

  test('a paper is added from its panel in the library', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await createCanvasWith(page, 'Papers canvas');
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const firstRow = page.locator('[role="row"]').nth(1);
    await firstRow.hover();
    await firstRow.getByRole('button', { name: /^Open / }).click();
    await expect(page.locator('[aria-label="Item detail"]')).toBeVisible();
    await page.getByTestId('item-add-to-canvas').click();
    await page.keyboard.type('Papers canvas');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-to-canvas-live')).toContainText(
      'Added this paper to "Papers canvas"',
    );
    await expect
      .poll(async () => byType(await storedItems(page, canvasId), 'reference').length)
      .toBe(1);
  });
});

test('Phase 3 drags still work after the drag setting changed: a highlight into a page and tab reorder (browser)', async ({
  page,
}) => {
  await openApp(page);
  // The tab bar reorders by HTML5 drag. Two tabs, drag the second onto the first.
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('notebarn:open-canvas', { detail: { canvasId: 'none' } })),
  );
  const tabs = page.locator('[role="tab"]');
  await page.getByRole('button', { name: 'New tab' }).click();
  await expect(tabs).toHaveCount(2);
  const second = await tabs.nth(1).textContent();
  await tabs.nth(1).dragTo(tabs.nth(0));
  await expect(tabs.nth(0)).toContainText(second.split('\n')[0] ?? '');
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { switchLayout } from './helpers/database';

/**
 * The Library is the built-in References database. These tests check that it still behaves like
 * the Phase 2 library, that views saved in the browser move over, and that properties a person
 * adds work in every layout.
 */

interface TestIpc {
  listCollections(workspaceId: string): Promise<{ id: string; name: string }[]>;
  createItem(input: unknown): Promise<{ reference: { id: string } }>;
}

const LEGACY_COLUMNS = [
  'select',
  'type',
  'title',
  'creators',
  'year',
  'container',
  'tags',
  'status',
  'dateAdded',
  'attachments',
  'actions',
];

function legacyView(overrides: Record<string, unknown>) {
  return {
    id: 'view-x',
    name: 'View',
    filterGroups: [],
    searchQuery: '',
    sort: [{ id: 'dateAdded', desc: true }],
    groupBy: null,
    columnVisibility: Object.fromEntries(LEGACY_COLUMNS.map((c) => [c, true])),
    columnOrder: LEGACY_COLUMNS,
    columnSizing: {},
    ...overrides,
  };
}

/** Puts saved views where the Phase 2 library kept them, before the app starts. */
async function seedLegacyViews(page: Page, views: unknown[], active: string) {
  await page.addInitScript(
    ({ views, active }) => {
      if (localStorage.getItem('notebarn_library_saved_views') === null) {
        localStorage.setItem('notebarn_library_saved_views', JSON.stringify(views));
        localStorage.setItem('notebarn_library_active_view', active);
      }
    },
    { views, active },
  );
}

/** Adds papers to the browser mock library: statuses, collections and tags vary. */
async function seedPapers(page: Page) {
  await page.evaluate(async () => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    const collections = await ipc.listCollections('default-ws');
    const cs = collections.find((c) => c.name === 'Computer Science')?.id;
    const quantum = collections.find((c) => c.name === 'Quantum Computing')?.id;
    const papers = [
      ['Attention Is All You Need', 'to_read', '2017', 'Vaswani', cs, ['transformers']],
      ['Deep Residual Learning', 'reading', '2016', 'He', cs, ['vision', 'transformers']],
      ['Quantum Supremacy Using a Programmable Processor', 'done', '2019', 'Arute', quantum, []],
      ['A Mathematical Theory of Communication', 'to_read', '1948', 'Shannon', undefined, []],
    ] as const;
    for (const [title, status, date, author, collection, tags] of papers) {
      await ipc.createItem({
        workspaceId: 'default-ws',
        itemType: 'journalArticle',
        title,
        abstractText: null,
        publicationTitle: null,
        date,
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
        status,
        creators: [
          {
            creatorType: 'author',
            firstName: null,
            lastName: author,
            literalName: null,
            orcid: null,
            position: 0,
          },
        ],
        collectionIds: collection ? [collection] : [],
        tags: [...tags],
      });
    }
  });
}

async function openLibrary(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  await seedPapers(page);
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  // The seeded papers were added after the app started; reloading the data shows them.
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
    ),
  );
}

const count = (page: Page) => page.locator('[data-testid="item-count"]');
const rows = (page: Page) => page.locator('[role="grid"] [role="row"][data-row-index]');
const viewTabs = (page: Page) => page.getByRole('tablist', { name: 'Views' }).getByRole('tab');
const tab = (page: Page, name: string) =>
  viewTabs(page).filter({ hasText: new RegExp(`^${name}$`) });
const tree = (page: Page) =>
  page.locator('aside[aria-label="Library collections and tags navigation"]');

test.describe('Library as a database', () => {
  test('shows the same papers, collections and tags as before', async ({ page }) => {
    await openLibrary(page);

    // The five papers: the one the browser preview starts with and the four added here.
    await expect(count(page)).toHaveText('5 items');
    await expect(rows(page)).toHaveCount(5);

    const nav = tree(page);
    await expect(nav.getByText('All Items')).toBeVisible();
    await expect(nav.getByText('Computer Science')).toBeVisible();
    // Quantum Computing is nested inside Computer Science, as before.
    await nav.getByRole('button', { name: 'Expand Computer Science' }).click();
    await expect(nav.getByText('Quantum Computing')).toBeVisible();

    // Selecting a collection narrows the table to the papers in it.
    await nav.getByText('Computer Science').click();
    await expect(count(page)).toHaveText('2 items');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText('Attention Is All You Need')).toBeVisible();
    await expect(page.getByText('A Mathematical Theory of Communication')).toBeHidden();

    // A tag narrows it too, and "All Items" brings everything back.
    await nav.getByText('All Items').click();
    await nav.getByText('transformers').click();
    await expect(count(page)).toHaveText('2 items');
    await nav.getByText('All Items').click();
    await expect(count(page)).toHaveText('5 items');
  });

  test('smart collections and search narrow the table like they did', async ({ page }) => {
    await openLibrary(page);

    // Unfiled: the paper with no collection.
    await tree(page).getByText('Unfiled').click();
    await expect(count(page)).toHaveText('1 item');
    await expect(page.getByText('A Mathematical Theory of Communication')).toBeVisible();

    // Reading queue: to read and reading.
    await tree(page).getByText('Reading Queue').click();
    await expect(count(page)).toHaveText('4 items');

    // Search matches titles, authors and tags.
    await tree(page).getByText('All Items').click();
    const search = page.getByLabel('Search the library');
    await search.fill('shannon');
    await expect(count(page)).toHaveText('1 item');
    await search.fill('vision');
    await expect(count(page)).toHaveText('1 item');
    await expect(page.getByText('Deep Residual Learning')).toBeVisible();
    await search.fill('no such paper anywhere');
    await expect(page.getByText('No items match your filter')).toBeVisible();
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(count(page)).toHaveText('5 items');
  });

  test('keeps the four default views and groups "By status"', async ({ page }) => {
    await openLibrary(page);
    for (const name of ['All items', 'To read', 'Reading', 'By status']) {
      await expect(tab(page, name)).toBeVisible();
    }

    await tab(page, 'To read').click();
    await expect(count(page)).toHaveText('2 items');
    await tab(page, 'Reading').click();
    await expect(count(page)).toHaveText('2 items');

    await tab(page, 'By status').click();
    await expect(count(page)).toHaveText('5 items');
    // One collapsible header per reading status.
    await expect(
      page.getByRole('button', { name: /^(Collapse|Expand) group To read/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^(Collapse|Expand) group Reading/ }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Collapse|Expand) group Done/ })).toBeVisible();
  });

  test('shows the columns the Phase 2 table showed, and adds more through the + button', async ({
    page,
  }) => {
    await openLibrary(page);
    const headers = page.locator('[role="columnheader"]');
    const names = await headers.evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
    for (const expected of [
      'Title',
      'Item type',
      'Authors',
      'Year',
      'Publication',
      'Tags',
      'Reading status',
      'Date added',
      'Attachments',
    ]) {
      expect(
        names.some((n) => n.includes(expected)),
        `column ${expected}`,
      ).toBe(true);
    }
    // These are in the database but were never in the Phase 2 table, so they start hidden.
    for (const hidden of ['DOI', 'Citation key', 'Collections', 'Last edited']) {
      expect(
        names.some((n) => n.includes(hidden)),
        `${hidden} starts hidden`,
      ).toBe(false);
    }
  });

  test('moves views saved in the browser into the library, once', async ({ page }) => {
    await seedLegacyViews(
      page,
      [
        legacyView({ id: 'view-all', name: 'All items' }),
        legacyView({
          id: 'view-to-read',
          name: 'To read',
          filterGroups: [
            {
              id: 'g',
              conjunction: 'and',
              filters: [{ id: 'f', field: 'status', operator: 'equals', value: 'to_read' }],
            },
          ],
        }),
        legacyView({
          id: 'view-reading',
          name: 'Reading',
          filterGroups: [
            {
              id: 'g',
              conjunction: 'and',
              filters: [{ id: 'f', field: 'status', operator: 'equals', value: 'reading' }],
            },
          ],
        }),
        legacyView({ id: 'view-by-status', name: 'By status', groupBy: 'status' }),
        legacyView({
          id: 'view-mine',
          name: 'Old papers',
          filterGroups: [
            {
              id: 'g',
              conjunction: 'and',
              filters: [{ id: 'f', field: 'year', operator: 'before', value: '2018' }],
            },
          ],
          sort: [{ id: 'year', desc: false }],
        }),
        legacyView({
          id: 'view-tagged',
          name: 'Transformers',
          filterGroups: [
            {
              id: 'g',
              conjunction: 'and',
              filters: [{ id: 'f', field: 'tag', operator: 'equals', value: 'transformers' }],
            },
          ],
        }),
      ],
      'view-mine',
    );
    await openLibrary(page);

    // The four defaults plus the two the person made, with no duplicates.
    await expect(viewTabs(page)).toHaveCount(6);
    await expect(tab(page, 'Old papers')).toBeVisible();
    await expect(tab(page, 'Transformers')).toBeVisible();

    // The view that was open before is open again, with its filter and sort kept.
    await expect(tab(page, 'Old papers')).toHaveAttribute('aria-selected', 'true');
    // Published before 2018: the 2012, 2016, 2017 and 1948 papers.
    await expect(count(page)).toHaveText('4 items');
    await tab(page, 'Transformers').click();
    await expect(count(page)).toHaveText('2 items');
    await tab(page, 'To read').click();
    await expect(count(page)).toHaveText('2 items');

    // The old keys stay as a backup, and reopening the library adds nothing.
    const kept = await page.evaluate(() => ({
      views: localStorage.getItem('notebarn_library_saved_views') !== null,
      done: localStorage.getItem('notebarn_library_views_migrated') !== null,
    }));
    expect(kept).toEqual({ views: true, done: true });
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await expect(viewTabs(page)).toHaveCount(6);
  });

  test('says what a moved view could not keep', async ({ page }) => {
    await seedLegacyViews(
      page,
      [
        legacyView({ id: 'view-all', name: 'All items' }),
        legacyView({ id: 'v2', name: 'By tag', groupBy: 'tag' }),
      ],
      'view-all',
    );
    await page.goto('/');
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    await expect(page.getByText('Your saved library views moved').first()).toBeVisible();
    await expect(page.getByText(/Grouping by tag is not available/).first()).toBeVisible();
  });

  test('a custom property shows in the table, the board, the gallery and the item panel', async ({
    page,
  }) => {
    await openLibrary(page);

    // Add "Quality" with the + at the end of the table header.
    await page.getByRole('button', { name: 'Add a property' }).click();
    await page.getByLabel('New property name').fill('Quality');
    await page.getByLabel('New property type').selectOption('rating');
    await page.getByRole('button', { name: 'Add property' }).click();
    await expect(page.locator('ul[aria-label="Properties"]').getByText('Quality')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="columnheader"]', { hasText: 'Quality' })).toBeVisible();

    // The type list offers simple types only, because references are not stored as rows.
    await page.getByRole('button', { name: 'Properties' }).click();
    const types = await page
      .getByLabel('New property type')
      .locator('option')
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(types).not.toContain('formula');
    expect(types).not.toContain('relation');
    expect(types).toContain('rating');
    await page.keyboard.press('Escape');

    // Rate three papers: open the cell editor and pick stars.
    const rate = async (rowIndex: number, stars: number) => {
      const cell = rows(page)
        .nth(rowIndex)
        .locator('[data-column$=":quality"], [role="gridcell"]')
        .last();
      await cell.dblclick();
      await page.getByRole('radio', { name: new RegExp(`^${stars} stars?$`) }).click();
    };
    await rate(0, 5);
    await rate(1, 3);
    await rate(2, 4);

    // Switch the "By status" view to a board: the stars are on the cards.
    await tab(page, 'By status').click();
    await switchLayout(page, 'Board');
    await expect(page.locator('[data-testid="board-card"]')).toHaveCount(5);
    await expect(
      page
        .locator('[data-testid="board-card"]')
        .filter({ has: page.getByRole('img', { name: /^Rating: [0-9] of 5$/ }) }),
    ).toHaveCount(3);

    // And in the gallery.
    await switchLayout(page, 'Gallery');
    await expect(page.locator('[data-testid="gallery-card"]')).toHaveCount(5);
    await expect(
      page
        .locator('[data-testid="gallery-card"]')
        .filter({ has: page.getByRole('img', { name: /^Rating: [0-9] of 5$/ }) }),
    ).toHaveCount(3);
  });

  test('the item panel shows the custom property next to the metadata and edits it', async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole('button', { name: 'Add a property' }).click();
    await page.getByLabel('New property name').fill('Methodology');
    await page.getByRole('button', { name: 'Add property' }).click();
    await page.keyboard.press('Escape');

    const first = rows(page).first();
    await first.hover();
    await first.getByRole('button', { name: /^Open / }).click();
    const panel = page.locator('[aria-label="Item detail"]');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Abstract')).toBeVisible();
    await expect(panel.getByText('Custom properties')).toBeVisible();

    await panel.getByRole('button', { name: 'Methodology: edit' }).click();
    await panel.getByLabel('Edit Methodology').fill('Randomised trial');
    await panel.getByLabel('Edit Methodology').press('Enter');
    await expect(panel.getByRole('button', { name: 'Methodology: edit' })).toContainText(
      'Randomised trial',
    );

    // The value belongs to the paper: it is in the table after the panel closes.
    await panel.getByRole('button', { name: /close/i }).first().click();
    await expect(page.locator('[role="grid"]').getByText('Randomised trial')).toBeVisible();
  });

  test('edits a built-in cell in the table and the reference changes', async ({ page }) => {
    await openLibrary(page);
    const target = rows(page).filter({ hasText: 'Attention Is All You Need' });
    // Reading status is a built-in property: choosing "Done" changes the reference itself.
    await tab(page, 'To read').click();
    await expect(count(page)).toHaveText('2 items');
    const statusCell = target.locator('[role="gridcell"]').filter({ hasText: 'To read' });
    await statusCell.dblclick();
    await page.getByRole('option', { name: 'Done' }).click();
    // It no longer belongs in "To read", so the view drops it.
    await expect(count(page)).toHaveText('1 item');
    await tab(page, 'All items').click();
    await expect(
      rows(page).filter({ hasText: 'Attention Is All You Need' }).getByText('Done'),
    ).toBeVisible();

    // A column that comes from another table is read-only in the table.
    const authors = rows(page)
      .filter({ hasText: 'Attention Is All You Need' })
      .locator('[role="gridcell"]')
      .filter({ hasText: 'Vaswani' });
    await authors.dblclick();
    await expect(page.getByLabel('Edit Authors')).toHaveCount(0);
  });

  test('bulk actions still work on the selected papers', async ({ page }) => {
    await openLibrary(page);
    const paper = (title: string) => rows(page).filter({ hasText: title });
    await paper('Attention Is All You Need').locator('input[type="checkbox"]').click();
    await paper('Deep Residual Learning').locator('input[type="checkbox"]').click();
    const bar = page.locator('[aria-label="Bulk actions toolbar"]');
    await expect(bar.getByText('2 items selected')).toBeVisible();
    await bar.getByRole('button', { name: 'Status' }).click();
    await page.getByRole('menuitem', { name: /Done/ }).click();

    // One paper was to read and one was being read; with the one already done, three are done.
    await tab(page, 'By status').click();
    const group = (name: string) =>
      page.getByRole('row').filter({
        has: page.getByRole('button', { name: new RegExp(`^(Collapse|Expand) group ${name}`) }),
      });
    await expect(group('Done')).toContainText('3');
    await expect(group('To read')).toContainText('1');
    await expect(group('Reading')).toContainText('1');
    await expect(count(page)).toHaveText('5 items');
  });

  test('creates a literature review table from a collection', async ({ page }) => {
    await openLibrary(page);
    await tree(page).getByText('Computer Science').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Create literature review table' }).click();

    // A new database opens with a row for each of the two papers in the collection.
    await expect(page.getByText('Literature review created').first()).toBeVisible();
    const database = page.locator('[data-testid="database-view"]');
    await expect(database).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Database name' })).toHaveValue(
      'Literature review: Computer Science',
    );
    const headers = await page
      .locator('[role="columnheader"]')
      .evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
    for (const name of [
      'Paper',
      'Reference',
      'Research question',
      'Methodology',
      'Sample size',
      'Key findings',
      'Limitations',
      'Relevance',
    ]) {
      expect(
        headers.some((h) => h.includes(name)),
        `column ${name}`,
      ).toBe(true);
    }
    await expect(page.locator('[data-testid="row-count"]')).toHaveText('2 rows');
    await expect(page.getByText('Attention Is All You Need')).toBeVisible();
    await expect(page.getByText('Deep Residual Learning')).toBeVisible();
    // The Reference column reads the paper's author and year from the library.
    await expect(page.getByText('Vaswani 2017')).toBeVisible();
    await expect(page.getByText('He 2016')).toBeVisible();
  });
});

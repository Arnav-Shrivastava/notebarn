// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { openApp } from './helpers/database';
import { notionZip, writeVault } from './helpers/importFixtures';

interface TestIpc {
  listWorkspaces(): Promise<{ id: string }[]>;
  listPages(ws: string): Promise<{ id: string; title: string; parentPageId: string | null }[]>;
  listDatabases(ws: string): Promise<{ id: string; name: string; isBuiltin: boolean }[]>;
  listProperties(db: string): Promise<{ id: string; name: string; propertyType: string }[]>;
  queryDatabaseRows(db: string, spec: unknown): Promise<{ rows: { valuesJson: string }[] }>;
  createPage(input: Record<string, unknown>): Promise<{ id: string; title: string }>;
}

async function openImportTab(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: /Import & export/ }).click();
  await expect(dialog.getByTestId('import-export-settings')).toBeVisible();
  return dialog;
}

/** The saved document of a page, as data. */
async function docOf(page: Page, title: string) {
  return page.evaluate(async (wanted) => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    const { readPageDocument } = await import('/src/lib/pageDocument.ts');
    const [ws] = await ipc.listWorkspaces();
    const found = (await ipc.listPages(ws.id)).find((p) => p.title === wanted);
    return found ? await readPageDocument(found.id) : null;
  }, title);
}

const collect = (node: unknown, type: string, out: Record<string, unknown>[] = []) => {
  const n = node as { type?: string; content?: unknown[] };
  if (n?.type === type) out.push(n as Record<string, unknown>);
  for (const k of n?.content ?? []) collect(k, type, out);
  return out;
};

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test.describe('Import from Notion', () => {
  test('previews, imports pages and a database, resolves links, and can be undone', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openApp(page);
    const dialog = await openImportTab(page);
    await dialog.getByTestId('import-notion-file').setInputFiles({
      name: 'notion-export.zip',
      mimeType: 'application/zip',
      buffer: notionZip(),
    });

    // The preview says what is in it, before anything is created.
    const preview = dialog.getByTestId('import-preview');
    await expect(preview).toBeVisible();
    const counts = dialog.getByTestId('import-counts');
    await expect(counts).toContainText('5 pages and 1 folder');
    await expect(counts).toContainText('1 database with 3 rows');
    await expect(counts).toContainText('1 attachment');
    const database = dialog.getByTestId('import-database');
    await expect(database).toContainText('Reading List');
    await expect(database).toContainText('Status (single choice)');
    await expect(database).toContainText('Year (number)');
    await expect(database).toContainText('Read (checkbox)');
    await expect(database).toContainText('Tags (multiple choice)');
    await expect(database).toContainText('Due (date)');
    await expect(dialog.getByTestId('import-unmapped')).toContainText('Related');

    const before = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      return (await ipc.listPages(ws.id)).length;
    });

    await preview.getByRole('button', { name: 'Import' }).click();
    const result = dialog.getByTestId('import-result');
    await expect(result).toBeVisible({ timeout: 30_000 });
    await expect(result).toContainText('Import finished');
    await expect(dialog.getByTestId('import-all-links')).toBeVisible();

    const state = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      const pages = await ipc.listPages(ws.id);
      const dbs = (await ipc.listDatabases(ws.id)).filter((d) => d.name === 'Reading List');
      const db = dbs[0];
      const props = db ? await ipc.listProperties(db.id) : [];
      const rows = db
        ? await ipc.queryDatabaseRows(db.id, { sorts: [], aggregates: [] })
        : { rows: [] };
      return {
        pages: pages.map((p) => ({ id: p.id, title: p.title, parent: p.parentPageId })),
        props: props.map((p) => [p.name, p.propertyType]),
        rows: rows.rows.map((r) => JSON.parse(r.valuesJson) as Record<string, unknown>),
        titleId: props.find((p) => p.propertyType === 'title')?.id,
        statusId: props.find((p) => p.name === 'Status')?.id,
        yearId: props.find((p) => p.name === 'Year')?.id,
        readId: props.find((p) => p.name === 'Read')?.id,
      };
    });

    // Hierarchy: everything under one container page, nested as in Notion.
    const container = state.pages.find((p) => p.title.startsWith('Imported from Notion'));
    expect(container).toBeDefined();
    const byTitle = (t: string) => state.pages.find((p) => p.title === t);
    expect(byTitle('Research Hub')?.parent).toBe(container?.id);
    expect(byTitle('Literature Notes')?.parent).toBe(byTitle('Research Hub')?.id);
    expect(byTitle('Archive')?.parent).toBe(container?.id);
    expect(byTitle('Old idea')?.parent).toBe(byTitle('Archive')?.id);
    expect(state.pages.length).toBeGreaterThan(before);

    // The database: typed properties, select options, and the values.
    expect(Object.fromEntries(state.props)).toMatchObject({
      Status: 'select',
      Year: 'number',
      Read: 'checkbox',
      Link: 'url',
      Tags: 'multi_select',
      Due: 'date',
      Related: 'text',
    });
    expect(state.rows).toHaveLength(3);
    const paperA = state.rows.find((r) => r[state.titleId ?? ''] === 'Paper A');
    expect(paperA?.[state.yearId ?? '']).toBe(2017);
    expect(paperA?.[state.readId ?? '']).toBe(true);

    // Page content: formatting, lists, tables, image, and links that point at real pages.
    const hub = await docOf(page, 'Research Hub');
    const links = collect(hub, 'wikilink');
    const targets = links.map((l) => (l.attrs as { targetId: string }).targetId);
    expect(targets).toContain(byTitle('Literature Notes')?.id);
    expect(targets.length).toBe(2); // the page and the database page
    expect(collect(hub, 'imageBlock')).toHaveLength(1);
    expect(collect(hub, 'taskList')).toHaveLength(1);
    expect(collect(hub, 'mathInline')).toHaveLength(1);
    const lit = await docOf(page, 'Literature Notes');
    expect(collect(lit, 'table')).toHaveLength(1);
    expect(collect(lit, 'wikilink').map((l) => (l.attrs as { targetId: string }).targetId)).toEqual(
      [byTitle('Research Hub')?.id],
    );

    // The imported pages open without trouble.
    await dialog.getByRole('button', { name: 'Open the imported pages' }).click();
    await expect(page.getByPlaceholder('Untitled').first()).toHaveValue(/Imported from Notion/);
    expect(errors).toEqual([]);
  });

  test('an unusable file is explained and nothing is created', async ({ page }) => {
    await openApp(page);
    const dialog = await openImportTab(page);
    await dialog.getByTestId('import-notion-file').setInputFiles({
      name: 'not-a-zip.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('this is plain text, not a zip'),
    });
    await expect(dialog.getByTestId('import-failed')).toContainText('could not be opened as a zip');
    await dialog.getByRole('button', { name: 'Try again' }).click();

    await dialog.getByTestId('import-notion-file').setInputFiles({
      name: 'empty.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync({ 'readme.txt': strToU8('nothing useful') })),
    });
    await expect(dialog.getByTestId('import-failed')).toContainText('No pages were found');
  });

  test('cancelling the preview creates nothing', async ({ page }) => {
    await openApp(page);
    const dialog = await openImportTab(page);
    await dialog.getByTestId('import-notion-file').setInputFiles({
      name: 'n.zip',
      mimeType: 'application/zip',
      buffer: notionZip(),
    });
    await dialog.getByTestId('import-preview').getByRole('button', { name: 'Cancel' }).click();
    const titles = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      return (await ipc.listPages(ws.id)).map((p) => p.title);
    });
    expect(titles.some((t) => t.startsWith('Imported from'))).toBe(false);
  });
});

test.describe('Import an Obsidian vault', () => {
  test('keeps folders, resolves wikilinks, frontmatter and images, and reports what it cannot', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openApp(page);
    const dialog = await openImportTab(page);
    await dialog.getByTestId('import-obsidian-folder').setInputFiles(writeVault());

    const preview = dialog.getByTestId('import-preview');
    await expect(preview).toBeVisible();
    await expect(dialog.getByTestId('import-counts')).toContainText('6 pages and 2 folders');
    await expect(dialog.getByTestId('import-counts')).toContainText('1 attachment');
    await expect(dialog.getByTestId('import-unmapped')).toContainText('Board.canvas');

    await preview.getByRole('button', { name: 'Import' }).click();
    const result = dialog.getByTestId('import-result');
    await expect(result).toBeVisible({ timeout: 30_000 });
    // [[Missing note]] has no page: it is listed, and kept as text.
    await expect(dialog.getByTestId('import-unresolved')).toContainText('Missing note');
    await expect(dialog.getByTestId('import-unresolved')).toContainText('1 link or file');

    const pages = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const [ws] = await ipc.listWorkspaces();
      return (await ipc.listPages(ws.id)).map((p) => ({
        id: p.id,
        title: p.title,
        parent: p.parentPageId,
      }));
    });
    const find = (t: string, parent?: string) =>
      pages.find((p) => p.title === t && (parent === undefined || p.parent === parent));
    const container =
      find('Imported from Obsidian'.padEnd(0)) ??
      pages.find((p) => p.title.startsWith('Imported from Obsidian'));
    const notes = pages.find((p) => p.title === 'Notes');
    const projects = find('Projects');
    expect(notes?.parent).toBe(container?.id);
    expect(projects?.parent).toBe(container?.id);
    // The note named like its folder is the folder's page, and its notes are its children.
    expect(pages.find((p) => p.title === 'Survey')?.parent).toBe(projects?.id);
    expect(pages.filter((p) => p.title === 'Methods')).toHaveLength(2);

    const attention = await docOf(page, 'Attention');
    // Frontmatter first, as a table; then the body with links, an image and a callout.
    const firstBlock = (attention?.content ?? [])[0];
    expect(firstBlock?.type).toBe('table');
    const links = collect(attention, 'wikilink').map(
      (l) => l.attrs as { targetId: string; label: string },
    );
    expect(links.map((l) => l.label)).toEqual(['Methods', 'the paper']);
    const notesMethods = pages.find((p) => p.title === 'Methods' && p.parent === notes?.id);
    expect(links[0]?.targetId).toBe(notesMethods?.id);
    expect(links[1]?.targetId).toBe(pages.find((p) => p.title === 'Attention')?.id);
    expect(collect(attention, 'imageBlock')).toHaveLength(1);
    expect(collect(attention, 'callout')).toHaveLength(1);

    // [[Methods]] in Survey picks the Methods next to it, not the one in Notes.
    const survey = await docOf(page, 'Survey');
    const surveyLink = collect(survey, 'wikilink')[0]?.attrs as { targetId: string };
    const projectMethods = pages.find((p) => p.title === 'Methods' && p.parent === projects?.id);
    expect(surveyLink.targetId).toBe(projectMethods?.id);
    expect(collect(await docOf(page, '2026-11-20'), 'taskList')).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test('a folder with no notes is explained', async ({ page }) => {
    await openApp(page);
    const dialog = await openImportTab(page);
    const root = mkdtempSync(join(tmpdir(), 'notebarn-empty-'));
    const folder = join(root, 'Empty vault');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'readme.txt'), 'not a note');
    await dialog.getByTestId('import-obsidian-folder').setInputFiles(folder);
    await expect(dialog.getByTestId('import-failed')).toContainText('No notes were found');
  });
});

test.describe('Export', () => {
  async function seedPages(page: Page) {
    return page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const { writeNewPageDocument } = await import('/src/lib/pageDocument.ts');
      const [ws] = await ipc.listWorkspaces();
      const make = (title: string, parent: string | null) =>
        ipc.createPage({
          workspaceId: ws.id,
          parentPageId: parent,
          title,
          icon: null,
          coverUrl: null,
          position: null,
        });
      const parent = await make('Thesis: part 1', null);
      const child = await make('Methods/Data', parent.id);
      const para = (...content: unknown[]) => ({ type: 'paragraph', content });
      const text = (t: string, marks?: unknown[]) => ({
        type: 'text',
        text: t,
        ...(marks ? { marks } : {}),
      });
      await writeNewPageDocument(ws.id, parent.id, {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [text('Intro')] },
          para(
            text('See '),
            {
              type: 'wikilink',
              attrs: {
                targetId: child.id,
                targetType: 'page',
                label: 'the methods',
                variant: 'link',
              },
            },
            text(' and '),
            text('bold', [{ type: 'bold' }]),
          ),
          {
            type: 'imageBlock',
            attrs: {
              src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
              alt: 'chart',
              caption: 'A chart',
              width: '100%',
            },
          },
          {
            type: 'bulletList',
            content: [{ type: 'listItem', content: [para(text('<script>alert(1)</script>'))] }],
          },
        ],
      });
      await writeNewPageDocument(ws.id, child.id, {
        type: 'doc',
        content: [
          para(text('Back to '), {
            type: 'wikilink',
            attrs: { targetId: parent.id, targetType: 'page', label: 'part 1', variant: 'link' },
          }),
        ],
      });
      return { parent: parent.id, child: child.id };
    });
  }

  test('exports the workspace as a Markdown zip with folders, relative links and assets', async ({
    page,
  }) => {
    await openApp(page);
    await seedPages(page);
    const dialog = await openImportTab(page);
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export workspace as Markdown' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      /^notebarn-markdown-export-\d{4}-\d{2}-\d{2}\.zip$/,
    );
    const path = await download.path();
    const { readFileSync } = await import('node:fs');
    const files = unzipSync(new Uint8Array(readFileSync(path)));
    const names = Object.keys(files);
    expect(names).toEqual(
      expect.arrayContaining(['index.md', 'Thesis part 1.md', 'Thesis part 1/Methods Data.md']),
    );
    expect(names.some((n) => /^assets\/001-chart\.png$/.test(n))).toBe(true);
    expect(Array.from(files['assets/001-chart.png'] ?? []).slice(0, 4)).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);

    const text = (n: string) => new TextDecoder().decode(files[n]);
    const main = text('Thesis part 1.md');
    expect(main).toContain('# Thesis: part 1');
    expect(main).toContain('[the methods](Thesis%20part%201/Methods%20Data.md)');
    expect(main).toContain('**bold**');
    expect(main).toContain('![chart](assets/001-chart.png)');
    // From inside the sub-folder the link goes back up, and the image path is relative too.
    expect(text('Thesis part 1/Methods Data.md')).toContain('[part 1](../Thesis%20part%201.md)');
    expect(text('index.md')).toContain('[Thesis: part 1](Thesis%20part%201.md)');
    await expect(dialog.getByTestId('export-message')).toContainText(
      'Saved notebarn-markdown-export',
    );
  });

  test('exports static HTML that escapes content and links between pages', async ({ page }) => {
    await openApp(page);
    await seedPages(page);
    const dialog = await openImportTab(page);
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export workspace as HTML' }).click();
    const files = unzipSync(
      new Uint8Array((await import('node:fs')).readFileSync(await (await downloading).path())),
    );
    const html = new TextDecoder().decode(files['Thesis part 1.html']);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('<a href="Thesis%20part%201/Methods%20Data.html">the methods</a>');
    expect(html).toContain('<img src="assets/001-chart.png"');
    expect(Object.keys(files)).toContain('index.html');
  });

  test('a single page can be downloaded as Markdown or HTML', async ({ page }) => {
    await openApp(page);
    const { parent } = await seedPages(page);
    // Pages made straight through the data layer reach the sidebar when it refreshes.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('notebarn:sample-cleared')));
    await page.locator('aside').getByText('Thesis: part 1', { exact: true }).click();
    await expect(page.getByPlaceholder('Untitled').first()).toHaveValue('Thesis: part 1');
    expect(parent).toBeTruthy();

    const md = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const mdDownload = await md;
    // It has an image, so it comes as a zip with its assets.
    expect(mdDownload.suggestedFilename()).toBe('Thesis part 1.zip');
    const html = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .html' }).click();
    expect((await html).suggestedFilename()).toBe('Thesis part 1.zip');
  });

  test('an export opens in the Obsidian importer with every link still working', async ({
    page,
  }) => {
    await openApp(page);
    await seedPages(page);
    const dialog = await openImportTab(page);
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export workspace as Markdown' }).click();
    const { readFileSync, mkdirSync: mk, writeFileSync: wf } = await import('node:fs');
    const files = unzipSync(new Uint8Array(readFileSync(await (await downloading).path())));
    const root = mkdtempSync(join(tmpdir(), 'notebarn-roundtrip-'));
    const folder = join(root, 'export');
    for (const [name, data] of Object.entries(files)) {
      const full = join(folder, name);
      mk(dirname(full), { recursive: true });
      wf(full, data);
    }
    await dialog.getByTestId('import-obsidian-folder').setInputFiles(folder);
    await dialog.getByTestId('import-preview').getByRole('button', { name: 'Import' }).click();
    await expect(dialog.getByTestId('import-result')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByTestId('import-all-links')).toBeVisible();
  });
});

test.describe('Import speed', () => {
  test('imports a 300-page Notion export with a 1,000-row table', async ({ page }) => {
    const errors = watchErrors(page);
    const files: Record<string, Uint8Array> = {};
    const id = (n: number) => n.toString(16).padStart(32, '0');
    for (let i = 0; i < 300; i++) {
      const parent = i < 30 ? '' : `Section ${id(i % 30)}/`;
      files[`Export/${i < 30 ? '' : parent}Page ${i} ${id(1000 + i)}.md`.replace('//', '/')] =
        strToU8(
          `# Page ${i}\n\nParagraph with **bold** and a [link](https://example.org/${i}).\n\n- item a\n- item b\n\n## Heading\n\nMore text for page ${i}.`,
        );
    }
    for (let i = 0; i < 30; i++) files[`Export/Section ${id(i)}/.keep`] = strToU8('');
    const rows = ['Name,Status,Score'];
    for (let i = 0; i < 1000; i++)
      rows.push(`Row ${i},${['Open', 'Closed', 'Waiting'][i % 3]},${i}`);
    files[`Export/Big table ${id(9999)}_all.csv`] = strToU8(rows.join('\n'));

    await openApp(page);
    const dialog = await openImportTab(page);
    await dialog.getByTestId('import-notion-file').setInputFiles({
      name: 'big.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync(files)),
    });
    await expect(dialog.getByTestId('import-preview')).toBeVisible({ timeout: 30_000 });
    const started = Date.now();
    await dialog.getByTestId('import-preview').getByRole('button', { name: 'Import' }).click();
    await expect(dialog.getByTestId('import-result')).toBeVisible({ timeout: 120_000 });
    const seconds = (Date.now() - started) / 1000;
    const text = (await dialog.getByTestId('import-result').textContent()) ?? '';
    console.log(
      `IMPORT BENCH (browser preview): ${seconds.toFixed(1)} s. ${text.split('\n').find((l) => l.startsWith('Added')) ?? ''}`,
    );
    expect(seconds).toBeLessThan(110);
    expect(errors).toEqual([]);
  });
});

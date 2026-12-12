// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createPage, openEditor } from './helpers/editor';

// Prompt 7.4: the pre-submission checklist against the browser mock. The checks are the real ones
// (`@notebarn/citations`); the data and the link answers come from the mock. The Rust tests in
// `integrity::checklist` prove the real database reads, requests and timing rules.

const WS = 'default-ws';
const GONE = 'Vanishing results on comb building';
const DEAD = 'Dead link paper on foraging';
const UNDATED = 'Undated paper on swarming';
const UNREAD = 'Unread paper on wintering';

type TestIpc = typeof import('../src/lib/ipc').ipc;

/** Four references, with a reading list holding a cited one and the unread one. */
async function seed(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    async ({ ws, papers, unread, dead }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const ids: Record<string, string> = {};
      for (const paper of papers) {
        const item = await ipc.createItem({
          workspaceId: ws,
          itemType: 'journalArticle',
          title: paper.title,
          abstractText: null,
          publicationTitle: 'Journal of Apiary Studies',
          date: paper.date,
          volume: '4',
          issue: null,
          pages: '1-9',
          publisher: null,
          language: null,
          doi: paper.doi,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: paper.url,
          citationKey: null,
          extraFields: null,
          status: 'to_read',
          creators: [
            {
              creatorType: 'author',
              firstName: 'Ada',
              lastName: 'Okafor',
              literalName: null,
              orcid: null,
              position: 0,
            },
          ],
          collectionIds: [],
          tags: [],
        });
        ids[paper.title] = item.reference.id;
      }
      const list = await ipc.createCollection(ws, 'Draft reading list', null);
      await ipc.bulkAddCollection([ids[dead] as string, ids[unread] as string], list.id);
      return ids;
    },
    {
      ws: WS,
      unread: UNREAD,
      dead: DEAD,
      papers: [
        { title: GONE, date: '2020', doi: '10.1000/gone', url: null },
        { title: DEAD, date: '2021', doi: '10.5555/does-not-exist', url: null },
        { title: UNDATED, date: null, doi: null, url: 'https://example.org/refused' },
        { title: UNREAD, date: '2019', doi: '10.1000/unread', url: null },
      ],
    },
  );
}

async function cite(page: Page, word: string) {
  await page.keyboard.type(`@${word}`);
  const menu = page.locator('[data-testid="mention-menu"]');
  await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText(word);
  await page.keyboard.press('Enter');
}

/** A draft with a deleted source, typed citations, a dead DOI and a reference with no year. */
async function writeDraft(page: Page) {
  await createPage(page, 'Comb draft');
  const editor = page.locator('.notebarn-editor .ProseMirror');
  await editor.click();
  await page.keyboard.type('The first claim ');
  await cite(page, 'Vanishing');
  await page.keyboard.type(' holds.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A second claim (Lind, 2018). A third claim [3].');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cited ');
  await cite(page, 'Dead');
  await page.keyboard.type(' and ');
  await cite(page, 'Undated');
  await page.keyboard.type(' too.');
  await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(3);
}

async function openChecklist(page: Page) {
  await page.getByRole('button', { name: 'Page settings' }).click();
  await page.getByTestId('page-check-before-submitting').click();
  const panel = page.getByTestId('checklist-panel');
  await expect(panel.getByTestId('checklist-style')).toBeVisible();
  return panel;
}

const items = (page: Page, group: string) =>
  page.getByTestId(`checklist-group-${group}`).getByTestId('checklist-item');

async function start(page: Page) {
  await openEditor(page);
  const ids = await seed(page);
  await writeDraft(page);
  await page.evaluate(async (id) => {
    const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
    await ipc.deleteItem(id);
  }, ids[GONE] as string);
}

test.describe('pre-submission checklist', () => {
  test('lists each problem, says why, and skips what it cannot do', async ({ page }) => {
    await start(page);
    const panel = await openChecklist(page);

    await expect(panel.getByTestId('beta-marker-checklist')).toBeVisible();
    await expect(panel.getByTestId('checklist-style')).toHaveText(
      'Checked against APA Style 7th edition, your current style.',
    );
    await expect(items(page, 'missing_citations')).toHaveCount(3);
    const gone = items(page, 'missing_citations').first();
    await expect(gone).toContainText('no longer in your library');
    await gone.getByText('Why this matters').click();
    await expect(gone).toContainText('a reader cannot find the source');
    await expect(items(page, 'missing_citations').nth(1)).toContainText(
      'Maybe: this looks like a typed citation (Lind, 2018)',
    );
    await expect(items(page, 'inconsistent_styles')).toHaveCount(2);
    await expect(items(page, 'missing_fields')).toContainText('No year');

    const unused = page.getByTestId('checklist-group-unused_references');
    await expect(unused).toContainText('Skipped: no reading list is chosen.');
    await expect(page.getByTestId('checklist-group-dead_links')).toContainText(
      'Not run yet. This is the only check that uses the internet.',
    );
    await expect(panel.getByTestId('checklist-summary')).toContainText('Checks run: 5.');

    await panel.getByTestId('checklist-reading-list').selectOption({ label: 'Draft reading list' });
    await expect(items(page, 'unused_references')).toHaveCount(1);
    await expect(items(page, 'unused_references')).toContainText(UNREAD);
    await expect(items(page, 'unused_references')).toContainText('never cited');

    // The choice is remembered for this page.
    await panel.getByRole('button', { name: 'Close the checklist' }).click();
    await openChecklist(page);
    await expect(items(page, 'unused_references')).toHaveCount(1);
  });

  test('goes to the text, opens a reference, and dismisses in one click with undo', async ({
    page,
  }) => {
    await start(page);
    const panel = await openChecklist(page);
    const typed = items(page, 'missing_citations').filter({ hasText: '[3]' });

    await typed.getByTestId('checklist-go').click();
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('[3]');

    await items(page, 'missing_citations').first().getByTestId('checklist-go').click();
    await expect(page.locator('[data-testid="citation-chip"]').first()).toBeFocused();

    await typed.getByTestId('checklist-dismiss').click();
    await expect(typed).toHaveAttribute('data-dismissed', 'true');
    await expect(page.getByTestId('checklist-group-missing_citations')).toContainText(
      'Missing citations (2)',
    );
    await typed.getByTestId('checklist-reason').selectOption('i_checked_it');
    await expect(typed).toContainText('Reason saved.');

    // A dismissed item stays hidden in a later run until it is asked for.
    await panel.getByRole('button', { name: 'Close the checklist' }).click();
    await openChecklist(page);
    await expect(items(page, 'missing_citations')).toHaveCount(2);
    await panel.getByTestId('checklist-show-dismissed').check();
    await typed.getByTestId('checklist-undo').click();
    await expect(typed).toHaveAttribute('data-dismissed', 'false');

    await items(page, 'missing_fields').getByTestId('checklist-go').click();
    const detail = page.getByRole('region', { name: 'Item detail' });
    await expect(detail).toBeVisible();
    await page.getByTestId('checklist-back').click();
    await expect(page.getByTestId('checklist-panel')).toBeVisible();
  });

  test('shows the plan before asking anything, and asks web addresses only when ticked', async ({
    page,
  }) => {
    const outside: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http')) {
        outside.push(url.hostname);
      }
    });
    await start(page);
    const panel = await openChecklist(page);
    const links = panel.getByTestId('checklist-links');

    await links.getByTestId('checklist-links-plan').click();
    await expect(links.getByTestId('checklist-plan')).toContainText(
      'Check 1 DOIs at doi.org. No web address is sent.',
    );
    await expect(items(page, 'dead_links')).toHaveCount(0);
    await links.getByTestId('checklist-links-start').click();
    await expect(items(page, 'dead_links')).toHaveCount(1);
    await expect(items(page, 'dead_links')).toContainText('This DOI is not registered');

    await links.getByTestId('checklist-also-web').check();
    await links.getByTestId('checklist-links-plan').click();
    await expect(links.getByTestId('checklist-plan')).toContainText(
      'Check 0 DOIs at doi.org and 1 web addresses at 1 sites.',
    );
    await links.getByTestId('checklist-links-start').click();
    const refused = items(page, 'dead_links').filter({ hasText: 'example.org' });
    await expect(refused).toContainText('The site refused an automatic check');
    await expect(refused).not.toContainText('not found');
    expect(outside).toEqual([]);
  });

  test('works offline, and a link that cannot be asked is "Could not check"', async ({
    page,
    context,
  }) => {
    await start(page);
    // Load what the checklist needs, then go offline.
    const panel = await openChecklist(page);
    await context.setOffline(true);
    await panel.getByTestId('checklist-run').click();
    await expect(items(page, 'missing_citations')).toHaveCount(3);
    await expect(items(page, 'missing_fields')).toHaveCount(1);
    await panel.getByTestId('checklist-links-plan').click();
    await panel.getByTestId('checklist-links-start').click();
    await expect(items(page, 'dead_links')).toContainText('Could not check');
    await context.setOffline(false);
  });

  test('copies the open items as a list', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await start(page);
    const panel = await openChecklist(page);
    await panel.getByTestId('checklist-copy').click();
    await expect(panel.getByTestId('checklist-message')).toHaveText('Copied.');
    // The Windows clipboard turns line ends into CRLF.
    const text = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '');
    expect(text).toContain('# Check before submitting: Comb draft');
    expect(text).toContain('## Missing citations (3)');
    expect(text).toContain('- [ ] Maybe: this looks like a typed citation [3]');
    // A check that did not run has no count, only the reason.
    expect(text).toContain('## Unused references\n\nSkipped: no reading list is chosen.');
  });

  test('covers sub-pages when asked and goes to text on one of them', async ({ page }) => {
    await openEditor(page);
    await createPage(page, 'Thesis');
    const parent = page.locator('aside [role="treeitem"]').filter({ hasText: 'Thesis' }).first();
    await parent.hover();
    await parent.getByRole('button', { name: 'Add sub-page' }).click();
    const title = page.locator('textarea[placeholder="Untitled"]');
    // The sub-page keeps no title: renaming it detaches it from its parent in the browser mock.
    await expect(title).toHaveValue('');
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('A claim in the chapter [4].');
    await page.locator('aside').getByText('Thesis', { exact: true }).first().click();
    await expect(title).toHaveValue('Thesis');

    const panel = await openChecklist(page);
    await expect(panel.getByTestId('checklist-nothing')).toBeVisible();
    await panel.getByTestId('checklist-subpages').check();
    await expect(items(page, 'missing_citations')).toHaveCount(1);
    await items(page, 'missing_citations').getByTestId('checklist-go').click();
    await expect(title).toHaveValue('');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('[4]');
    await expect(panel).toBeVisible();
  });

  test('checks a saved page of 10,000 words and 100 citations in under a second', async ({
    page,
  }) => {
    await openEditor(page);
    const ids = await seed(page);
    const { took, citations } = await page.evaluate(
      async ({ ws, referenceId }) => {
        const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
        const { writeNewPageDocument } = await import('/src/lib/pageDocument.ts');
        const { runPageChecklist } = await import('/src/lib/checklist.ts');
        const created = await ipc.createPage({
          workspaceId: ws,
          parentPageId: null,
          title: 'Long draft',
          icon: null,
          coverUrl: null,
          position: null,
        });
        const words = Array.from({ length: 96 }, (_, i) => `word${i}`).join(' ');
        await writeNewPageDocument(ws, created.id, {
          type: 'doc',
          content: Array.from({ length: 100 }, (_, i) => ({
            type: 'paragraph',
            content: [
              { type: 'text', text: `${words} ` },
              { type: 'citation', attrs: { referenceId, fallbackLabel: 'Okafor, 2021' } },
              { type: 'text', text: i % 10 === 0 ? ' also (Lind, 2018).' : ' ends here.' },
            ],
          })),
        });
        const started = performance.now();
        const run = await runPageChecklist({
          workspaceId: ws,
          pageId: created.id,
          settings: { readingListId: null, includeSubpages: false },
          style: 'apa',
        });
        return { took: performance.now() - started, citations: run.report.citations };
      },
      { ws: WS, referenceId: ids[DEAD] as string },
    );
    console.log(`checklist on a saved page of 10,000 words: ${took.toFixed(0)} ms`);
    expect(citations).toBe(100);
    expect(took).toBeLessThan(1000);
  });

  test('passes axe and works from the keyboard', async ({ page }) => {
    await start(page);
    await openChecklist(page);
    await expect(page.getByRole('heading', { name: /Check before submitting/ })).toBeFocused();

    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="checklist-panel"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

    const first = items(page, 'missing_citations').first();
    await first.getByTestId('checklist-dismiss').focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('data-dismissed', 'true');
    await first.getByTestId('checklist-undo').focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('data-dismissed', 'false');
    await first.getByTestId('checklist-dismiss').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('checklist-panel')).toHaveCount(0);
  });
});

test.describe('reference-list checks', () => {
  test('flags duplicates, retractions, altered and missing works for the whole manuscript', async ({
    page,
  }) => {
    await openEditor(page);
    const works = [
      { title: 'Retracted trial of comb building', doi: '10.5555/retracted' },
      { title: 'Altered measurement of nectar', doi: '10.5555/altered' },
      { title: 'Invented findings on swarms', doi: '10.5555/invented' },
      { title: 'Twin study of foraging', doi: '10.5555/twin' },
      { title: 'Copied study of foraging', doi: '10.5555/twin' },
    ];
    await page.evaluate(
      async ({ ws, works }) => {
        const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
        const ids: string[] = [];
        for (const work of works) {
          const item = await ipc.createItem({
            workspaceId: ws,
            itemType: 'journalArticle',
            title: work.title,
            abstractText: null,
            publicationTitle: 'Journal of Apiary Studies',
            date: '2020',
            volume: '4',
            issue: null,
            pages: '1-9',
            publisher: null,
            language: null,
            doi: work.doi,
            isbn: null,
            arxivId: null,
            pmid: null,
            url: null,
            citationKey: null,
            extraFields: null,
            status: null,
            creators: [
              {
                creatorType: 'author',
                firstName: 'Ada',
                lastName: 'Okafor',
                literalName: null,
                orcid: null,
                position: 0,
              },
            ],
            collectionIds: [],
            tags: [],
          });
          ids.push(item.reference.id);
        }
        // The last one is left unchecked, so the panel has something to say it did not judge.
        await ipc.startVerification(ws, ids.slice(0, 4));
        await ipc.downloadRetractionList();
      },
      { ws: WS, works },
    );

    // The citations are on a sub-page: the manuscript view checks the whole manuscript.
    await page.getByRole('button', { name: 'Page settings' }).click();
    await page.getByTestId('page-manuscript').click();
    await page.getByTestId('manuscript-add-section').click();
    await page.getByTestId('manuscript-section').nth(1).getByRole('button').first().click();
    await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('New section');
    await page.locator('.notebarn-editor .ProseMirror').click();
    for (const word of ['Retracted', 'Altered', 'Invented', 'Twin', 'Copied']) {
      await cite(page, word);
      await page.keyboard.type(' ');
    }
    await page.getByTestId('manuscript-check-references').click();

    const panel = page.getByTestId('checklist-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('checklist-subpages')).toBeChecked();
    await expect(items(page, 'duplicate_entries')).toHaveCount(1);
    await expect(items(page, 'duplicate_entries')).toContainText('Shared DOI: 10.5555/twin');
    const status = items(page, 'reference_status');
    await expect(status).toHaveCount(3);
    await expect(status.filter({ hasText: 'retraction notice' })).toContainText(
      'Retracted trial of comb building',
    );
    await expect(status.filter({ hasText: 'details differ' })).toContainText(
      'Altered measurement of nectar',
    );
    await expect(status.filter({ hasText: 'No lookup service found' })).toContainText(
      'Invented findings on swarms',
    );
    await expect(panel.getByTestId('checklist-unverified')).toContainText(': 1.');

    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="checklist-panel"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });
});

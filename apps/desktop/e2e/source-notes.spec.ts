// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Prompt 7.3: source notes and journal lists against the browser mock. The mock stands in for the
// matching ("on a list" means the journal's name is on it); the Rust tests in
// `integrity::source_hints` prove the real rules, files and requests.

const WS = 'default-ws';

const LISTED = 'Sleep and memory in a listed journal';
const UNLISTED = 'Sleep and memory in another journal';
const PREPRINT = 'A comb study published later';

type TestIpc = typeof import('../src/lib/ipc').ipc;

async function seed(page: Page) {
  await page.evaluate(
    async ({ ws, papers }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      for (const paper of papers) {
        await ipc.createItem({
          workspaceId: ws,
          itemType: paper.type,
          title: paper.title,
          abstractText: null,
          publicationTitle: paper.journal,
          date: '2024',
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: null,
          doi: paper.doi,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: null,
          citationKey: null,
          extraFields: null,
          status: 'to_read',
          creators: [],
          collectionIds: [],
          tags: [],
        });
      }
    },
    {
      ws: WS,
      papers: [
        {
          title: LISTED,
          type: 'journalArticle',
          journal: 'Journal of Odd Results',
          doi: '10.1000/listed',
        },
        {
          title: UNLISTED,
          type: 'journalArticle',
          journal: 'Journal of Sleep Research',
          doi: '10.1000/unlisted',
        },
        { title: PREPRINT, type: 'preprint', journal: null, doi: '10.1000/preprint' },
        {
          title: 'The published comb study',
          type: 'journalArticle',
          journal: 'Journal of Open Results',
          doi: '10.5555/published.1',
        },
      ],
    },
  );
}

async function openLibrary(page: Page) {
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
    ),
  );
}

async function start(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  await seed(page);
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id} (${v.impact}): ${n.html.slice(0, 160)} :: ${n.any[0]?.message ?? ''}`,
    ),
  );
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

const rows = (page: Page) => page.locator('[role="grid"] [role="row"][data-row-index]');

async function openReference(page: Page, title: string) {
  const row = rows(page).filter({ hasText: title });
  await row.hover();
  await row.getByRole('button', { name: `Open ${title}` }).click();
  await expect(page.getByTestId('verification-section')).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Online lookups', exact: true }).click();
  await expect(dialog.getByTestId('journal-lists')).toBeVisible();
  return dialog;
}

async function importList(page: Page, name: string, content: string) {
  const dialog = await openSettings(page);
  await dialog.getByTestId('journal-list-file').setInputFiles({
    name: 'mine.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(content),
  });
  await dialog.getByTestId('journal-list-name').fill(name);
  await dialog.getByTestId('journal-list-date').fill('2026-03-01');
  await dialog.getByTestId('journal-list-import').click();
  await expect(dialog.getByTestId('journal-lists-message')).toContainText('Imported');
  return dialog;
}

test.describe('Source notes', () => {
  test('with no list a journal article has no section at all, and no list is bundled', async ({
    page,
  }) => {
    await start(page);
    const dialog = await openSettings(page);
    await expect(dialog.getByTestId('journal-lists')).toContainText('No list is on this computer.');
    await expect(dialog.getByTestId('journal-lists')).toContainText('Journal list: DOAJ, CC0');
    await expect(dialog.getByTestId('online-host-doaj')).toContainText('doaj.org');
    await expect(dialog.getByTestId('online-host-doaj_files')).toContainText('amazonaws.com');
    await page.keyboard.press('Escape');
    await openLibrary(page);
    await openReference(page, LISTED);
    await expect(page.getByTestId('source-notes')).toHaveCount(0);
  });

  test('a journal on an imported list shows the name, date, match and the sentence; others nothing', async ({
    page,
  }) => {
    await start(page);
    const settings = await importList(page, 'Library school list', 'Journal of Odd Results\n');
    const entry = settings.getByTestId('journal-list');
    await expect(entry).toContainText('Library school list');
    await expect(entry).toContainText('List dated 2026-03-01 · 1 journals.');
    await expect(entry).toContainText('Imported from a file you chose');
    await expect(entry).toContainText('can only match references that have no ISSN');
    await scan(page, '[data-testid="journal-lists"]');
    await page.keyboard.press('Escape');

    await openLibrary(page);
    await openReference(page, LISTED);
    const section = page.getByTestId('source-notes');
    await expect(section).toContainText(
      'Appears on a list you imported: Library school list, 2026-03-01',
    );
    await expect(section).toContainText(
      "Lists are someone's opinion and can be wrong. Check the journal yourself.",
    );
    await section.getByText('Why', { exact: true }).click();
    await expect(section).toContainText('Weak: matched by name only.');
    await expect(section).toContainText('dated 2026-03-01.');
    await expect(section.getByTestId('beta-marker-source_hints')).toBeVisible();
    await scan(page, '[data-testid="source-notes"]');

    await page.keyboard.press('Escape');
    await openReference(page, UNLISTED);
    await expect(page.getByTestId('source-notes')).toHaveCount(0);
  });

  test('one click dismisses by keyboard, a reason is optional, and undo brings the note back', async ({
    page,
  }) => {
    await start(page);
    await importList(page, 'Library school list', 'Journal of Odd Results\n');
    await page.keyboard.press('Escape');
    await openLibrary(page);
    await openReference(page, LISTED);
    const note = page.getByTestId('source-note');
    await note.getByTestId('source-dismiss').focus();
    await page.keyboard.press('Enter');
    await expect(note).toHaveAttribute('data-dismissed', 'true');
    await note.getByTestId('source-reason').selectOption('i_checked_it');
    await expect(note).toContainText('Reason saved.');
    await note.getByTestId('source-undo').click();
    await expect(note).toHaveAttribute('data-dismissed', 'false');
  });

  test('the DOAJ download says the size first, and the note is plain information', async ({
    page,
  }) => {
    await start(page);
    const dialog = await openSettings(page);
    await dialog.getByTestId('doaj-download').click();
    const ask = page.getByRole('dialog').filter({ hasText: 'Download the DOAJ journal list?' });
    await expect(ask).toContainText('26.1 MB');
    await expect(ask).toContainText('doaj.org');
    await expect(ask).toContainText('Nothing about your library is sent.');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog.getByTestId('journal-list')).toHaveCount(0);
    await dialog.getByTestId('doaj-download').click();
    await page.getByTestId('doaj-download-confirm').click();
    await expect(dialog.getByTestId('journal-list')).toContainText('DOAJ journal list');
    await page.keyboard.press('Escape');

    await openLibrary(page);
    await openReference(page, 'The published comb study');
    await expect(page.getByTestId('source-notes')).toContainText(
      'Listed in DOAJ (journal list of 2026-11-07)',
    );
    await page.keyboard.press('Escape');

    // Removing the list asks first and takes its notes with it.
    const again = await openSettings(page);
    await again.getByRole('button', { name: 'Remove list DOAJ journal list' }).click();
    await page.getByTestId('journal-list-remove-confirm').click();
    await expect(again.getByTestId('journal-list')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('source-notes')).toHaveCount(0);
  });

  test('a preprint shows both versions, links them on request and changes neither', async ({
    page,
  }) => {
    await start(page);
    await openLibrary(page);
    await openReference(page, PREPRINT);
    const section = page.getByTestId('source-notes');
    await expect(section).toContainText('This is a preprint (server not named)');
    await section.getByTestId('source-look-published').click();
    await expect(section).toContainText('A published version may exist: 10.5555/published.1');
    await expect(section.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      'https://doi.org/10.5555/published.1',
    );
    // The published version is already in the library, so it is not offered for adding.
    await expect(section.getByTestId('source-add-published')).toHaveCount(0);
    await section.getByTestId('source-link').click();
    await expect(section.getByTestId('source-linked')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Review in Duplicates' })).toBeVisible();
    await section.getByTestId('source-unlink').click();
    await expect(section.getByTestId('source-link')).toBeVisible();
    await scan(page, '[data-testid="source-notes"]');
    await page.keyboard.press('Escape');
    await expect(rows(page).filter({ hasText: PREPRINT })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: 'The published comb study' })).toHaveCount(1);
  });

  test('"Has source notes" shows only the references with an open note', async ({ page }) => {
    await start(page);
    await openLibrary(page);
    await expect(rows(page).filter({ hasText: UNLISTED })).toHaveCount(1);
    const all = await rows(page).count();
    expect(all).toBeGreaterThanOrEqual(4);
    const filter = page.getByTestId('library-has-source-notes');
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText(PREPRINT);
    await filter.click();
    await expect(rows(page)).toHaveCount(all);
  });
});

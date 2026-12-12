// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

async function addReference(page: Page, family: string, year: string, title: string) {
  return page.evaluate(
    async (work) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const item = await ipc.createItem({
        workspaceId: 'default-ws',
        itemType: 'journalArticle',
        title: work.title,
        abstractText: null,
        publicationTitle: 'Journal of Worked Examples',
        date: work.year,
        volume: '1',
        issue: null,
        pages: null,
        publisher: null,
        language: 'en',
        doi: null,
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
            lastName: work.family,
            literalName: null,
            orcid: null,
            position: 0,
          },
        ],
        collectionIds: null,
        tags: null,
      });
      return item.reference.id;
    },
    { family, year, title },
  );
}

async function cite(page: Page, query: string, expectedTitle: string) {
  await page.keyboard.type(query);
  const menu = page.locator('[data-testid="mention-menu"]');
  await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText(expectedTitle);
  await page.keyboard.press('Enter');
}

async function openManuscript(page: Page) {
  await page.getByRole('button', { name: 'Page settings' }).click();
  await page.getByTestId('page-manuscript').click();
  await expect(page.getByTestId('manuscript-panel')).toBeVisible();
}

interface SentRequest {
  kind: string;
  styleId: string;
  numberHeadings: boolean;
  title: string;
  authors: string;
  sections: Array<{ heading: string | null; numbered: boolean }>;
}

const lastRequest = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as { __notebarn_manuscript_mock: SentRequest[] }
      ).__notebarn_manuscript_mock.at(-1) as SentRequest,
  );

test.describe('Manuscript view', () => {
  test('counts words and cited sources as you write, and exports with the network off', async ({
    page,
    context,
  }) => {
    await openEditor(page);
    await addReference(page, 'Okafor', '2019', 'Counting examples');
    await addReference(page, 'Rivera', '2021', 'Sorting examples');
    await openManuscript(page);
    await context.setOffline(true);

    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    const before = (await page.getByTestId('manuscript-word-count').textContent()) ?? '';
    await page.keyboard.type('Four more words here ');
    await cite(page, '@counting', 'Counting examples');
    await page.keyboard.type(' and ');
    await cite(page, '@sorting', 'Sorting examples');
    await page.keyboard.type(' ');
    await cite(page, '@counting', 'Counting examples');

    const count = Number(before.split(' ')[0]) + 5;
    await expect(page.getByTestId('manuscript-word-count')).toHaveText(`${count} words`);
    await expect(page.getByTestId('manuscript-citation-count')).toHaveText(
      'Citations: 3. Different sources: 2.',
    );
    await page.getByText('Show the sources').click();
    await expect(page.getByTestId('manuscript-source-list').locator('li')).toHaveText([
      'Okafor, 2019',
      'Rivera, 2021',
    ]);

    await page.getByTestId('manuscript-authors').fill('Ada Okafor');
    await page.getByTestId('manuscript-export-docx').click();
    const result = page.getByTestId('manuscript-export-result');
    await expect(result).toContainText('.docx');
    await expect(result).toContainText('Citations: 3. In the bibliography: 2.');
    const sent = await lastRequest(page);
    expect(sent).toMatchObject({ kind: 'docx', styleId: 'apa', authors: 'Ada Okafor' });

    // The style chosen here is the one the page and the export use.
    await page.getByTestId('citation-style-ieee').check();
    await expect(page.locator('[data-testid="citation-text"]').first()).toHaveText('[1]');
    await page.getByTestId('manuscript-export-pdf').click();
    await expect(result).toContainText('.pdf');
    expect(await lastRequest(page)).toMatchObject({ kind: 'pdf', styleId: 'ieee' });
  });

  test('builds the sections from a template, in the order and numbering chosen', async ({
    page,
  }) => {
    await openEditor(page);
    await openManuscript(page);
    const sections = page.getByTestId('manuscript-section');
    await expect(sections).toHaveCount(1);

    await page.getByTestId('manuscript-add-template').click();
    await expect(sections).toHaveCount(7);
    // A section is a page of its own that can be opened and written in.
    await sections.getByRole('button', { name: 'Methods', exact: true }).click();
    await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('Methods');
    await expect(page.getByTestId('manuscript-panel')).toBeVisible();

    await page.getByRole('button', { name: 'Move Methods up' }).click();
    await page.getByRole('checkbox', { name: 'Include Discussion' }).uncheck();
    await page.getByTestId('manuscript-number-headings').check();
    await page.getByTestId('manuscript-export-markdown').click();
    await expect(page.getByTestId('manuscript-export-result')).toContainText('.md');

    const sent = await lastRequest(page);
    expect(sent.numberHeadings).toBe(true);
    expect(sent.sections.map((s) => [s.heading, s.numbered])).toEqual([
      [null, false],
      ['Abstract', false],
      ['Methods', true],
      ['Introduction', true],
      ['Results', true],
      ['Conclusion', true],
    ]);

    // The choices are kept when the view is closed and opened again.
    await sections
      .first()
      .getByRole('button', { name: 'Welcome to Notebarn', exact: true })
      .click();
    await page.getByRole('button', { name: 'Close the manuscript view' }).click();
    await openManuscript(page);
    await expect(page.getByRole('checkbox', { name: 'Include Discussion' })).not.toBeChecked();
    await expect(sections.nth(2)).toContainText('Methods');
  });

  test('passes axe and works from the keyboard', async ({ page }) => {
    await openEditor(page);
    await openManuscript(page);
    await expect(page.getByRole('heading', { name: 'Manuscript' })).toBeFocused();

    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="manuscript-panel"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

    await page.getByTestId('manuscript-add-section').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('manuscript-section')).toHaveCount(2);
    await page.getByRole('button', { name: 'Move New section up' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('manuscript-section').first()).toContainText('New section');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('manuscript-panel')).toHaveCount(0);
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

async function createShannonReference(page: Page) {
  return page.evaluate(async () => {
    const { ipc } = await import('/src/lib/ipc.ts');
    const item = await ipc.createItem({
      workspaceId: 'default-ws',
      itemType: 'journalArticle',
      title: 'A mathematical theory of communication',
      abstractText: null,
      publicationTitle: 'Bell System Technical Journal',
      date: '1948',
      volume: '27',
      issue: '3',
      pages: '379-423',
      publisher: null,
      language: 'en',
      doi: '10.1002/j.1538-7305.1948.tb01338.x',
      isbn: null,
      arxivId: null,
      pmid: null,
      url: null,
      citationKey: 'shannon1948mathematical',
      extraFields: null,
      status: null,
      creators: [
        {
          creatorType: 'author',
          firstName: 'Claude E.',
          lastName: 'Shannon',
          literalName: null,
          orcid: null,
          position: 0,
        },
      ],
      collectionIds: null,
      tags: null,
    });
    return item.reference.id;
  });
}

async function cite(page: Page, query: string, expectedTitle: string) {
  await page.keyboard.type(query);
  const menu = page.locator('[data-testid="mention-menu"]');
  await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText(expectedTitle);
  await page.keyboard.press('Enter');
}

test.describe('Bibliography and citation styles', () => {
  test('changing the citation style updates chips and the bibliography immediately', async ({
    page,
  }) => {
    await openEditor(page);
    const shannonId = await createShannonReference(page);

    await page.keyboard.type('Classic result: ');
    await cite(page, '@shannon', 'A mathematical theory of communication');
    await page.keyboard.type(' and later ');
    await cite(page, '@fowler', 'Fault-Tolerant Quantum Computation');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/bibliography');
    await page.keyboard.press('Enter');

    const chips = page.locator('[data-testid="citation-text"]');
    const entries = page.locator('[data-testid="bibliography-entry"]');
    await expect(chips).toHaveText(['(Shannon, 1948)', '(Fowler, 2012)']);

    // APA: alphabetical by first author.
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText('Fowler, A. G. (2012).');
    await expect(entries.nth(1)).toContainText(
      'Shannon, C. E. (1948). A mathematical theory of communication.',
    );

    // IEEE: numbered in order of first citation.
    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('ieee');
    });
    await expect(chips).toHaveText(['[1]', '[2]']);
    await expect(entries.nth(0)).toContainText('[1] C. E. Shannon, “A mathematical theory');
    await expect(entries.nth(1)).toContainText('[2] A. G. Fowler');

    // Chicago and Nature.
    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('chicago-author-date');
    });
    await expect(chips).toHaveText(['(Shannon 1948)', '(Fowler 2012)']);
    await expect(entries.nth(1)).toContainText('Shannon, Claude E. 1948.');

    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('nature');
    });
    await expect(chips).toHaveText(['1', '2']);
    await expect(entries.nth(0)).toContainText('1. Shannon, C. E. A mathematical theory');

    // The same change is available from Settings.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: /Library/ }).click();
    await expect(page.getByTestId('citation-style-preview')).toContainText('Rivera');
    await page.getByRole('radio', { name: /APA Style/ }).check();
    await page.keyboard.press('Escape');
    await expect(chips).toHaveText(['(Shannon, 1948)', '(Fowler, 2012)']);

    expect(shannonId).toBeTruthy();
  });

  test('a deleted source is flagged in the bibliography without breaking the document', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    const shannonId = await createShannonReference(page);

    await page.keyboard.type('Intro ');
    await cite(page, '@shannon', 'A mathematical theory of communication');
    await page.keyboard.type(' outro');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/bibliography');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="bibliography-entry"]')).toHaveCount(1);

    await page.evaluate(async (id) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      await ipc.deleteItem(id);
    }, shannonId);

    await expect(page.locator('[data-testid="citation-chip"]')).toHaveAttribute(
      'data-missing',
      'true',
    );
    await expect(page.locator('[data-testid="bibliography-missing"]')).toContainText(
      'Missing reference: Shannon, 1948',
    );
    await expect(page.locator('[data-testid="bibliography-entry"]')).toHaveCount(0);
    await expect(editor).toContainText('Intro');
    await expect(editor).toContainText('outro');
  });

  test('citing, the bibliography and a change of style all work with the network off', async ({
    page,
    context,
  }) => {
    await openEditor(page);
    await createShannonReference(page);
    // Settings is opened once while online, as the development server loads it on first use.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: /Library/ }).click();
    await expect(page.getByTestId('citation-style-ieee')).toBeVisible();
    await page.keyboard.press('Escape');
    await context.setOffline(true);

    await page.locator('.ProseMirror').click();
    await page.keyboard.type('Offline: ');
    await cite(page, '@shannon', 'A mathematical theory of communication');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/bibliography');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('citation-text')).toHaveText('(Shannon, 1948)');

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: /Library/ }).click();
    await page.getByRole('searchbox', { name: 'Search citation styles' }).fill('ieee');
    await page.getByRole('radio', { name: /IEEE/ }).check();
    await page.keyboard.press('Escape');

    await expect(page.getByTestId('citation-text')).toHaveText('[1]');
    await expect(page.getByTestId('bibliography-entry')).toContainText('[1] C. E. Shannon');
  });

  test('a footnote style shows a note number, with the note itself on hover', async ({ page }) => {
    await openEditor(page);
    await createShannonReference(page);
    await page.keyboard.type('Claim ');
    await cite(page, '@shannon', 'A mathematical theory of communication');
    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('chicago-notes-bibliography');
    });
    const chip = page.getByTestId('citation-chip');
    await expect(chip.getByTestId('citation-text')).toHaveText('Note 1');
    await expect(chip).toHaveAttribute('title', /Shannon/);
  });

  test('a style file can be added, used and removed again', async ({ page }) => {
    await openEditor(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: /Library/ }).click();
    const picker = page.getByTestId('citation-style-picker');

    await picker.getByTestId('citation-style-file').setInputFiles({
      name: 'broken.csl',
      mimeType: 'application/xml',
      buffer: Buffer.from('this is not a style'),
    });
    await expect(picker.getByRole('alert')).toContainText('not a CSL citation style');

    await picker.getByTestId('citation-style-file').setInputFiles({
      name: 'journal.csl',
      mimeType: 'application/xml',
      buffer: Buffer.from('<style><info><title>Journal of Samples</title></info></style>'),
    });
    await expect(picker.getByRole('radio', { name: /Journal of Samples/ })).toBeChecked();
    await expect(picker.getByRole('alert')).toHaveCount(0);

    await picker.getByRole('button', { name: 'Remove this style' }).click();
    await picker.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(picker.getByRole('radio', { name: /Journal of Samples/ })).toHaveCount(0);
    await expect(picker.getByRole('radio', { name: /APA Style/ })).toBeChecked();
  });

  test('a reference can be cited by its citation key', async ({ page }) => {
    await openEditor(page);
    await createShannonReference(page);
    await page.keyboard.type('By key ');
    await cite(page, '@shannon1948m', 'A mathematical theory of communication');
    await expect(page.getByTestId('citation-text')).toHaveText('(Shannon, 1948)');
    await page.getByTestId('citation-chip').hover();
    await expect(page.getByTestId('citation-key')).toHaveText('@shannon1948mathematical');
  });

  test('a quoted source is listed in the bibliography', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const item = await ipc.getItem('item-1');
      const attachment = item.attachments.find((a) => a.mimeType === 'application/pdf');
      if (!attachment) throw new Error('seed item has no PDF');
      await ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: attachment.id,
        pageNumber: 7,
        annotationType: 'highlight',
        text: 'Surface code thresholds',
        comment: null,
        color: 'yellow',
        positionData: null,
      });
    });
    await page.keyboard.type('@thresholds');
    await page
      .getByTestId('mention-menu')
      .locator('[data-testid="mention-item"]', { hasText: 'Surface code thresholds' })
      .click();
    await page.locator('.notebarn-editor .ProseMirror > p').last().click();
    await page.keyboard.type('/bibliography');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('bibliography-entry')).toContainText('Fowler');
  });
});

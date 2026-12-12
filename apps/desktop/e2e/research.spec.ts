// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

async function insertCitation(page: Page, query = '@fowler') {
  await page.keyboard.type(query);
  const menu = page.locator('[data-testid="mention-menu"]');
  await expect(menu).toBeVisible();
  const item = menu.locator('[data-testid="mention-item"]').first();
  await expect(item).toContainText('Fault-Tolerant Quantum Computation');
  await page.keyboard.press('Enter');
}

test.describe('Citations', () => {
  test('@ inserts a citation chip that shows author-year and a hover card', async ({ page }) => {
    await openEditor(page);
    await insertCitation(page);

    const chip = page.locator('[data-testid="citation-chip"]');
    await expect(chip).toHaveCount(1);
    await expect(chip).toContainText('Fowler, 2012');
    await expect(chip).toHaveAttribute('data-missing', 'false');

    await chip.hover();
    const card = page.locator('[data-testid="citation-hover-card"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Fault-Tolerant Quantum Computation with Surface Codes');
    await expect(card).toContainText('Austin G. Fowler');
    await expect(card).toContainText('Physical Review A');
    await expect(card).toContainText('10.1103/PhysRevA.86.032324');
  });

  test('typing straight after choosing a citation keeps the chip and the text in order', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('See @fowler');
    await expect(page.locator('[data-testid="mention-item"]').first()).toContainText(
      'Fault-Tolerant',
    );
    await page.keyboard.press('Enter');
    // No pause: the reference lookup may still be running while these keys arrive.
    await page.keyboard.type('and more text');

    await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(1);
    await expect(editor).toContainText('and more text');
    const order = await editor.evaluate((el) => {
      const chip = el.querySelector('[data-testid="citation-chip"]');
      const text = el.textContent ?? '';
      const chipEnd = chip
        ? text.indexOf(chip.textContent ?? '') + (chip.textContent ?? '').length
        : -1;
      return { chipEnd, textStart: text.indexOf('and more text') };
    });
    expect(order.chipEnd).toBeGreaterThan(-1);
    expect(order.textStart).toBeGreaterThanOrEqual(order.chipEnd);
  });

  test('clicking a chip opens the reference in the peek panel', async ({ page }) => {
    await openEditor(page);
    await insertCitation(page);

    await page.locator('[data-testid="citation-chip"]').click();
    const peek = page.locator('[data-testid="reference-peek"]');
    await expect(peek).toBeVisible();
    await expect(peek).toContainText('Fault-Tolerant Quantum Computation with Surface Codes');
  });

  test('a trailing page locator pins the citation to a page', async ({ page }) => {
    await openEditor(page);
    await insertCitation(page, '@fowler, p. 14');

    const chip = page.locator('[data-testid="citation-chip"]');
    await expect(chip).toContainText('Fowler, 2012, p. 14');
  });

  test('pins a citation to a specific highlight annotation', async ({ page }) => {
    await openEditor(page);
    await insertCitation(page);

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

    const chip = page.locator('[data-testid="citation-chip"]');
    await chip.hover();
    await page.locator('[data-testid="citation-pin-toggle"]').click();
    await page.locator('[data-testid="citation-pin-highlight"]').first().click();

    await expect(chip).toContainText('Fowler, 2012, p. 7');
    await expect(chip).toHaveAttribute('data-pinned', 'true');

    await chip.hover();
    const card = page.locator('[data-testid="citation-hover-card"]');
    await expect(card).toContainText('Pinned to p. 7 (highlight)');
    await expect(card.locator('[data-testid="citation-open-pdf"]')).toContainText(
      'Open at highlight',
    );
  });

  test('changing the citation style updates chips immediately', async ({ page }) => {
    await openEditor(page);
    await insertCitation(page);
    const chip = page.locator('[data-testid="citation-chip"]');
    await expect(chip).toContainText('Fowler, 2012');

    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('ieee');
    });
    await expect(chip).toContainText('[1]');

    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('chicago-author-date');
    });
    await expect(chip).toContainText('Fowler 2012');

    await page.evaluate(async () => {
      const { setCitationStyle } = await import('/src/lib/citationStyle.ts');
      setCitationStyle('apa');
    });
  });

  test('deleting the source reference shows a missing state and keeps the document intact', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('Intro text ');
    await insertCitation(page);
    await page.keyboard.type('after the citation');

    await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      await ipc.deleteItem('item-1');
    });

    const chip = page.locator('[data-testid="citation-chip"]');
    await expect(chip).toHaveAttribute('data-missing', 'true');
    await expect(chip).toContainText('Fowler, 2012');
    await expect(chip).toContainText('Missing reference');
    await expect(editor).toContainText('Intro text');
    await expect(editor).toContainText('after the citation');

    await chip.hover();
    await expect(page.locator('[data-testid="citation-hover-card"]')).toContainText(
      'no longer in your library',
    );
  });
});

async function createHighlight(page: Page, text: string, pageNumber = 7) {
  return page.evaluate(
    async ({ text, pageNumber }) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const item = await ipc.getItem('item-1');
      const attachment = item.attachments.find((a) => a.mimeType === 'application/pdf');
      if (!attachment) throw new Error('seed item has no PDF');
      const ann = await ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: attachment.id,
        pageNumber,
        annotationType: 'highlight',
        text,
        comment: null,
        color: 'green',
        positionData: null,
      });
      return { annotationId: ann.id, attachmentId: attachment.id };
    },
    { text, pageNumber },
  );
}

async function dropHighlight(page: Page, payload: Record<string, unknown>) {
  const target = page.locator('.notebarn-editor .ProseMirror > p').first();
  await expect(target).toBeVisible();
  const dispatch = (type: 'dragover' | 'drop') =>
    target.evaluate(
      (el, { type, payload }) => {
        const dt = new DataTransfer();
        dt.setData('application/notebarn-highlight', JSON.stringify(payload));
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
            clientX: rect.left + 8,
            clientY: rect.bottom - 2,
          }),
        );
      },
      { type, payload },
    );
  await dispatch('dragover');
  await page.waitForTimeout(100);
  await dispatch('drop');
}

test.describe('Quote from highlight', () => {
  const quoteText = 'Surface code thresholds approach one percent';

  test('dropping a highlight inserts a quote block with source and page chips', async ({
    page,
  }) => {
    await openEditor(page);
    await page.keyboard.type('Notes on error correction');
    const { annotationId, attachmentId } = await createHighlight(page, quoteText);

    await dropHighlight(page, {
      annotationId,
      attachmentId,
      referenceId: 'item-1',
      pageNumber: 7,
      text: quoteText,
      comment: null,
      color: 'green',
      citationKey: 'fowler2012surface',
    });

    const quote = page.locator('[data-testid="quote-block"]');
    await expect(quote).toHaveCount(1);
    await expect(quote.locator('[data-testid="quote-text"]')).toHaveText(quoteText);
    await expect(quote.locator('[data-testid="quote-source-chip"]')).toContainText('Fowler, 2012');
    await expect(quote.locator('[data-testid="quote-page-chip"]')).toContainText('p. 7');
    await expect(quote).toHaveAttribute('data-source-missing', 'false');
    await expect(page.locator('[data-testid="quote-source-missing"]')).toHaveCount(0);
  });

  test('clicking the page chip opens the PDF reader at the highlight', async ({ page }) => {
    await openEditor(page);
    const { annotationId, attachmentId } = await createHighlight(page, quoteText);
    await dropHighlight(page, {
      annotationId,
      attachmentId,
      referenceId: 'item-1',
      pageNumber: 7,
      text: quoteText,
      color: 'green',
    });

    await page.locator('[data-testid="quote-page-chip"]').click();
    await expect(page.locator('[data-testid="quote-block"]')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Fault-Tolerant/ })).toBeVisible();
  });

  test('deleting the source highlight shows a Source missing badge and keeps the quote', async ({
    page,
  }) => {
    await openEditor(page);
    const { annotationId, attachmentId } = await createHighlight(page, quoteText);
    await dropHighlight(page, {
      annotationId,
      attachmentId,
      referenceId: 'item-1',
      pageNumber: 7,
      text: quoteText,
      color: 'green',
    });
    const quote = page.locator('[data-testid="quote-block"]');
    await expect(quote).toHaveAttribute('data-source-missing', 'false');

    await page.evaluate(async (id) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      await ipc.deleteAnnotation(id);
    }, annotationId);

    await expect(quote).toHaveAttribute('data-source-missing', 'true');
    await expect(page.locator('[data-testid="quote-source-missing"]')).toContainText(
      'Source missing',
    );
    await expect(quote.locator('[data-testid="quote-text"]')).toHaveText(quoteText);
  });

  test('@ menu offers matching highlights and inserts a quote block', async ({ page }) => {
    await openEditor(page);
    await createHighlight(page, quoteText);

    await page.keyboard.type('@thresholds');
    const menu = page.locator('[data-testid="mention-menu"]');
    await expect(menu).toContainText('Quote a highlight');
    await menu.locator('[data-testid="mention-item"]', { hasText: quoteText }).click();

    await expect(page.locator('[data-testid="quote-text"]')).toHaveText(quoteText);
  });
});

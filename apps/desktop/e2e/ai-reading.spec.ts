// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.5: reading help, explain and "what this paper cites that I don't have", against the
// browser mock. The mock follows the order of the real gateway (switches, key, No AI, preview,
// result); the Rust tests prove the real one. Here the screens are proved: chips and "No source
// found", the label, the parts and their previews, save as page, explain, the free OpenAlex
// lookup (which needs no AI), the No AI paper and accessibility.

interface AiMock {
  calls: string[];
  setInherited(
    kind: string,
    id: string,
    holder: { holderKind: string; holderId: string; holderName: string; inherited: boolean } | null,
  ): void;
}
interface ReadingMock {
  setParts(count: number): void;
  setCited(referenceId: string, lookup: unknown): void;
  addedTitles(): string[];
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;
const reading = <T>(page: Page, run: (controls: ReadingMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_reading_mock)`) as Promise<T>;

const KEY = 'sk-test-0123456789abcdefghijKLMNOP';

async function turnOnAi(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'AI', exact: true }).click();
  await dialog.getByLabel('Paste your OpenAI key').fill(KEY);
  await dialog.getByRole('button', { name: 'Save key' }).click();
  await dialog.getByRole('switch', { name: 'Use AI in this workspace' }).click();
  await expect(dialog.getByRole('switch', { name: 'Use AI in this workspace' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** Opens the first paper of the library in the reader. */
async function openReader(page: Page) {
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  const firstRow = page.locator('[role="row"]').nth(1);
  await firstRow.hover();
  await firstRow.getByRole('button', { name: /^Open / }).click();
  await page.getByRole('button', { name: 'Open PDF' }).click();
  await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible({ timeout: 30000 });
}

const panel = (page: Page) => page.getByTestId('reading-help-panel');

async function approve(page: Page) {
  const preview = page.getByTestId('ai-preview');
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
  await expect(preview).toBeHidden();
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('Reading help', () => {
  test('a summary shows items with page chips, the label, and nothing is sent before the preview', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await expect(panel(page)).toBeVisible();

    await panel(page).getByRole('button', { name: 'Summary', exact: true }).click();
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    expect(await ai(page, (m) => m.calls.includes('reading_request'))).toBe(false);
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();

    await expect(panel(page).getByTestId('reading-label')).toHaveText(
      'AI-generated. Check the cited pages.',
    );
    const items = panel(page).getByTestId('reading-item');
    await expect(items.first()).toBeVisible();
    for (const item of await items.all()) {
      const chips = await item.getByTestId('reading-chip').count();
      const none = await item.getByTestId('reading-no-source').count();
      expect(chips + none, 'every item cites a page or says it has no source').toBeGreaterThan(0);
    }
    await expect(panel(page).getByTestId('reading-chip').first()).toContainText('p. 1');
  });

  test('a chip opens the paper at its page', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await panel(page).getByRole('button', { name: 'Key claims', exact: true }).click();
    await approve(page);
    await panel(page).getByTestId('reading-chip').first().click();
    await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible();
    await expect(page.getByTestId('passage-mark')).toHaveCount(0);
  });

  test('a long paper is read in parts, each with its own preview that says which request it is', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await reading(page, (m) => m.setParts(2));
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await panel(page).getByRole('button', { name: 'Summary', exact: true }).click();
    await expect(page.getByTestId('ai-preview')).toContainText('request 1 of 2');
    await approve(page);

    await panel(page).getByTestId('reading-next-part').click();
    await expect(page.getByTestId('ai-preview')).toContainText('request 2 of 2');
    await approve(page);
    await expect(panel(page).getByTestId('reading-part')).toHaveCount(2);
  });

  test('save as page makes an ordinary page that starts with the AI note', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await panel(page).getByRole('button', { name: 'Summary', exact: true }).click();
    await approve(page);
    // Nothing is saved until the button is pressed.
    await expect(panel(page).getByTestId('reading-saved')).toHaveCount(0);

    await panel(page).getByTestId('reading-save-page').click();
    await expect(panel(page).getByTestId('reading-saved')).toContainText('Summary:');
    await panel(page).getByRole('button', { name: 'Open the page' }).click();
    const editor = page.getByLabel('Page content');
    await expect(editor).toContainText('AI-generated. Check the cited pages.');
    await expect(editor.getByTestId('wikilink').first()).toBeVisible();
    // It is an ordinary page: typing works.
    await editor.click();
    await page.keyboard.type(' My own words.');
    await expect(editor).toContainText('My own words.');
  });

  test('opens from the command palette and from the item panel', async ({ page }) => {
    await openApp(page);
    await openReader(page);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').first().fill('Reading help');
    await page.getByRole('option', { name: 'Reading help for this paper', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Summary', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');

    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
    const firstRow = page.locator('[role="row"]').nth(1);
    await firstRow.hover();
    await firstRow.getByRole('button', { name: /^Open / }).click();
    await page.getByTestId('item-reading-help').click();
    await expect(panel(page).getByRole('button', { name: 'Glossary', exact: true })).toBeVisible();
  });

  test('a paper marked No AI turns the actions off and says why, and sends nothing', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await ai(page, (m) =>
      m.setInherited('reference', 'item-1', {
        holderKind: 'reference',
        holderId: 'item-1',
        holderName: 'Local-first systems',
        inherited: false,
      }),
    );
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await expect(panel(page).getByTestId('reading-blocked')).toContainText('No AI');
    for (const name of ['Summary', 'Key claims', 'Methods and limitations', 'Glossary']) {
      await expect(panel(page).getByRole('button', { name, exact: true })).toBeDisabled();
    }
    expect(await ai(page, (m) => m.calls.some((c) => c === 'run_reading_help'))).toBe(false);
  });
});

test.describe('Explain', () => {
  test('a reader selection shows the exact text in the preview before anything is sent', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('notebarn-reading-help', {
          detail: {
            mode: 'explain',
            source: { kind: 'reader', attachmentId: 'att-1', pageNumber: 1 },
            selection: 'eventual consistency',
            referenceId: 'item-1',
            title: 'Local-first systems',
          },
        }),
      );
    });
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Show exact text' }).click();
    await expect(page.getByTestId('ai-preview-exact')).toContainText('eventual consistency');
    expect(await ai(page, (m) => m.calls.includes('reading_request'))).toBe(false);
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(panel(page).getByTestId('reading-label')).toBeVisible();
    await expect(panel(page).getByTestId('reading-chip').first()).toBeVisible();
  });

  test('selecting text in the reader shows Explain, and the E key explains it', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    const word = page.locator('.textLayer span').first();
    await expect(word).toBeVisible();
    await word.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await word.dispatchEvent('mouseup');
    await expect(page.getByTestId('reader-explain')).toBeVisible();
    await page.keyboard.press('e');
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    expect(await ai(page, (m) => m.calls.includes('reading_request'))).toBe(false);
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(panel(page).getByTestId('reading-label')).toBeVisible();
  });

  test('a selection in a page is explained from the editor toolbar', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    // The welcome page is open: add a line at its end and select it.
    const editor = page.getByLabel('Page content');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Entropy measures how many ways a system can be arranged');
    await page.keyboard.press('Shift+Home');
    await page.getByTestId('editor-explain').click();
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Show exact text' }).click();
    await expect(page.getByTestId('ai-preview-exact')).toContainText('Entropy measures');
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(panel(page).getByTestId('reading-label')).toBeVisible();
  });
});

test.describe("What this paper cites that I don't have", () => {
  test('works with AI off and no account, and adds a missing paper once', async ({ page }) => {
    await openApp(page);
    await openReader(page);
    await page.getByTestId('reader-cited-references').click();
    const result = panel(page).getByTestId('cites-result');
    await expect(result).toHaveAttribute('data-status', 'found');
    await expect(panel(page).getByTestId('cites-summary')).toContainText('2 missing');
    expect(await ai(page, (m) => m.calls.includes('reading_request'))).toBe(false);

    const missing = panel(page).getByTestId('cites-missing');
    await expect(missing).toHaveCount(2);
    await missing.first().getByTestId('cites-add').click();
    await expect(missing.first().getByTestId('cites-added')).toHaveText('Added to your library');
    expect(await reading(page, (m) => m.addedTitles())).toEqual([
      'Conflict-free replicated data types',
    ]);
  });

  test('a paper with no DOI says so and the AI route is off with the reason', async ({ page }) => {
    await openApp(page);
    await reading(page, (m) =>
      m.setCited('item-1', {
        status: 'no_doi',
        from: null,
        total: 0,
        inLibrary: 0,
        missing: [],
        leftOut: 0,
      }),
    );
    await openReader(page);
    await page.getByTestId('reader-cited-references').click();
    await expect(panel(page).getByTestId('cites-unavailable')).toContainText('no DOI');
    // With AI off the AI route is off, and says why. Nothing else is affected.
    await expect(panel(page).getByTestId('cites-ai')).toBeDisabled();
    await expect(panel(page).getByTestId('cites-ai-note')).toContainText('AI is off');
    expect(await ai(page, (m) => m.calls.includes('reading_request'))).toBe(false);
  });
});

test.describe('Accessibility', () => {
  test('the panel with a result has no violations', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openReader(page);
    await page.getByTestId('reader-reading-help').click();
    await panel(page).getByRole('button', { name: 'Glossary', exact: true }).click();
    await approve(page);
    await expect(panel(page).getByTestId('reading-item').first()).toBeVisible();
    await scan(page, '[data-testid="reading-help-panel"]');
  });

  test('the cited-references panel has no violations', async ({ page }) => {
    await openApp(page);
    await openReader(page);
    await page.getByTestId('reader-cited-references').click();
    await expect(panel(page).getByTestId('cites-missing').first()).toBeVisible();
    await scan(page, '[data-testid="reading-help-panel"]');
  });
});

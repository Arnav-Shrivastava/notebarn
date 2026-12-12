// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.7: making cards with AI, against the browser mock. The mock follows the order of the
// real gateway (switches, key, No AI, preview, result); the Rust tests prove the real checks.
// Here the screens are proved: generation needs AI turned on and says so, hand-made cards and studying
// do not, the preview comes before anything is sent, cards come back as drafts that cannot be
// studied until accepted, each names its page, a source marked No AI sends nothing, and a card the
// model wrote without a source is never added.

interface AiMock {
  calls: string[];
  sent: { text: string }[];
}
interface StudyAiMock {
  setNextAnswer(
    cards: { kind: string; question: string; answer: string; choices: string[]; cited: string[] }[],
  ): void;
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;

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

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

/** Two highlights on the sample paper and an empty deck; opens the deck in the Study tab. */
async function openDeckWithHighlights(page: Page) {
  await page.evaluate(async () => {
    const { ipc } = await import('/src/lib/ipc.ts');
    const rect = JSON.stringify({
      normalizedRects: [{ x: 0.1, y: 0.2, width: 0.8, height: 0.04 }],
    });
    const texts = [
      'Topological codes preserve logical qubits against local noise.',
      'Surface codes need many physical qubits for each logical qubit.',
    ];
    for (const [i, text] of texts.entries()) {
      await ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: 'att-1',
        pageNumber: i + 2,
        annotationType: 'highlight',
        text,
        comment: null,
        color: 'yellow',
        positionData: rect,
      });
    }
    await ipc.createStudyDeck('default-ws', 'Quantum');
  });
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Study' }).click();
  await page.getByTestId('study-deck').first().getByRole('button').first().click();
  await expect(page.getByTestId('study-deck-name')).toHaveText('Quantum');
}

async function pickBoth(page: Page) {
  const dialog = page.getByTestId('study-ai-dialog');
  await expect(dialog.getByTestId('study-ai-highlight')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Select all' }).click();
  await expect(dialog).toContainText('2 selected');
}

test.describe('Make cards with AI', () => {
  test('with AI off it says why and sends nothing, and hand-made cards still work', async ({
    page,
  }) => {
    await openApp(page);
    await openDeckWithHighlights(page);
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await expect(dialog.getByTestId('study-ai-off')).toContainText(
      'switched off for this workspace',
    );
    await expect(dialog.getByTestId('study-ai-off')).toContainText('work without AI');
    await expect(dialog.getByTestId('study-ai-go')).toBeDisabled();
    await scan(page, '[data-testid="study-ai-dialog"]');
    await page.keyboard.press('Escape');
    expect(await ai(page, (m) => m.calls.filter((c) => c.includes('study')))).toEqual([]);
    expect(await ai(page, (m) => m.sent)).toEqual([]);

    await page.getByTestId('study-add-front').fill('2 + 2?');
    await page.getByTestId('study-add-back').fill('4');
    await page.getByTestId('study-add-save').click();
    await expect(page.getByTestId('study-card')).toHaveCount(1);
    await page.getByTestId('study-deck-study').click();
    await expect(page.getByTestId('study-front')).toHaveText('2 + 2?');
  });

  test('the preview comes first, then drafts wait to be checked and cannot be studied', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await openDeckWithHighlights(page);
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await pickBoth(page);
    await scan(page, '[data-testid="study-ai-dialog"]');
    await dialog.getByTestId('study-ai-go').click();

    // The preview names what would be sent; nothing has been.
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Show exact text' }).click();
    await expect(preview).toContainText('Topological codes preserve');
    expect(await ai(page, (m) => m.sent)).toEqual([]);
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('study-ai-result')).toContainText(
      '2 cards are waiting under "Check before studying"',
    );
    expect(await ai(page, (m) => m.sent)).toHaveLength(1);
    await dialog.getByTestId('study-ai-close').click();

    // Drafts: shown for checking, each with its page, and none can be studied.
    const drafts = page.getByTestId('study-drafts');
    await expect(drafts).toContainText('Check before studying');
    await expect(page.getByTestId('study-draft')).toHaveCount(2);
    await expect(drafts).toContainText('p. 2');
    await expect(drafts).toContainText('p. 3');
    await expect(drafts).toContainText('Made by AI');
    await scan(page, '[data-testid="study-drafts"]');
    await expect(page.getByTestId('study-deck-study')).toBeDisabled();

    // Accept one, discard the other; only the accepted card is studied.
    await page.getByTestId('study-accept').first().click();
    await expect(page.getByTestId('study-draft')).toHaveCount(1);
    await page.getByTestId('study-discard').click();
    await expect(page.getByTestId('study-drafts')).toHaveCount(0);
    await expect(page.getByTestId('study-card')).toHaveCount(1);
    await page.getByTestId('study-deck-study').click();
    await expect(page.getByTestId('study-front')).toContainText('Topological codes');
  });

  test('a quiz has multiple-choice and short-answer questions that name their page', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await openDeckWithHighlights(page);
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await pickBoth(page);
    await dialog.getByTestId('study-ai-format').selectOption('quiz');
    await dialog.getByTestId('study-ai-go').click();
    await page.getByTestId('ai-preview').getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('study-ai-result')).toBeVisible();
    await dialog.getByTestId('study-ai-close').click();
    const drafts = page.getByTestId('study-draft');
    await expect(drafts).toHaveCount(2);
    await expect(drafts.first()).toContainText('The source does not say.');
    await page.getByTestId('study-accept-all').click();

    await page.getByTestId('study-deck-study').click();
    await expect(page.getByTestId('study-choice').first()).toBeVisible();
    await page.getByTestId('study-choice').nth(1).click();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('study-verdict')).toHaveText('Not quite');
    await page.keyboard.press('3');
    await expect(page.getByTestId('study-short-input')).toBeVisible();
  });

  test('a source marked No AI sends nothing', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openDeckWithHighlights(page);
    await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      await ipc.setAiExclusion('default-ws', 'attachment', 'att-1', true, 'Sample PDF');
    });
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await pickBoth(page);
    await dialog.getByTestId('study-ai-go').click();
    await expect(dialog.getByTestId('study-ai-error')).toContainText('marked No AI');
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('study-drafts')).toHaveCount(0);
  });

  test('cards the model wrote without a source are not added', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openDeckWithHighlights(page);
    await page.evaluate(() => {
      (
        window as unknown as { __notebarn_ai_study_mock: StudyAiMock }
      ).__notebarn_ai_study_mock.setNextAnswer([
        { kind: 'flashcard', question: 'Made up?', answer: 'Yes.', choices: [], cited: [] },
        { kind: 'flashcard', question: 'Invented?', answer: 'Yes.', choices: [], cited: ['p99'] },
      ]);
    });
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await pickBoth(page);
    await dialog.getByTestId('study-ai-go').click();
    await page.getByTestId('ai-preview').getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('study-ai-error')).toContainText('nothing was added');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('study-drafts')).toHaveCount(0);
    await expect(page.getByTestId('study-card')).toHaveCount(0);
  });

  test('"Don\'t ask again" starts the next request without a preview', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await openDeckWithHighlights(page);
    await page.getByTestId('study-ai-open').click();
    const dialog = page.getByTestId('study-ai-dialog');
    await pickBoth(page);
    await dialog.getByTestId('study-ai-go').click();
    const preview = page.getByTestId('ai-preview');
    await preview.getByRole('checkbox').check();
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('study-ai-result')).toBeVisible();
    await dialog.getByTestId('study-ai-close').click();

    await page.getByTestId('study-ai-open').click();
    await pickBoth(page);
    await dialog.getByTestId('study-ai-go').click();
    await expect(dialog.getByTestId('study-ai-result')).toBeVisible();
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
  });
});

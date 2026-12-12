// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.7: writing help on a selection, against the browser mock. The mock follows the order of
// the real gateway (switches, key, No AI, preview, result) and the Rust tests prove the real
// citation guard against adversarial answers. Here the screens are proved: a suggestion changes
// nothing until Accept, Accept is one undoable step, the citations of the person's text stay and
// no citation is ever made from the model's words, pages marked No AI and a switched-off workspace turn the
// actions off with the reason and send nothing, and the suggestion view is accessible.

interface AiMock {
  calls: string[];
  sent: { text: string }[];
}
interface WritingMock {
  setNextAnswer(answer: string | null): void;
  setGuardOff(off: boolean): void;
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;
const writing = <T>(page: Page, run: (controls: WritingMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_writing_mock)`) as Promise<T>;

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

const SENTENCE = 'Sleep helps memory';

/** A new last line with some words, a citation and more words, all selected. */
async function selectLineWithCitation(page: Page): Promise<Locator> {
  const editor = page.getByLabel('Page content');
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(`${SENTENCE} @fowler`);
  const menu = page.getByTestId('mention-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('mention-item').first()).toContainText('Fault-Tolerant');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' and it helps focus.');
  await page.keyboard.press('Shift+Home');
  return editor;
}

async function chooseAction(page: Page, testId: string) {
  await page.getByTestId('editor-writing').click();
  await page.getByTestId(testId).click();
}

async function approve(page: Page) {
  const preview = page.getByTestId('ai-preview');
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
  await expect(preview).toBeHidden();
}

const view = (page: Page) => page.getByTestId('writing-suggestion');

test.describe('Writing help', () => {
  test('a suggestion changes nothing until Accept, and Accept is one undoable step', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    const editor = await selectLineWithCitation(page);
    await writing(page, (m) => m.setNextAnswer('Sleep aids recall ⟦c1⟧ and sharpens focus.'));

    await chooseAction(page, 'writing-rewrite');
    // The preview comes first: nothing has been asked for yet.
    await expect(page.getByTestId('ai-preview')).toBeVisible();
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
    await approve(page);

    await expect(view(page)).toBeVisible();
    await expect(page.getByTestId('writing-suggestion-text')).toContainText(
      'Sleep aids recall [Citation 1] and sharpens focus.',
    );
    await expect(page.getByTestId('writing-original')).toContainText(`${SENTENCE} [Citation 1]`);
    // Still the person's words.
    await expect(editor).toContainText(`${SENTENCE}`);
    await expect(editor).not.toContainText('Sleep aids recall');

    await page.getByTestId('writing-accept').click();
    await expect(view(page)).toBeHidden();
    await expect(editor).toContainText('Sleep aids recall');
    await expect(editor).toContainText('and sharpens focus.');
    await expect(editor).not.toContainText('and it helps focus.');
    const chips = page.locator('[data-testid="citation-chip"]');
    await expect(chips).toHaveCount(1);

    await page.keyboard.press('Control+z');
    await expect(editor).toContainText(`${SENTENCE}`);
    await expect(editor).toContainText('and it helps focus.');
    await expect(editor).not.toContainText('Sleep aids recall');
    await expect(chips).toHaveCount(1);
  });

  test('Discard and Escape leave the page as it was', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const editor = await selectLineWithCitation(page);
    await chooseAction(page, 'writing-shorten');
    await approve(page);
    await expect(view(page)).toBeVisible();
    await page.getByTestId('writing-discard').click();
    await expect(view(page)).toBeHidden();
    await expect(page.getByTestId('writing-live')).toContainText('discarded');
    await expect(editor).toContainText('and it helps focus.');

    // The focus is back in the editor; select the line again.
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Shift+Home');
    await chooseAction(page, 'writing-shorten');
    // "Don't ask again" was not chosen, so the preview is shown again.
    await approve(page);
    await expect(view(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(view(page)).toBeHidden();
    await expect(editor).toContainText('and it helps focus.');
    await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(1);
  });

  test('cancelling the preview sends nothing', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await selectLineWithCitation(page);
    await chooseAction(page, 'writing-rewrite');
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(SENTENCE);
    await preview.getByRole('button', { name: 'Cancel' }).click();
    await expect(preview).toBeHidden();
    await expect(view(page)).toBeHidden();
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('a citation the model invents is removed and the person is told', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const editor = await selectLineWithCitation(page);
    await writing(page, (m) =>
      m.setNextAnswer('Sleep aids recall ⟦c1⟧ (Smith, 2020) and ⟦c9⟧ sharpens focus [3].'),
    );
    await chooseAction(page, 'writing-rewrite');
    await approve(page);
    await expect(page.getByTestId('writing-citation-removed')).toHaveText(
      'A citation that is not in your library was removed.',
    );
    const text = page.getByTestId('writing-suggestion-text');
    await expect(text).not.toContainText('Smith');
    await expect(text).not.toContainText('[3]');
    await page.getByTestId('writing-accept').click();
    await expect(editor).not.toContainText('Smith');
    await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(1);
  });

  test('the page never gets a citation that was not in the selection, even if one got through', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    const editor = await selectLineWithCitation(page);
    // The guard is switched off in the mock, so the screen is the only thing between the model's
    // words and the page: it may put back only the objects it took out of the selection.
    await writing(page, (m) => {
      m.setGuardOff(true);
      m.setNextAnswer('Hello ⟦c9⟧ there ⟦n4⟧ and ⟦c1⟧ and ⟦c1⟧ (Smith, 2020).');
    });
    await chooseAction(page, 'writing-rewrite');
    await approve(page);
    await page.getByTestId('writing-accept').click();
    await expect(view(page)).toBeHidden();
    // Only the original citation came back, once; ⟦c9⟧ and ⟦n4⟧ became nothing.
    await expect(page.locator('[data-testid="citation-chip"]')).toHaveCount(1);
    await expect(editor).toContainText('Hello');
    await expect(editor).not.toContainText('⟦');
  });

  test('a suggestion that drops a citation is not offered', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await selectLineWithCitation(page);
    await writing(page, (m) => m.setNextAnswer('Sleep aids recall and sharpens focus.'));
    await chooseAction(page, 'writing-rewrite');
    await approve(page);
    await expect(page.getByTestId('writing-message')).toContainText('left out a citation');
    await expect(page.getByTestId('writing-accept')).toHaveCount(0);
  });

  test('change tone and translate ask for the choice, and the tone goes in the request', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await selectLineWithCitation(page);
    await page.getByTestId('editor-writing').click();
    await page.getByTestId('writing-tone-formal').click();
    await approve(page);
    await expect(page.getByTestId('writing-suggestion-text')).toContainText('(formal)');
    await page.getByTestId('writing-discard').click();

    // From the slash menu there is no selection: it works on the paragraph and asks for the tone.
    const editor = page.getByLabel('Page content');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('We met in the library. /tone');
    await expect(page.getByTestId('slash-menu')).toContainText('Change tone of paragraph');
    await page.keyboard.press('Enter');
    await expect(view(page)).toBeVisible();
    await expect(page.getByTestId('writing-go')).toBeDisabled();
    await page.getByTestId('writing-option').selectOption('friendly');
    await page.getByTestId('writing-go').click();
    await approve(page);
    await expect(page.getByTestId('writing-suggestion-text')).toContainText(
      '(friendly) We met in the library.',
    );
    await page.getByTestId('writing-accept').click();
    await expect(editor).toContainText('(friendly) We met in the library.');
    await page.keyboard.press('Control+z');
    await expect(editor).not.toContainText('(friendly)');
    await expect(editor).toContainText('We met in the library.');
  });

  test('an outline from the slash menu is a bulleted list added after accepting', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    const editor = page.getByLabel('Page content');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Sleep helps memory. Exercise helps focus. Reading helps both.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/outline');
    // "outline" also finds the table of contents, so choose the item by name.
    await page.getByTestId('slash-menu').getByText('Outline this page').click();
    await approve(page);
    await expect(view(page)).toBeVisible();
    await expect(page.getByTestId('writing-suggestion-text')).toContainText('- ');
    const before = await editor.locator('ul li').count();
    await page.getByTestId('writing-accept').click();
    await expect(view(page)).toBeHidden();
    expect(await editor.locator('ul li').count()).toBeGreaterThan(before);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => editor.locator('ul li').count()).toBe(before);
  });

  test('"Don\'t ask again" skips the preview but not the suggestion view', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    await selectLineWithCitation(page);
    await chooseAction(page, 'writing-rewrite');
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await preview.getByRole('checkbox').check();
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(view(page)).toBeVisible();
    await page.getByTestId('writing-discard').click();

    await chooseAction(page, 'writing-rewrite');
    await expect(view(page)).toBeVisible();
    await expect(page.getByTestId('ai-preview')).toBeHidden();
    await expect(page.getByTestId('writing-accept')).toBeVisible();
  });
});

test.describe('Writing help when AI is off', () => {
  test('a page marked No AI turns the actions off, says why and sends nothing', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await page.getByRole('button', { name: 'Page settings' }).click();
    const flag = page.getByTestId('no-ai-toggle').getByRole('switch', { name: 'No AI' });
    await flag.focus();
    await page.keyboard.press('Space');
    await expect(flag).toBeChecked();
    await page.keyboard.press('Escape');

    await selectLineWithCitation(page);
    await page.getByTestId('editor-writing').click();
    await expect(page.getByTestId('writing-off-reason')).toContainText('marked No AI');
    for (const id of [
      'writing-rewrite',
      'writing-shorten',
      'writing-outline',
      'writing-tone-formal',
      'writing-lang-es',
    ]) {
      await expect(page.getByTestId(id)).toBeDisabled();
    }
    await page.keyboard.press('Escape');

    // The slash menu is no way round it: the suggestion view says the same and asks for nothing.
    await page.getByLabel('Page content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('A new line. /rewrite');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('writing-message')).toContainText('No AI');
    await expect(page.getByTestId('ai-preview')).toBeHidden();
    expect(await ai(page, (m) => m.calls.includes('run_writing_action'))).toBe(false);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('with AI off in the workspace the actions are off and the rest of the editor works', async ({
    page,
  }) => {
    await openApp(page);
    const editor = page.getByLabel('Page content');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Some plain words');
    await page.keyboard.press('Shift+Home');
    await page.getByTestId('editor-writing').click();
    await expect(page.getByTestId('writing-off-reason')).toContainText(
      'switched off for this workspace',
    );
    await expect(page.getByTestId('writing-rewrite')).toBeDisabled();
    await page.keyboard.press('Escape');
    // Ordinary formatting still works.
    await page.keyboard.press('Control+b');
    await expect(editor.locator('strong').last()).toContainText('Some plain words');
    expect(await ai(page, (m) => m.calls.includes('run_writing_action'))).toBe(false);
  });
});

test.describe('Writing help accessibility', () => {
  test('the menu and the suggestion view have no violations and work by keyboard', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await selectLineWithCitation(page);
    await page.getByTestId('editor-writing').click();
    await expect(page.getByTestId('writing-menu')).toBeVisible();
    await scan(page, '[data-testid="writing-menu"]');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('writing-menu')).toBeHidden();

    await chooseAction(page, 'writing-rewrite');
    await approve(page);
    await expect(view(page)).toBeVisible();
    await scan(page, '[data-testid="writing-suggestion"]');
    // Accept is where the focus starts, so Enter takes the suggestion.
    await expect(page.getByTestId('writing-accept')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(view(page)).toBeHidden();
    await expect(page.getByTestId('writing-live')).toContainText('Ctrl+Z');
  });
});

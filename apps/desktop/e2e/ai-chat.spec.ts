// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.4: "Ask your sources", against the browser mock. The mock follows the same order as the
// real gateway (switches, key, No AI, search, the "Not supported" rule, the preview, the answer);
// the Rust tests prove the real one. Here the screens are proved: chips, passages, history, the
// "Not supported by your sources" notice, the No AI flag and accessibility.

interface AiMock {
  sent: { model: string; text: string }[];
  calls: string[];
  setInherited(
    kind: string,
    id: string,
    holder: { holderKind: string; holderId: string; holderName: string; inherited: boolean } | null,
  ): void;
}
interface ChatMock {
  setModelDeclines(value: boolean): void;
  threadCount(): number;
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;
const chat = <T>(page: Page, run: (controls: ChatMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_chat_mock)`) as Promise<T>;

const KEY = 'sk-test-0123456789abcdefghijKLMNOP';
const ANSWERABLE = 'Do CRDT specifications guarantee eventual consistency?';
const UNANSWERABLE = 'What is the capital of France?';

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

async function openPanel(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').first().fill('Ask your sources');
  await page.getByRole('option', { name: 'Ask your sources', exact: true }).click();
  const panel = page.getByTestId('ask-sources-panel');
  await expect(panel).toBeVisible();
  return panel;
}

/** The panel opens on the place it was asked from; these questions are about the library. */
async function wholeLibrary(page: Page) {
  await page.getByTestId('chat-scope').selectOption({ label: 'My whole library' });
}

async function ask(page: Page, question: string, consent = true) {
  const panel = page.getByTestId('ask-sources-panel');
  await panel.getByLabel('Your question').fill(question);
  await panel.getByRole('button', { name: 'Ask', exact: true }).click();
  if (consent) {
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
  }
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('Ask your sources', () => {
  test('opens on the place it was asked from and can look wider', async ({ page }) => {
    await openApp(page);
    const panel = await openPanel(page);
    await expect(page.getByTestId('chat-scope').locator('option:checked')).toContainText(
      'This page',
    );
    await wholeLibrary(page);
    await expect(page.getByTestId('chat-scope').locator('option:checked')).toHaveText(
      'My whole library',
    );
    await expect(panel).toBeVisible();
  });

  test('every statement has a source chip, and a chip opens the reader at the passage', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);

    const claims = panel.getByTestId('chat-claim');
    await expect(claims.first()).toBeVisible();
    const count = await claims.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect(claims.nth(i).getByTestId('chat-chip').first()).toBeVisible();
    }
    // The chip's name says where it goes, for a screen reader too.
    await expect(
      panel.getByRole('button', { name: 'Local-first systems, p. 1' }).first(),
    ).toBeVisible();
    await expect(panel.getByTestId('chat-live')).toContainText('Answer ready');

    await panel.getByRole('button', { name: 'Local-first systems, p. 1' }).first().click();
    await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByTestId('passage-mark').first()).toHaveAttribute('data-found', 'true', {
      timeout: 15000,
    });
  });

  test('"Show passages" lists what was found, with the score and what was sent', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);
    await expect(panel.getByTestId('chat-answer')).toBeVisible();
    await expect(panel.getByTestId('chat-passages')).toHaveCount(0);
    await panel.getByRole('button', { name: /Show passages/ }).click();
    const passages = panel.getByTestId('chat-passage');
    expect(await passages.count()).toBeGreaterThan(0);
    await expect(passages.first()).toContainText('Sent');
    await expect(passages.first()).toContainText('Closeness');
    await panel.getByRole('button', { name: 'Hide passages' }).click();
    await expect(panel.getByTestId('chat-passages')).toHaveCount(0);
  });

  test('a question nothing answers says so, and nothing is sent', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, UNANSWERABLE, false);
    await expect(panel.getByTestId('chat-declined')).toContainText('Not supported by your sources');
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('when the model finds the passages do not answer it, the same notice shows', async ({
    page,
  }) => {
    await openApp(page);
    await turnOnAi(page);
    await chat(page, (m) => m.setModelDeclines(true));
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);
    await expect(panel.getByTestId('chat-declined')).toContainText('Not supported by your sources');
    await expect(panel.getByTestId('chat-chip')).toHaveCount(0);
  });

  test('a flagged item is never sent, and the answer does not use it', async ({ page }) => {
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
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE, false);
    await expect(panel.getByTestId('chat-declined')).toBeVisible();
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('with no key saved nothing is asked and the reason is shown', async ({ page }) => {
    await openApp(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await panel.getByLabel('Your question').fill(ANSWERABLE);
    await panel.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(panel.getByTestId('chat-error')).toContainText('Add your OpenAI key');
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
    expect(await chat(page, (m) => m.threadCount())).toBe(0);
  });

  test('history: create, list, rename and delete make no request', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);
    await expect(panel.getByTestId('chat-answer')).toBeVisible();
    const sentAfterAnswer = await ai(page, (m) => m.sent.length);
    expect(sentAfterAnswer).toBe(1);

    await panel.getByTestId('chat-history-toggle').click();
    const threads = panel.getByTestId('chat-thread');
    await expect(threads).toHaveCount(1);

    await threads.first().getByRole('button', { name: 'Rename' }).click();
    await panel.getByLabel('New name for the conversation').fill('CRDT consistency');
    await panel.getByRole('button', { name: 'Save name' }).click();
    await expect(threads.first()).toContainText('CRDT consistency');

    await threads
      .first()
      .getByRole('button', { name: /^Open conversation/ })
      .click();
    await expect(panel.getByTestId('chat-answer')).toBeVisible();

    await panel.getByTestId('chat-history-toggle').click();
    await threads.first().getByRole('button', { name: 'Delete' }).click();
    await threads.first().getByRole('button', { name: 'Yes, delete' }).click();
    await expect(panel.getByText('No conversations yet')).toBeVisible();

    // Reading, renaming and deleting never reached a provider.
    expect(await ai(page, (m) => m.sent.length)).toBe(sentAfterAnswer);
  });

  test('a follow-up stays in the conversation and the history is kept', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);
    await expect(panel.getByTestId('chat-answer')).toHaveCount(1);
    await ask(page, 'Does the layout thrashing get prevented by decoupling rasterization?');
    await expect(panel.getByTestId('chat-answer')).toHaveCount(2);
    expect(await chat(page, (m) => m.threadCount())).toBe(1);
  });

  test('is usable by keyboard and has no accessibility violations', async ({ page }) => {
    await openApp(page);
    await turnOnAi(page);
    const panel = await openPanel(page);
    await wholeLibrary(page);
    await ask(page, ANSWERABLE);
    await expect(panel.getByTestId('chat-answer')).toBeVisible();
    await panel.getByRole('button', { name: /Show passages/ }).focus();
    await page.keyboard.press('Enter');
    await expect(panel.getByTestId('chat-passages')).toBeVisible();
    await scan(page, '[data-testid="ask-sources-panel"]');
    await panel.getByTestId('chat-history-toggle').click();
    await scan(page, '[data-testid="ask-sources-panel"]');
  });

  test.describe('opens from where you are working', () => {
    const selected = (page: Page) => page.getByTestId('chat-scope').locator('option:checked');

    test('from a page', async ({ page }) => {
      await openApp(page);
      await page.getByRole('button', { name: 'Page settings' }).click();
      await page.getByTestId('page-ask-sources').click();
      await expect(page.getByTestId('ask-sources-panel')).toBeVisible();
      await expect(selected(page)).toContainText('This page');
    });

    test('from a canvas', async ({ page }) => {
      await openApp(page);
      await page.getByRole('button', { name: 'New canvas' }).click();
      await page.getByTestId('canvas-ask-sources').click();
      await expect(page.getByTestId('ask-sources-panel')).toBeVisible();
      await expect(selected(page)).toContainText('This canvas');
    });

    test('from a collection', async ({ page }) => {
      await openApp(page);
      await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
      await page
        .locator('aside[aria-label="Library collections and tags navigation"]')
        .getByText('Computer Science')
        .click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Ask about this collection' }).click();
      await expect(page.getByTestId('ask-sources-panel')).toBeVisible();
      await expect(selected(page)).toContainText('Computer Science');
    });

    test('from the reader', async ({ page }) => {
      await openApp(page);
      await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
      const firstRow = page.locator('[role="row"]').nth(1);
      await firstRow.hover();
      await firstRow.getByRole('button', { name: /^Open / }).click();
      await page.getByRole('button', { name: 'Open PDF' }).click();
      await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible({
        timeout: 30000,
      });
      await page.getByTestId('reader-ask-sources').click();
      await expect(page.getByTestId('ask-sources-panel')).toBeVisible();
      await expect(selected(page)).toContainText('This paper');
    });
  });
});

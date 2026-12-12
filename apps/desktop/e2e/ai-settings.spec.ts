// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';
import { openEditor } from './helpers/editor';

// Prompt 6.1: AI settings (your own OpenAI key), the "what will be sent" preview and the "No AI" flag,
// against the browser mock (which follows the same order as the real gateway; the Rust tests
// prove the real one).

interface AiMock {
  sent: { model: string; text: string }[];
  calls: string[];
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;

const KEY = 'sk-test-0123456789abcdefghijKLMNOP';

async function openAiTab(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'AI', exact: true }).click();
  await expect(dialog.getByTestId('ai-settings')).toBeVisible();
  return dialog;
}

async function scan(page: Page, selector = '[role="dialog"]') {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('Settings, AI', () => {
  test('is one page about your own OpenAI key, with no plan, price or sign-in', async ({
    page,
  }) => {
    await openApp(page);
    const dialog = await openAiTab(page);
    await expect(dialog.getByRole('heading', { name: 'Use my own OpenAI key' })).toBeVisible();
    await expect(dialog.getByTestId('ai-key-state')).toHaveText('No key is saved.');
    const words = (await dialog.getByTestId('ai-settings').innerText()).toLowerCase();
    for (const forbidden of ['upgrade', 'subscribe', 'premium', 'sign in', 'sign-in', 'plan']) {
      expect(words).not.toContain(forbidden);
    }
    await expect(dialog.getByRole('tab', { name: 'Account' })).toHaveCount(0);
    await scan(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  });

  test('the key is saved, tested and deleted, and never shown again', async ({ page }) => {
    await openApp(page);
    const dialog = await openAiTab(page);
    await expect(dialog.getByTestId('ai-key-state')).toHaveText('No key is saved.');

    await dialog.getByLabel('Paste your OpenAI key').fill(KEY);
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await expect(dialog.getByTestId('ai-key-state')).toHaveText('A key is saved on this computer.');
    // The key is never shown again: not in the field, not anywhere on the page.
    await expect(dialog.getByLabel('Paste your OpenAI key')).toHaveValue('');
    expect(await page.content()).not.toContain(KEY);

    await dialog.getByRole('button', { name: 'Test key' }).click();
    await expect(dialog.getByTestId('ai-note')).toContainText('Nothing from your library was sent');
    const sent = await ai(page, (m) => m.sent);
    expect(sent).toEqual([{ model: '-', text: '' }]);

    await dialog.getByRole('button', { name: 'Delete key' }).click();
    await expect(dialog.getByTestId('ai-key-state')).toHaveText('No key is saved.');
    await scan(page);
  });

  test('with no key, asking says to add one and sends nothing', async ({ page }) => {
    await openApp(page);
    const dialog = await openAiTab(page);
    await dialog.getByRole('switch', { name: 'Use AI in this workspace' }).click();
    await dialog.getByLabel('Your question').fill('Anything');
    await dialog.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(dialog.getByTestId('ai-problem')).toContainText('Add your OpenAI key');
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('"Use AI in Notebarn" switches AI off completely', async ({ page }) => {
    await openApp(page);
    const dialog = await openAiTab(page);
    await expect(dialog.getByTestId('ai-key')).toBeVisible();
    await dialog.getByRole('switch', { name: 'Use AI in Notebarn' }).click();
    await expect(dialog.getByTestId('ai-app-off')).toContainText('AI is switched off in Notebarn');
    await expect(dialog.getByTestId('ai-key')).toHaveCount(0);
    await dialog.getByRole('switch', { name: 'Use AI in Notebarn' }).click();
    await expect(dialog.getByTestId('ai-key')).toBeVisible();
  });
});

test.describe('The "what will be sent" preview', () => {
  async function ready(page: Page) {
    await openApp(page);
    const dialog = await openAiTab(page);
    await dialog.getByLabel('Paste your OpenAI key').fill(KEY);
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await dialog.getByRole('switch', { name: 'Use AI in this workspace' }).click();
    await expect(dialog.getByRole('switch', { name: 'Use AI in this workspace' })).toBeChecked();
    return dialog;
  }

  async function ask(page: Page, words: string) {
    const dialog = page.getByRole('dialog').first();
    await dialog.getByLabel('Your question').fill(words);
    await dialog.getByRole('button', { name: 'Ask', exact: true }).click();
  }

  test('shows where it goes, asks first, and sends exactly the exact text', async ({ page }) => {
    const dialog = await ready(page);
    await ask(page, 'What is the main claim?');
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await expect(preview.getByTestId('ai-preview-where')).toHaveText(
      'From this computer to OpenAI, using your key',
    );
    expect(await ai(page, (m) => m.sent.length)).toBe(0);

    await preview.getByRole('button', { name: 'Show exact text' }).click();
    const exact = (await preview.getByTestId('ai-preview-exact').textContent()) ?? '';
    expect(exact).toContain('Request: What is the main claim?');

    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('ai-try-answer')).toContainText('AI-generated');
    const sent = await ai(page, (m) => m.sent);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(exact);
  });

  test('works by keyboard and Cancel sends nothing', async ({ page }) => {
    await ready(page);
    await ask(page, 'A question');
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await scan(page, '[data-testid="ai-preview"]');
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('"Don\'t ask again" skips the preview until "Ask before sending" is turned back on', async ({
    page,
  }) => {
    const dialog = await ready(page);
    await ask(page, 'First');
    await page.getByTestId('ai-preview-dont-ask').click();
    await page.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(dialog.getByTestId('ai-try-answer')).toBeVisible();
    expect(await ai(page, (m) => m.sent.length)).toBe(1);

    // The next request is sent at once, with no preview.
    await ask(page, 'Second');
    await expect(dialog.getByTestId('ai-try-answer')).toContainText('Second');
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(2);

    // "Ask before sending" turns the preview back on.
    await expect(dialog.getByText('You chose “Don’t ask again” in this workspace')).toBeVisible();
    await dialog.getByRole('switch', { name: 'Ask before sending' }).click();
    await ask(page, 'Third');
    await expect(page.getByTestId('ai-preview')).toBeVisible();
    expect(await ai(page, (m) => m.sent.length)).toBe(2);
  });

  test('with the workspace switch off nothing is sent, and the preview never opens', async ({
    page,
  }) => {
    const dialog = await ready(page);
    await dialog.getByRole('switch', { name: 'Use AI in this workspace' }).click();
    await expect(dialog.getByTestId('ai-try')).toBeVisible();
    await ask(page, 'Anything');
    await expect(dialog.getByTestId('ai-problem')).toContainText('AI is off in this workspace');
    // The message is at the top of the tab and Ask is at the bottom: it must be scrolled into view.
    await expect(dialog.getByTestId('ai-problem')).toBeInViewport();
    await expect(page.getByTestId('ai-preview')).toHaveCount(0);
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });
});

test.describe('The "No AI" flag', () => {
  test('is set from a page, shows its badge, is listed in Settings and can be removed', async ({
    page,
  }) => {
    await openEditor(page);
    await page.getByRole('button', { name: 'Page settings' }).click();
    const toggle = page.getByTestId('no-ai-toggle');
    await expect(toggle).toBeVisible();
    await scan(page, '[data-testid="no-ai-toggle"]');
    const flag = toggle.getByRole('switch', { name: 'No AI' });
    await flag.focus();
    await page.keyboard.press('Space');
    await expect(flag).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('no-ai-badge')).toBeVisible();
    await expect(page.getByTestId('no-ai-badge')).toContainText('No AI');

    const dialog = await openAiTab(page);
    await expect(dialog.getByTestId('ai-no-ai-list')).toContainText('(page)');
    await dialog.getByRole('button', { name: 'Allow AI' }).click();
    await expect(dialog.getByTestId('ai-no-ai-list')).toContainText('Nothing is marked No AI');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('no-ai-badge')).toHaveCount(0);
  });
});

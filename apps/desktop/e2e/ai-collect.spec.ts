// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Prompt 6.8: find and collect, against the browser mock. The mock follows the order of the real
// gateway (switches and key, one preview for the whole run, then a background run that can be
// cancelled); the Rust tests prove the agent, its limits and its defences. Here the screens are
// proved: the one preview, progress and stop, the proposed papers marked as AI's words, adding
// to the library only on request, a paper already there, and accessibility.

interface AiMock {
  calls: string[];
  setAppEnabled(enabled: boolean): void;
}
interface CollectMock {
  setStepMs(ms: number): void;
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;
const collectMock = <T>(page: Page, run: (controls: CollectMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_collect_mock)`) as Promise<T>;

const KEY = 'sk-test-0123456789abcdefghijKLMNOP';
const PROMPT = 'recent randomised trials on school start times and sleep';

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

async function openLibrary(page: Page) {
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  const libraryNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' });
  await libraryNav.click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
}

async function openDialog(page: Page) {
  await page.getByTestId('library-find-papers').click();
  await expect(page.getByTestId('collect-dialog')).toBeVisible();
}

async function startAndApprove(page: Page) {
  await page.getByTestId('collect-prompt').fill(PROMPT);
  await page.getByTestId('collect-start').click();
  await expect(page.getByTestId('ai-preview')).toBeVisible();
  await page.getByRole('button', { name: 'Send' }).click();
}

test.describe('Find and collect', () => {
  test('shows one preview, then proposes papers and adds nothing by itself', async ({ page }) => {
    await openLibrary(page);
    await turnOnAi(page);
    await openDialog(page);

    await page.getByTestId('collect-prompt').fill(PROMPT);
    await page.getByTestId('collect-start').click();

    // Nothing runs before the person approves the preview, which names the limits.
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('at most 4 AI requests');
    await expect(preview).toContainText(PROMPT);
    expect(await ai(page, (m) => m.calls.filter((c) => c === 'confirm_collect_run').length)).toBe(
      0,
    );

    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('collect-usage')).toContainText('AI requests used');

    const candidates = page.getByTestId('collect-candidate');
    await expect(candidates).toHaveCount(3);
    await expect(candidates.first()).toContainText('AI says:');
    await expect(page.getByTestId('collect-candidates')).toContainText(
      'The reasons are written by AI and can be wrong',
    );
    await expect(page.getByTestId('collect-step')).toHaveText('The run has finished.');
    // Nothing was added to the library by the run.
    await expect(page.getByTestId('collect-candidates')).not.toContainText('Added to your library');
  });

  test('adds only the papers chosen, and a second add makes no copy', async ({ page }) => {
    await openLibrary(page);
    await turnOnAi(page);
    await openDialog(page);
    await startAndApprove(page);

    const candidates = page.getByTestId('collect-candidate');
    await expect(candidates).toHaveCount(3);
    await candidates.first().getByRole('checkbox').click();
    await page.getByTestId('collect-add').click();
    await expect(page.getByTestId('collect-message')).toContainText('1 added to your library');
    await expect(candidates.first()).toContainText('Added to your library');
    await expect(candidates.nth(1)).toContainText('Not in your library');

    // Dismissing keeps the row, marked, and deletes nothing.
    await candidates.nth(1).getByRole('checkbox').click();
    await page.getByTestId('collect-dismiss').click();
    await expect(candidates).toHaveCount(3);
    await expect(candidates.nth(1)).toContainText('Dismissed');
  });

  test('stopping a run keeps it stopped and says so', async ({ page }) => {
    await openLibrary(page);
    await turnOnAi(page);
    await collectMock(page, (m) => m.setStepMs(5000));
    await openDialog(page);
    await startAndApprove(page);

    await expect(page.getByTestId('collect-stop')).toBeVisible();
    await page.getByTestId('collect-stop').click();
    await expect(page.getByTestId('collect-note')).toContainText('You stopped this run');
    await expect(page.getByTestId('collect-stop')).toBeHidden();
    await expect(page.getByTestId('collect-candidate')).toHaveCount(0);
  });

  test('Settings lists the host and exactly what is sent to it', async ({ page }) => {
    await openLibrary(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'AI', exact: true }).click();
    const hosts = dialog.getByTestId('ai-hosts');
    await expect(hosts).toContainText('api.openalex.org');
    // OpenAlex gets the key if one was saved and never an email (the 7.1 privacy decision).
    await expect(hosts).toContainText('your OpenAlex key if you saved one');
    await expect(hosts).not.toContainText('email');
    await expect(hosts).toContainText('Your library and notes are never sent to OpenAlex');
  });

  test('with AI off, starting says why and sends nothing', async ({ page }) => {
    await openLibrary(page);
    await ai(page, (m) => m.setAppEnabled(false));
    await openDialog(page);
    await page.getByTestId('collect-prompt').fill(PROMPT);
    await page.getByTestId('collect-start').click();
    await expect(page.getByTestId('collect-error')).toContainText('switched off in Notebarn');
    await expect(page.getByTestId('ai-preview')).toBeHidden();
    expect(await ai(page, (m) => m.calls.filter((c) => c === 'confirm_collect_run').length)).toBe(
      0,
    );
  });

  test('has no accessibility violations and is reachable by keyboard', async ({ page }) => {
    await openLibrary(page);
    await turnOnAi(page);
    await openDialog(page);
    await page.getByTestId('collect-prompt').fill(PROMPT);
    await startAndApprove(page);
    await expect(page.getByTestId('collect-candidate')).toHaveCount(3);

    const results = await new AxeBuilder({ page })
      .include('[data-testid="collect-dialog"]')
      .analyze();
    expect(results.violations).toEqual([]);

    // The first paper's box can be reached and ticked without a mouse.
    await page.getByTestId('collect-candidate').first().getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('collect-candidate').first().getByRole('checkbox')).toBeChecked();
  });
});

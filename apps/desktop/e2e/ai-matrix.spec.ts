// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp, openDatabaseFromSidebar } from './helpers/database';

// Prompt 6.6: filling a literature-review matrix, against the browser mock. The mock follows the
// order of the real gateway (switches, key, No AI, one preview for the batch, then a background
// job); the Rust tests prove the real one. Here the screens are proved: the plan and its one
// preview, progress and cancel, the "check source" mark, confirm, hand edits, Replace and undo,
// the empty "Not reported" cell, papers with no PDF or marked No AI, and accessibility.

interface AiMock {
  setAppEnabled(enabled: boolean): void;
  calls: string[];
  sent: { text: string }[];
}
interface MatrixMock {
  setStepMs(ms: number): void;
}

const ai = <T>(page: Page, run: (controls: AiMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_mock)`) as Promise<T>;
const matrixMock = <T>(page: Page, run: (controls: MatrixMock) => T) =>
  page.evaluate(`(${run.toString()})(window.__notebarn_ai_matrix_mock)`) as Promise<T>;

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

interface Paper {
  id: string;
  title: string;
  /** The text of the paper's pages. Leave out for a paper with no PDF text. */
  pages?: string[];
}

const PAPERS: Paper[] = [
  {
    id: 'mx-1',
    title: 'Sleep and memory',
    pages: [
      'We asked whether a night of sleep helps students remember word lists. The study ran for one term.',
      'Methods. 120 participants learned word lists and were tested the next morning.',
    ],
  },
  {
    id: 'mx-2',
    title: 'Exercise and focus',
    pages: [
      'We asked whether a short walk improves focus in class. We compared two groups of pupils.',
      'Methods. 48 participants walked for ten minutes before a test.',
    ],
  },
  {
    id: 'mx-3',
    title: 'An essay on attention',
    pages: [
      'This essay discusses attention at length without reporting any study of its own and without any counts.',
    ],
  },
  { id: 'mx-4', title: 'A scanned paper' },
];

/** Makes a matrix with these papers and opens it. */
async function openMatrix(page: Page, papers: Paper[] = PAPERS) {
  await openApp(page);
  await turnOnAi(page);
  await page.evaluate(async (papers) => {
    const w = window as unknown as {
      __notebarn_ai_chat_mock: { setLibrary(passages: unknown[]): void };
      __notebarn_ipc: {
        createLiteratureReview(
          ws: string,
          collection: string | null,
        ): Promise<{ database: { id: string } }>;
        listProperties(id: string): Promise<{ id: string; name: string }[]>;
      };
      __notebarn_mock_store__: {
        databases: { seedRows(id: string, rows: Record<string, unknown>[]): void };
      };
    };
    w.__notebarn_ai_chat_mock.setLibrary(
      papers.flatMap((paper) =>
        (paper.pages ?? []).map((quote, i) => ({
          referenceId: paper.id,
          attachmentId: `att-${paper.id}`,
          item: paper.title,
          pageNumber: i + 1,
          quote,
        })),
      ),
    );
    const review = await w.__notebarn_ipc.createLiteratureReview('default-ws', null);
    const properties = await w.__notebarn_ipc.listProperties(review.database.id);
    const id = (name: string) => properties.find((p) => p.name === name)?.id as string;
    w.__notebarn_mock_store__.databases.seedRows(
      review.database.id,
      papers.map((paper) => ({ [id('Paper')]: paper.title, [id('Reference')]: paper.id })),
    );
    window.dispatchEvent(
      new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
    );
  }, papers);
  await openDatabaseFromSidebar(page, 'Literature review');
  await expect(page.getByTestId('database-table')).toBeVisible();
}

const table = (page: Page) => page.getByTestId('database-table');
const rowOf = (page: Page, title: string) =>
  table(page).locator('[role="row"]').filter({ hasText: title });
const dialog = (page: Page) => page.getByTestId('matrix-fill-dialog');

async function chooseColumns(page: Page, names: string[]) {
  await page.getByTestId('matrix-fill-button').click();
  await expect(dialog(page)).toBeVisible();
  for (const label of [
    'Research question',
    'Methodology',
    'Sample size',
    'Key findings',
    'Limitations',
  ]) {
    const box = dialog(page).getByLabel(label, { exact: true });
    if ((await box.isChecked()) !== names.includes(label))
      await box.setChecked(names.includes(label));
  }
  await dialog(page).getByRole('button', { name: 'See what will be filled' }).click();
  await expect(page.getByTestId('matrix-plan-summary')).toBeVisible();
}

async function approveAndWait(page: Page) {
  await dialog(page).getByRole('button', { name: 'Continue' }).click();
  const preview = page.getByTestId('ai-preview');
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
  await expect(preview).toBeHidden();
  await expect(page.getByTestId('matrix-progress-text')).toContainText('Finished', {
    timeout: 15000,
  });
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('Literature-review matrix fill', () => {
  test('one preview for the whole batch, and nothing is sent before it is approved', async ({
    page,
  }) => {
    await openMatrix(page);
    await chooseColumns(page, ['Key findings', 'Sample size']);

    // The plan lists each paper and what happens to it.
    const plan = page.getByTestId('matrix-plan-list');
    await expect(plan).toContainText('Sleep and memory');
    await expect(plan).toContainText('Key findings: Will fill');
    await expect(plan).toContainText('A scanned paper');
    await expect(plan).toContainText('No PDF to read');
    await expect(page.getByTestId('matrix-plan-summary')).toContainText('3 papers to read');
    expect(await ai(page, (m) => m.sent.length)).toBe(0);

    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    const preview = page.getByTestId('ai-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Sleep and memory');
    await expect(preview).not.toContainText('A scanned paper');
    expect(await ai(page, (m) => m.sent.length), 'still nothing before Send').toBe(0);

    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(page.getByTestId('matrix-progress-text')).toContainText('Finished', {
      timeout: 15000,
    });
    expect(await ai(page, (m) => m.sent.length)).toBe(3);
  });

  test('filled cells carry the mark, and Show source says where the words came from', async ({
    page,
  }) => {
    await openMatrix(page);
    await chooseColumns(page, ['Key findings']);
    await approveAndWait(page);

    const row = rowOf(page, 'Sleep and memory');
    await expect(row).toContainText('We asked whether a night of sleep');
    const mark = row.getByTestId('matrix-mark');
    await expect(mark).toHaveText(/Check source/);
    await expect(mark).toHaveAttribute('aria-label', /AI-generated, check source: Key findings/);
    await mark.click();
    const popover = page.getByTestId('matrix-popover');
    await expect(popover).toContainText('AI-generated, check source');
    await expect(popover).toContainText('Page 1');
    await expect(popover).toContainText('We asked whether a night of sleep');
    await expect(popover.getByRole('button', { name: 'Show source' })).toBeVisible();
  });

  test('confirming a cell and a row removes the mark, and a confirmation can be taken back', async ({
    page,
  }) => {
    await openMatrix(page);
    await chooseColumns(page, ['Research question', 'Key findings']);
    await approveAndWait(page);

    const row = rowOf(page, 'Sleep and memory');
    await expect(row.getByTestId('matrix-mark')).toHaveCount(2);
    await row.getByTestId('matrix-mark').first().click();
    await page.getByRole('button', { name: 'Confirm this value' }).click();
    await expect(row.getByTestId('matrix-checked')).toHaveCount(1);
    await expect(row.getByTestId('matrix-mark')).toHaveCount(1);

    await row.getByTestId('matrix-mark').click();
    await page.getByRole('button', { name: 'Confirm all in this row' }).click();
    await expect(row.getByTestId('matrix-mark')).toHaveCount(0);
    await expect(row.getByTestId('matrix-checked')).toHaveCount(2);

    await row.getByTestId('matrix-checked').first().click();
    await page.getByRole('button', { name: 'Mark as not checked' }).click();
    await expect(row.getByTestId('matrix-mark')).toHaveCount(1);
  });

  test('a hand edit removes the mark, and undoing it brings the mark back', async ({ page }) => {
    await openMatrix(page);
    await chooseColumns(page, ['Key findings']);
    await approveAndWait(page);

    const row = rowOf(page, 'Sleep and memory');
    await expect(row.getByTestId('matrix-mark')).toHaveCount(1);
    await row
      .locator('[data-column]')
      .filter({ has: page.getByTestId('matrix-mark') })
      .dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('My own reading of it.');
    await page.keyboard.press('Enter');
    await expect(row).toContainText('My own reading of it.');
    await expect(row.getByTestId('matrix-mark')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(row).toContainText('We asked whether a night of sleep');
    await expect(row.getByTestId('matrix-mark')).toHaveCount(1);
  });

  test('a number is a number, and a paper that does not say leaves the cell empty with a note', async ({
    page,
  }) => {
    await openMatrix(page);
    await chooseColumns(page, ['Sample size']);
    await approveAndWait(page);

    await expect(rowOf(page, 'Sleep and memory')).toContainText('120');
    await expect(rowOf(page, 'Exercise and focus')).toContainText('48');
    const silent = rowOf(page, 'An essay on attention');
    await expect(silent.getByTestId('matrix-not-reported')).toHaveText('Not reported in the paper');
    await expect(silent.getByTestId('matrix-mark')).toHaveCount(0);
  });

  test('a value you typed is kept unless you choose Replace, and a replace can be undone', async ({
    page,
  }) => {
    await openMatrix(page);
    const row = rowOf(page, 'Sleep and memory');
    await row.locator('[data-column]').nth(3).dblclick();
    // Column order: Paper, Reference, Research question, Methodology, ...
    await page.keyboard.type('Mine.');
    await page.keyboard.press('Enter');
    await expect(row).toContainText('Mine.');

    await chooseColumns(page, ['Research question', 'Methodology']);
    const plan = page.getByTestId('matrix-plan-list');
    await expect(plan).toContainText('Methodology: Keeps your value');
    await expect(page.getByTestId('matrix-plan-summary')).toContainText('already hold a value');
    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    await page.getByTestId('ai-preview').getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(page.getByTestId('matrix-progress-text')).toContainText('Finished', {
      timeout: 15000,
    });
    await expect(row).toContainText('Mine.');

    // Choose Replace this time.
    await chooseColumns(page, ['Methodology']);
    await dialog(page).getByLabel('Replace Methodology').first().check();
    await expect(plan).toContainText('Methodology: Will replace');
    await approveAndWait(page);
    await expect(row).not.toContainText('Mine.');

    await row.getByTestId('matrix-mark').last().click();
    await expect(page.getByTestId('matrix-popover')).toContainText('replaced a value you had');
    await page.getByRole('button', { name: 'Undo fill' }).click();
    await expect(row).toContainText('Mine.');
  });

  test('papers with no PDF or marked No AI are skipped and never sent', async ({ page }) => {
    await openMatrix(page);
    await page.evaluate(() => {
      const w = window as unknown as {
        __notebarn_ipc: {
          setAiExclusion(
            ws: string,
            kind: string,
            id: string,
            flagged: boolean,
            name: string,
          ): void;
        };
      };
      w.__notebarn_ipc.setAiExclusion(
        'default-ws',
        'reference',
        'mx-2',
        true,
        'Exercise and focus',
      );
    });
    await chooseColumns(page, ['Key findings']);
    const plan = page.getByTestId('matrix-plan-list');
    await expect(plan).toContainText('Key findings: Marked No AI');
    await expect(plan).toContainText('Key findings: No PDF to read');
    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    const preview = page.getByTestId('ai-preview');
    await expect(preview).not.toContainText('Exercise and focus');
    await expect(preview).not.toContainText('A scanned paper');
    await preview.getByRole('button', { name: 'Send to OpenAI' }).click();
    await expect(page.getByTestId('matrix-progress-text')).toContainText('Finished', {
      timeout: 15000,
    });
    const sent = await ai(page, (m) => m.sent.map((s) => s.text).join('\n'));
    expect(sent).not.toContain('short walk');
    await expect(rowOf(page, 'Exercise and focus').getByTestId('matrix-cell-failed')).toContainText(
      'Marked No AI',
    );
    await expect(rowOf(page, 'A scanned paper').getByTestId('matrix-cell-failed')).toContainText(
      'No PDF to read',
    );
  });

  test('the fill runs in the background with progress and can be cancelled', async ({ page }) => {
    await openMatrix(page);
    await matrixMock(page, (m) => m.setStepMs(700));
    await chooseColumns(page, ['Key findings']);
    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    await page.getByTestId('ai-preview').getByRole('button', { name: 'Send to OpenAI' }).click();

    const progress = page.getByTestId('matrix-progress');
    await expect(progress).toContainText('of 4 papers');
    await expect(progress.getByRole('progressbar')).toBeVisible();
    // The table is usable while it runs.
    await expect(table(page)).toBeVisible();
    await progress.getByRole('button', { name: 'Cancel fill' }).click();
    await expect(page.getByTestId('matrix-progress-text')).toContainText('Cancelled');
    const filled = await page.getByTestId('matrix-mark').count();
    expect(filled).toBeLessThan(3);
  });

  test('a fill can be started for one column from its header and for the selected papers', async ({
    page,
  }) => {
    await openMatrix(page);
    await page.getByRole('button', { name: 'Fill Limitations with AI' }).click();
    await expect(dialog(page).getByLabel('Limitations', { exact: true })).toBeChecked();
    await expect(dialog(page).getByLabel('Key findings', { exact: true })).not.toBeChecked();
    await page.keyboard.press('Escape');

    await rowOf(page, 'Sleep and memory').getByRole('checkbox').check();
    await page.getByTestId('matrix-fill-selected').click();
    await expect(dialog(page).getByLabel('Selected papers (1)')).toBeChecked();
    await dialog(page).getByRole('button', { name: 'See what will be filled' }).click();
    await expect(page.getByTestId('matrix-plan-list')).toContainText('Sleep and memory');
    await expect(page.getByTestId('matrix-plan-list')).not.toContainText('Exercise and focus');
  });

  test('with AI off the list of what would be filled can be read but the fill cannot start', async ({
    page,
  }) => {
    await openMatrix(page);
    await ai(page, (m) => m.setAppEnabled(false));
    await chooseColumns(page, ['Key findings']);
    await expect(page.getByTestId('matrix-ai-off')).toContainText('switched off in settings');
    await expect(dialog(page).getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(await ai(page, (m) => m.sent.length)).toBe(0);
  });

  test('has no accessibility violations in the dialog, the plan or the table with marks', async ({
    page,
  }) => {
    await openMatrix(page);
    await page.getByTestId('matrix-fill-button').click();
    await expect(dialog(page)).toBeVisible();
    await scan(page, '[data-testid="matrix-fill-dialog"]');
    await dialog(page).getByRole('button', { name: 'See what will be filled' }).click();
    await expect(page.getByTestId('matrix-plan-list')).toBeVisible();
    await scan(page, '[data-testid="matrix-fill-dialog"]');
    await approveAndWait(page);
    await expect(page.getByTestId('matrix-mark').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await scan(page, '[data-testid="database-view"]');
  });
});

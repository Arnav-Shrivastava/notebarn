// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { createPage } from './helpers/editor';
import { startPreview } from './helpers/preview';

/**
 * The editor budgets of `docs/02-tech-stack.md`, measured on a production build: the dev server
 * compiles modules on demand and says nothing about the app people run.
 *
 * - cold start under 2 s,
 * - a 10,000-word page open under 300 ms,
 * - typing under 16 ms in that page.
 */
const PORT = 1423;
const COLD_START_BUDGET_MS = 2000;
const PAGE_OPEN_BUDGET_MS = 300;
const TYPING_BUDGET_MS = 16;
const WORDS = 10_000;
const OPENS = 5;
const LAST_WORDS = 'the final sentence of the long page';

let stopPreview: (() => void) | null = null;

const SENTENCE =
  'Quantum error correction protects quantum information from errors due to decoherence and environmental noise. ';

/** Paragraphs of about 30 words each, ending in a line the test can recognise. */
function longText(): string {
  const paragraph = SENTENCE.repeat(2).trim();
  const perParagraph = paragraph.split(' ').length;
  const paragraphs = Array(Math.ceil(WORDS / perParagraph)).fill(paragraph);
  return [...paragraphs, `This is ${LAST_WORDS}`].join('\n');
}

/** Clicks a page in the sidebar and returns the time until its last line has been painted. */
function timeOpen(page: Page, title: string, lastWords: string): Promise<number> {
  return page.evaluate(
    ({ title, lastWords }) =>
      new Promise<number>((resolve, reject) => {
        const item = [...document.querySelectorAll('aside [role="treeitem"]')].find(
          (node) => node.querySelector('span.truncate')?.textContent === title,
        );
        if (!(item instanceof HTMLElement)) {
          reject(new Error(`no sidebar item called ${title}`));
          return;
        }
        let started = 0;
        const observer = new MutationObserver(() => {
          const editor = document.querySelector('.notebarn-editor .ProseMirror');
          if (!editor?.lastElementChild?.textContent?.includes(lastWords)) return;
          observer.disconnect();
          // The frame after the content is in the document, so layout and paint are counted.
          requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - started), 0));
        });
        observer.observe(document.body, { childList: true, subtree: true });
        started = performance.now();
        item.click();
      }),
    { title, lastWords },
  );
}

test.describe('Editor performance (production build)', { tag: '@speed' }, () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}` });

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    stopPreview = await startPreview('dist-perf-editor', PORT);
  });

  test.afterAll(() => stopPreview?.());

  test('starts in under 2 s, opens a 10,000-word page in under 300 ms and types in under 16 ms', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));

    const startedAt = Date.now();
    await page.goto('/');
    await expect(page.locator('.notebarn-editor .ProseMirror')).toBeVisible();
    const coldStartMs = Date.now() - startedAt;

    await createPage(page, 'Short page');
    await createPage(page, 'Long page');
    const editor = page.locator('.notebarn-editor .ProseMirror');
    await editor.click();
    await page.evaluate((text) => {
      const target = document.querySelector('.notebarn-editor .ProseMirror');
      const data = new DataTransfer();
      data.setData('text/plain', text);
      target?.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      );
    }, longText());
    await expect(editor).toContainText(LAST_WORDS);
    const words = await editor.evaluate(
      (node) => (node as HTMLElement).innerText.split(/\s+/).filter(Boolean).length,
    );
    expect(words).toBeGreaterThanOrEqual(WORDS);

    const opens: number[] = [];
    for (let i = 0; i < OPENS; i++) {
      await page.locator('aside').getByText('Short page', { exact: true }).first().click();
      await expect(editor).not.toContainText(LAST_WORDS);
      opens.push(await timeOpen(page, 'Long page', LAST_WORDS));
    }
    const sortedOpens = [...opens].sort((a, b) => a - b);
    const medianOpenMs = sortedOpens[Math.floor(OPENS / 2)] ?? 0;

    // Time from each key press to the frame that follows it, measured inside the page.
    await editor.locator(':scope > p').last().click();
    await page.keyboard.press('End');
    await page.evaluate(() => {
      const samples: number[] = [];
      (window as unknown as { __typing: number[] }).__typing = samples;
      document.addEventListener(
        'keydown',
        () => {
          const pressed = performance.now();
          requestAnimationFrame(() =>
            setTimeout(() => samples.push(performance.now() - pressed), 0),
          );
        },
        true,
      );
    });
    const typed = ' and a few more words typed at the very end';
    await page.keyboard.type(typed, { delay: 40 });
    await expect(editor).toContainText(typed.trim());
    const samples = await page.evaluate(() =>
      (window as unknown as { __typing: number[] }).__typing.slice().sort((a, b) => a - b),
    );
    const medianKeyMs = samples[Math.floor((samples.length - 1) / 2)] ?? 0;
    const p95KeyMs = samples[Math.floor((samples.length - 1) * 0.95)] ?? 0;

    console.log(
      `EDITOR BENCH words=${words} coldStartMs=${coldStartMs} ` +
        `openMs=[${opens.map((ms) => ms.toFixed(0)).join(',')}] medianOpenMs=${medianOpenMs.toFixed(0)} ` +
        `keys=${samples.length} medianKeyToFrameMs=${medianKeyMs.toFixed(1)} p95KeyToFrameMs=${p95KeyMs.toFixed(1)}`,
    );
    expect(coldStartMs).toBeLessThan(COLD_START_BUDGET_MS);
    expect(medianOpenMs).toBeLessThan(PAGE_OPEN_BUDGET_MS);
    expect(medianKeyMs).toBeLessThan(TYPING_BUDGET_MS);
  });
});

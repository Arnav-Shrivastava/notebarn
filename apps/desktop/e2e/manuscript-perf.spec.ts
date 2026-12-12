// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { createPage, openEditor } from './helpers/editor';

// Stage O3 exit check: writing stays responsive in a 60-page manuscript with 150 citations, with
// the manuscript view open and counting. The export side is timed by the Rust test
// `a_60_page_manuscript_with_150_citations_exports_in_three_styles`.

type TestIpc = typeof import('../src/lib/ipc').ipc;

const WORKS = 150;
/** About 140 words each: roughly 31,000 words, or 60 printed pages. */
const PARAGRAPHS = 224;
/** The target is a frame or two. The limits leave room for a loaded test machine. */
const MEDIAN_BUDGET_MS = 50;
const SLOWEST_BUDGET_MS = 150;

test('typing stays responsive in a 60-page manuscript with 150 citations', {
  tag: '@speed',
}, async ({ page }) => {
  test.setTimeout(180_000);
  await openEditor(page);
  // The page is made by hand, so the sidebar lists it. It is filled while another page is open.
  await createPage(page, 'Long manuscript');
  await createPage(page, 'Another page');

  await page.evaluate(
    async ({ works, paragraphs }) => {
      const ipc = (window as unknown as { __notebarn_ipc: TestIpc }).__notebarn_ipc;
      const path = '/src/lib/pageDocument.ts';
      const { writeNewPageDocument } = (await import(
        /* @vite-ignore */ path
      )) as typeof import('../src/lib/pageDocument');
      const workspaceId = 'default-ws';
      const ids: string[] = [];
      for (let i = 0; i < works; i++) {
        const item = await ipc.createItem({
          workspaceId,
          itemType: 'journalArticle',
          title: `Study number ${i} of a measurable effect`,
          abstractText: null,
          publicationTitle: 'Journal of Worked Examples',
          date: String(1990 + (i % 30)),
          volume: '4',
          issue: null,
          pages: '10-20',
          publisher: null,
          language: 'en',
          doi: `10.5555/example.${i}`,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: null,
          citationKey: null,
          extraFields: null,
          status: null,
          creators: [
            {
              creatorType: 'author',
              firstName: 'Ada',
              lastName: `Author${i}`,
              literalName: null,
              orcid: null,
              position: 0,
            },
          ],
          collectionIds: [],
          tags: [],
        });
        ids.push(item.reference.id);
      }
      const root = (await ipc.listPages(workspaceId)).find((p) => p.title === 'Long manuscript');
      if (!root) throw new Error('the manuscript page is missing');
      const sentence =
        'The measurements in this part of the study follow the procedure that was described before, and the values reported here are the means of the repeated trials. ';
      const content = [];
      for (let p = 0; p < paragraphs; p++) {
        if (p % 7 === 0) {
          content.push({
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'A closer look' }],
          });
        }
        const line: object[] = [{ type: 'text', text: sentence.repeat(3) }];
        const id = ids[p];
        if (id) {
          line.push({
            type: 'citation',
            attrs: { referenceId: id, locator: null, fallbackLabel: 'Kept' },
          });
        }
        line.push({ type: 'text', text: ` ${sentence.repeat(2)}` });
        content.push({ type: 'paragraph', content: line });
      }
      await writeNewPageDocument(workspaceId, root.id, { type: 'doc', content });
    },
    { works: WORKS, paragraphs: PARAGRAPHS },
  );

  const opened = Date.now();
  await page.locator('aside').getByText('Long manuscript', { exact: true }).first().click();
  await expect(page.getByTestId('citation-chip')).toHaveCount(WORKS, { timeout: 60_000 });
  const openMs = Date.now() - opened;
  await page.getByRole('button', { name: 'Page settings' }).click();
  await page.getByTestId('page-manuscript').click();
  await expect(page.getByTestId('manuscript-citation-count')).toContainText(`${WORKS}`);
  const words = page.getByTestId('manuscript-word-count');
  const before = await words.textContent();

  // Time from each key press to the frame that follows it, measured inside the page.
  const last = page.locator('.notebarn-editor .ProseMirror > p').last();
  await last.click();
  await page.keyboard.press('End');
  await page.evaluate(() => {
    const samples: number[] = [];
    (window as unknown as { __typing: number[] }).__typing = samples;
    document.addEventListener(
      'keydown',
      () => {
        const pressed = performance.now();
        requestAnimationFrame(() => setTimeout(() => samples.push(performance.now() - pressed), 0));
      },
      true,
    );
  });
  const typed = ' A last sentence that is typed while the counts keep up.';
  await page.keyboard.type(typed, { delay: 40 });
  await expect(last).toContainText(typed.trim());
  await expect.poll(() => words.textContent()).not.toBe(before);

  const samples = await page.evaluate(() =>
    (window as unknown as { __typing: number[] }).__typing.slice().sort((a, b) => a - b),
  );
  const at = (share: number) => samples[Math.floor((samples.length - 1) * share)] ?? 0;
  console.log(
    `60-page manuscript: opened in ${openMs} ms; key to frame over ${samples.length} keys: ` +
      `median ${at(0.5).toFixed(0)} ms, 95th ${at(0.95).toFixed(0)} ms, slowest ${at(1).toFixed(0)} ms`,
  );
  expect(samples.length).toBeGreaterThanOrEqual(typed.length - 2);
  expect(at(0.5)).toBeLessThan(MEDIAN_BUDGET_MS);
  expect(at(0.95)).toBeLessThan(SLOWEST_BUDGET_MS);
});

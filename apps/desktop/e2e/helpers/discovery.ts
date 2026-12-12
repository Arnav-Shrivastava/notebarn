// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const WS = 'default-ws';

export interface Paper {
  title: string;
  doi: string | null;
  year?: string;
}

/** The paper the tests open, one that a made-up list in the mock matches, and one without a DOI. */
export const PAPERS: Paper[] = [
  {
    title: 'Effects of school start time on adolescent sleep',
    doi: '10.1000/sleep.0',
    year: '2019',
  },
  { title: 'Discovered paper 3 on adolescent sleep', doi: '10.9999/disc.3', year: '2013' },
  { title: 'A history of the school day', doi: null, year: '2001' },
];

export async function seed(page: Page, papers: Paper[] = PAPERS) {
  await page.evaluate(
    async ({ list, ws }) => {
      const ipc = (
        window as unknown as {
          __notebarn_ipc: { createItem(input: unknown): Promise<unknown> };
        }
      ).__notebarn_ipc;
      for (const paper of list) {
        await ipc.createItem({
          workspaceId: ws,
          itemType: paper.doi ? 'journalArticle' : 'book',
          title: paper.title,
          abstractText: null,
          publicationTitle: paper.doi ? 'Journal of Sleep Research' : null,
          date: paper.year ?? null,
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: null,
          doi: paper.doi,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: null,
          citationKey: null,
          extraFields: null,
          status: 'to_read',
          creators: [
            {
              creatorType: 'author',
              firstName: 'Kyla',
              lastName: 'Wahlstrom',
              literalName: null,
              orcid: null,
              position: 0,
            },
          ],
          collectionIds: [],
          tags: [],
        });
      }
    },
    { list: papers, ws: WS },
  );
}

export async function openLibrary(page: Page, papers: Paper[] = PAPERS) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/');
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  await seed(page, papers);
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('notebarn:database-changed', { detail: { databaseId: null } }),
    ),
  );
}

export async function openReference(page: Page, title: string) {
  const row = page.locator('[role="grid"] [role="row"][data-row-index]').filter({ hasText: title });
  await row.hover();
  await row.getByRole('button', { name: `Open ${title}` }).click();
  await expect(page.getByRole('region', { name: 'Item detail' })).toBeVisible();
}

export async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id} (${v.impact}): ${n.html.slice(0, 160)} :: ${n.any[0]?.message ?? ''}`,
    ),
  );
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

export interface DiscoveryControls {
  calls: string[];
  offline: boolean;
  allowanceUsed: boolean;
  expansionSize: number;
}

export const discoveryCalls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __notebarn_discovery_mock: DiscoveryControls })
        .__notebarn_discovery_mock.calls,
  );

export const setDiscovery = (page: Page, patch: Partial<DiscoveryControls>) =>
  page.evaluate((p) => {
    Object.assign(
      (window as unknown as { __notebarn_discovery_mock: DiscoveryControls })
        .__notebarn_discovery_mock,
      p,
    );
  }, patch);

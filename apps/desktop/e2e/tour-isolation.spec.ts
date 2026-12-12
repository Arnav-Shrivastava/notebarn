// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

// Reads, plus the editor's housekeeping when any page is left: it re-packs a page's edit history
// into one entry and never changes what the page says (the snapshot below proves that).
const READS =
  /^(list|get|query|search|plan|count|find|resolve|read|check|preview|load|peek|compactPageYjsUpdates)/;

declare global {
  interface Window {
    __tour_calls?: { name: string; workspaceId: string }[];
  }
}

async function firstLaunchWithOwnWork(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  const welcome = page.getByTestId('welcome-dialog');
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Start empty' }).click();
  await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
}

/** Everything a person could lose, read through the app's own data layer. */
async function snapshot(page: Page, workspaceId: string) {
  return page.evaluate(async (id) => {
    const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
    const items = (await ipc.listItems(id)) as { id: string; title: string }[];
    const pages = (await ipc.listPages(id)) as { id: string; title: string; updatedAt?: string }[];
    const canvases = (await ipc.listCanvases(id)) as { id: string; name: string }[];
    const collections = (await ipc.listCollections(id)) as { id: string; name: string }[];
    return JSON.stringify({ items, pages, canvases, collections }, (_key, value) =>
      typeof value === 'bigint' ? String(value) : value,
    );
  }, workspaceId);
}

test.describe('The tour never writes to a real library', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a whole tour leaves the real workspace exactly as it was, and writes only to the sample', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await firstLaunchWithOwnWork(page);

    // The person's own work: two papers and a page.
    const real = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [own] = (await ipc.listWorkspaces()) as { id: string }[];
      const id = own?.id ?? '';
      for (const title of ['My own paper', 'Another paper of mine']) {
        await ipc.createItem({
          workspaceId: id,
          itemType: 'journalArticle',
          title,
          abstractText: null,
          publicationTitle: null,
          date: '2020',
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: null,
          doi: null,
          isbn: null,
          url: null,
          extra: null,
        });
      }
      await ipc.createPage({
        workspaceId: id,
        parentPageId: null,
        title: 'My thesis notes',
        icon: null,
      });
      return id;
    });
    const before = await snapshot(page, real);

    // From here on, every call the app makes on the real workspace is written down.
    await page.evaluate(() => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      window.__tour_calls = [];
      for (const name of Object.keys(ipc)) {
        const original = ipc[name];
        if (typeof original !== 'function') continue;
        ipc[name] = (...args: unknown[]) => {
          const first = args[0] as { workspaceId?: string } | string | undefined;
          const workspaceId = typeof first === 'string' ? first : (first?.workspaceId ?? '');
          window.__tour_calls?.push({ name, workspaceId });
          return original.apply(ipc, args);
        };
      }
    });

    // Take the whole tour, from Help, letting "Show me" do every step.
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Take the tour/ })
      .click();
    await page
      .getByTestId('tour-confirm')
      .getByRole('button', { name: 'Start in the sample workspace' })
      .click();
    const card = page.getByTestId('tour-card');
    await expect(card).toBeVisible({ timeout: 30000 });
    for (let step = 0; step < 8; step += 1) {
      const id = await card.getAttribute('data-step');
      await page.getByTestId('tour-show-me').click();
      if (id === 'check') {
        const dialog = page.getByTestId('check-references-dialog');
        await dialog.getByTestId('verify-start').click();
        await expect(dialog.getByTestId('verify-finished')).toBeVisible();
        const no = page.getByTestId('offer-no');
        if (await no.isVisible().catch(() => false)) await no.click();
        await page.keyboard.press('Escape');
        await page.getByTestId('library-verification-results').click();
        await expect(card.locator('[data-goal="result-read"]')).toHaveAttribute(
          'data-done',
          'true',
          { timeout: 20000 },
        );
        await page.keyboard.press('Escape');
      } else {
        const goals = card.locator('[data-goal]');
        for (let i = 0; i < (await goals.count()); i += 1) {
          await expect(goals.nth(i)).toHaveAttribute('data-done', 'true', { timeout: 20000 });
        }
      }
      await page.getByTestId('tour-next').click();
    }
    await expect(page.getByTestId('tour-finished')).toBeVisible();

    // The real workspace is untouched.
    expect(await snapshot(page, real)).toBe(before);

    // And nothing was written to it: every call that named it only read.
    const calls = await page.evaluate(() => window.__tour_calls ?? []);
    const wrote = calls.filter((call) => call.workspaceId === real && !READS.test(call.name));
    expect(wrote).toEqual([]);
    // The tour did write somewhere: to the sample workspace.
    expect(calls.some((call) => call.workspaceId !== real && !READS.test(call.name))).toBe(true);
  });

  test('the tour refuses to write anywhere but the sample workspace', async ({ page }) => {
    await firstLaunchWithOwnWork(page);
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Take the tour/ })
      .click();
    await page
      .getByTestId('tour-confirm')
      .getByRole('button', { name: 'Start in the sample workspace' })
      .click();
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });

    const outcome = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const all = (await ipc.listWorkspaces()) as { id: string; slug: string }[];
      const sample = all.find((w) => w.slug.startsWith('notebarn-tour-sample'));
      const own = all.find((w) => !w.slug.startsWith('notebarn-tour-sample'));
      // @ts-expect-error The dev server serves the module by path; the types are for the build.
      const tour = await import('/src/lib/tour/sampleTour.ts');
      const writes = tour.tourWrites(sample?.id);
      const refused: string[] = [];
      const attempts: Record<string, () => Promise<unknown>> = {
        createPage: () =>
          writes.createPage({
            workspaceId: own?.id,
            parentPageId: null,
            title: 'Should not exist',
            icon: null,
          }),
        createCanvas: () => writes.createCanvas({ workspaceId: own?.id, name: 'Should not exist' }),
        startVerification: () => writes.startVerification(own?.id, []),
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        try {
          await attempt();
        } catch {
          refused.push(name);
        }
      }
      const pages = (await ipc.listPages(own?.id)) as { title: string }[];
      return { refused, leaked: pages.some((p) => p.title === 'Should not exist') };
    });
    expect(outcome.refused).toEqual(['createPage', 'createCanvas', 'startVerification']);
    expect(outcome.leaked).toBe(false);
  });
});

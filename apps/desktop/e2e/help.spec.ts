// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

async function openFresh(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  await page.getByTestId('welcome-dialog').getByRole('button', { name: 'Start empty' }).click();
  await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
}

test.describe('Help', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('works with the network off, and searching finds the real guide pages', async ({
    page,
    context,
  }) => {
    await openFresh(page);
    await context.setOffline(true);
    await page.getByTestId('help-button').click();
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeVisible();

    await page.getByTestId('help-search').fill('highlight');
    const results = page.getByTestId('help-results');
    await expect(results).toContainText('Reading and highlighting');
    await results
      .getByRole('button', { name: /Reading and highlighting/ })
      .first()
      .click();
    const article = page.getByTestId('guide-article');
    await expect(article.getByRole('heading', { name: 'Reading and highlighting' })).toBeVisible();
    await expect(article).toContainText('Highlight and add notes');

    // Back to Help, and a search for something that is not there says so plainly.
    await help.getByRole('button', { name: /Back to Help/ }).click();
    await page.getByTestId('help-search').fill('zzzzqx');
    await expect(page.getByTestId('help-results')).toContainText('Nothing in the guide matches');
  });

  test('every article of the guide opens', async ({ page }) => {
    await openFresh(page);
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Open the full guide/ })
      .click();
    const list = page.getByTestId('help-dialog').getByRole('navigation', { name: 'Articles' });
    const articles = list.getByRole('button').filter({ hasNotText: /Back to Help/ });
    const count = await articles.count();
    expect(count).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < count; i += 1) {
      await articles.nth(i).click();
      await expect(page.getByTestId('guide-article').getByRole('heading').first()).toBeVisible();
      expect(
        ((await page.getByTestId('guide-article').textContent()) ?? '').length,
      ).toBeGreaterThan(120);
    }
  });

  test('a long article can be reached and scrolled with the keyboard', async ({ page }) => {
    // Short enough that the first article does not fit.
    await page.setViewportSize({ width: 1000, height: 500 });
    await openFresh(page);
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Open the full guide/ })
      .click();
    const article = page.getByTestId('guide-article');
    expect(await article.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

    for (let presses = 0; presses < 30; presses += 1) {
      if (await article.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(article).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(() => article.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  });

  test('Ctrl+/ opens the shortcuts sheet, from the real list, and Esc closes it', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('Control+/');
    const sheet = page.getByTestId('shortcuts-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('Ctrl+K');
    await expect(sheet).toContainText('Ctrl+/');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('the command palette has the help commands', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('Control+k');
    const input = page.locator('input[placeholder*="Type a command or search everything"]');
    await input.fill('guide');
    await page.getByRole('option', { name: /Help: open the full guide/ }).click();
    await expect(page.getByTestId('guide-article')).toBeVisible();
  });

  test('deleting the sample workspace is one click, and Help can bring it back', async ({
    page,
  }) => {
    await openFresh(page);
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
    const slugs = () =>
      page.evaluate(async () => {
        const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
        return ((await ipc.listWorkspaces()) as { slug: string }[]).map((w) => w.slug);
      });
    expect((await slugs()).filter((s) => s.startsWith('notebarn-tour-sample'))).toHaveLength(1);

    // One click, and the banner says what happened.
    await page
      .getByTestId('tour-sample-banner')
      .getByRole('button', { name: /Delete the sample/ })
      .click();
    await expect(page.getByTestId('tour-sample-banner')).toHaveCount(0);
    expect((await slugs()).filter((s) => s.startsWith('notebarn-tour-sample'))).toHaveLength(0);
    await expect(page.getByText('Sample workspace deleted').first()).toBeVisible();
    await expect(page.getByTestId('tour-card')).toHaveCount(0);

    // Help explains how to get it back, and does.
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Restore the sample workspace/ })
      .click();
    await expect(page.getByTestId('tour-sample-banner')).toBeVisible({ timeout: 30000 });
    expect((await slugs()).filter((s) => s.startsWith('notebarn-tour-sample'))).toHaveLength(1);
  });
});

test.describe('Empty states', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the library offers to add the first paper', async ({ page }) => {
    await openFresh(page);
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).first().click();
    const add = page.getByRole('button', { name: 'Add your first paper' });
    await expect(add).toBeVisible();
    await add.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('a workspace with no pages explains them and offers the first note', async ({ page }) => {
    await openFresh(page);
    // Put the only page in the Trash, as a person would.
    const row = page
      .locator('aside')
      .getByRole('treeitem', { name: /Welcome to Notebarn/ })
      .first();
    await row.hover();
    await row.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    const create = page.getByRole('button', { name: 'Create your first note' });
    await expect(create).toBeVisible();
    await create.click();
    await expect(page.locator('.ProseMirror').first()).toBeVisible();
  });

  test('an empty canvas offers to add the first card', async ({ page }) => {
    await openFresh(page);
    await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const [ws] = (await ipc.listWorkspaces()) as { id: string }[];
      await ipc.createCanvas({ workspaceId: ws?.id, name: 'Empty one' });
      window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
    });
    await page.getByTestId('sidebar-canvases').getByText('Empty one').click();
    await page.getByRole('button', { name: 'Add your first card' }).click();
    await expect(page.getByTestId('canvas-tool-card')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('Help in the test language', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('every word of the tour and the help comes from the catalogue', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('notebarn_language', 'en-XA'));
    await page.goto('/?fresh=1');
    await page.getByTestId('welcome-dialog').getByRole('button', { name: '⟦Start empty⟧' }).click();
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toContainText('⟦Take a 3 minute tour?⟧');
    const bare = (where: string) =>
      page.evaluate((selector) => {
        const root = document.querySelector(selector);
        const found: string[] = [];
        if (!root) return ['(missing)'];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = (node.textContent ?? '')
            .replace(/⟦[^⟧]*(⟧|$)/g, ' ')
            .replace(/^[^⟦]*⟧/, ' ');
          if (/[A-Za-z]{3,}/.test(text) && !node.parentElement?.closest('kbd, .sr-only-keep')) {
            found.push(text.trim());
          }
        }
        return found;
      }, where);
    expect(await bare('[data-testid="tour-offer"]')).toEqual([]);
    await offer.getByRole('button', { name: '⟦Start the tour⟧' }).click();
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
    expect(await bare('[data-testid="tour-card"]')).toEqual([]);
    await page.getByTestId('tour-close').click();
    await page.getByTestId('help-button').click();
    expect(await bare('[data-testid="help-dialog"]')).toEqual([]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+/');
    expect(await bare('[data-testid="shortcuts-sheet"]')).toEqual([]);
  });
});

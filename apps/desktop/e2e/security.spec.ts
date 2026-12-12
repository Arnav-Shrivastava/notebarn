// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

// Text from papers, imports and captured pages is somebody else's. These show it stays text. The
// app-window and system rules are proven in Rust (`app_window.rs`, `picked.rs`).

declare global {
  interface Window {
    __owned?: boolean;
    __opened: string[];
    __notebarn_ipc: typeof import('../src/lib/ipc').ipc;
    __notebarnPick?: (purpose: string) => string | null;
  }
}

const HOSTILE = 'before <b>match</b> <img src=x onerror="window.__owned=true"><script>1</script>';

async function hostileSearchResults(page: Page) {
  await page.evaluate((snippet) => {
    const real = window.__notebarn_ipc.searchUnified.bind(window.__notebarn_ipc);
    window.__notebarn_ipc.searchUnified = async (input) => {
      const response = await real(input);
      return { ...response, results: response.results.map((item) => ({ ...item, snippet })) };
    };
  }, HOSTILE);
}

test('search shows what a file said as text, never as markup', async ({ page }) => {
  await page.goto('/');
  await hostileSearchResults(page);
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Search' }).click();
  await page.locator('input[placeholder*="Search across references"]').fill('quantum');

  const main = page.locator('main').last();
  await expect(main.getByText('<img src=x', { exact: false }).first()).toBeVisible();
  await expect(main.locator('img[src="x"], script')).toHaveCount(0);
  // The match marker search itself adds is still shown in bold.
  await expect(main.locator('b', { hasText: 'match' }).first()).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.locator('input[placeholder*="Type a command or search everything"]').fill('quantum');
  const palette = page.getByRole('dialog');
  await expect(palette.getByText('<img src=x', { exact: false }).first()).toBeVisible();
  await expect(palette.locator('img[src="x"], script')).toHaveCount(0);

  expect(await page.evaluate(() => window.__owned)).toBeUndefined();
});

test('pasted HTML brings no script, frame or unsafe link', async ({ page }) => {
  await page.goto('/');
  const editor = page.locator('.notebarn-editor .ProseMirror');
  await editor.click();
  await editor.evaluate((node) => {
    const data = new DataTransfer();
    data.setData(
      'text/html',
      [
        '<p>Pasted words</p>',
        '<img src="x" onerror="window.__owned=true">',
        '<script>window.__owned=true</script>',
        '<iframe src="https://attacker.example"></iframe>',
        '<object data="https://attacker.example"></object>',
        '<a href="javascript:window.__owned=true">a script link</a>',
        '<form action="https://attacker.example"><input name="q"></form>',
        '<div onmouseover="window.__owned=true">hover</div>',
      ].join(''),
    );
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  });

  await expect(editor).toContainText('Pasted words');
  await expect(
    editor.locator('script, iframe, object, form, [onerror], [onmouseover], [href^="javascript:"]'),
  ).toHaveCount(0);
  expect(await page.evaluate(() => window.__owned)).toBeUndefined();
});

test('only web and mail links open, and the window never leaves the app', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.__opened = [];
    window.__notebarn_ipc.openExternalLink = async (url) => {
      window.__opened.push(url);
    };
  });
  const start = page.url();
  for (const href of [
    'javascript:window.__owned=true',
    'file:///C:/Windows/win.ini',
    'data:text/html,<script>1</script>',
    'smb://attacker.example/share',
    '/somewhere-else',
    'https://doi.org/10.1000/ok',
    'mailto:someone@example.com',
  ]) {
    await page.evaluate((address) => {
      const link = document.createElement('a');
      link.href = address;
      link.target = '_blank';
      link.textContent = 'link';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, href);
  }

  expect(await page.evaluate(() => window.__opened)).toEqual([
    'https://doi.org/10.1000/ok',
    'mailto:someone@example.com',
  ]);
  expect(page.url()).toBe(start);
  expect(await page.evaluate(() => window.__owned)).toBeUndefined();
});

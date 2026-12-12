// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';
import { matchTemplate } from '../src/lib/messageTemplate';

/**
 * Words on screen that did not come through the message catalogue. In the pseudo-language every
 * translated message is bracketed, so anything bare is a string a translator could not reach.
 */
const bareText = (page: Page, allowed: string[]) =>
  page.evaluate((same) => {
    const bare = new Set<string>();
    const check = (text: string, element: Element) => {
      // A message with markup inside it is bracketed once, across more than one piece of text.
      const words = text
        .replace(/⟦[^⟧]*(⟧|$)/g, ' ')
        .replace(/^[^⟦]*⟧/, ' ')
        .trim();
      if (!/[A-Za-z]{3,}/.test(words) || same.some((s) => words === s)) return;
      // So are the names of servers and models, and dates the system writes.
      if (/^[\w-]+([./][\w.-]+)+$/.test(words) || /^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(words))
        return;
      // Citation styles are published under their own names, and their examples are citations.
      if (element.matches('label[data-testid^="citation-style-"] > input + span')) return;
      if (element.closest('[data-testid="citation-style-preview"]')) return;
      // What a person wrote or collected is theirs, in whatever language it is.
      if (
        element.closest('[data-user-content], .ProseMirror, textarea, [data-testid="breadcrumbs"]')
      )
        return;
      bare.add(words);
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('style, script, kbd')) continue;
      if (parent.getClientRects().length > 0) check(node.textContent ?? '', parent);
    }
    for (const element of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
      for (const name of ['aria-label', 'title', 'placeholder']) {
        const value = element.getAttribute(name);
        if (value) check(value, element);
      }
    }
    return [...bare];
  }, allowed);

test.describe('Translations', () => {
  // A new person: the welcome has not been answered.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a backend sentence with values in it is matched and refilled', () => {
    const english = "The filter on '{name}' needs a number.";
    expect(
      matchTemplate(
        english,
        '« {name} » demande un nombre.',
        "The filter on 'Year' needs a number.",
      ),
    ).toBe('« Year » demande un nombre.');
    expect(matchTemplate(english, 'x', 'Something else (entirely).')).toBeNull();
  });

  test('the words on screen all come from the catalogue', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('notebarn_language', 'en-XA'));
    await page.goto('/?fresh=1');
    const welcome = page.getByTestId('welcome-dialog');
    await expect(welcome).toContainText('⟦Welcome to Notebarn⟧');
    // Names that are the same in every language.
    // The rest are stored names: the workspace and its built-in databases.
    const same = [
      'Notebarn',
      'NoteBarn',
      'Personal Notes',
      'Personal Notes:',
      'Projects',
      'Tasks',
      'References',
      // A provider's name for its model, and an address pattern typed as it is.
      'GPT-5 mini',
      // The system's name, as the system gives it.
      'web',
      // Sent by the Rust side, which the browser stand-in does not translate (see backendText.ts).
      '(the web addresses in your references and pages)',
      '(the address of the open access PDF)',
      '(the address of the PDF on a page you save from your browser)',
      'https://login.proxy.library.edu/login?url=%s',
    ];
    expect(await bareText(page, same), 'welcome').toEqual([]);

    await welcome.getByRole('button', { name: '⟦Start empty⟧' }).click();
    await expect(welcome).toHaveCount(0);
    expect(await bareText(page, same), 'start').toEqual([]);

    await page.locator('aside [role="treeitem"]').filter({ hasText: '⟦Library⟧' }).click();
    await expect(page.getByTestId('database-table')).toBeVisible();
    expect(await bareText(page, same), 'library').toEqual([]);

    await page.getByRole('button', { name: '⟦Settings⟧', exact: true }).click();
    const tabs = page.getByRole('dialog').getByRole('tab');
    for (let i = 0; i < (await tabs.count()); i += 1) {
      await tabs.nth(i).click();
      expect(await bareText(page, same), `settings tab ${i}`).toEqual([]);
    }
  });
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { createPage, openEditor, openPageFromSidebar } from './helpers/editor';

const HOME = 'Welcome to Notebarn';

test.describe('Wikilinks, backlinks and link integrity', () => {
  test('[[ links a page, the target shows a backlink with context, and renames keep links healthy', async ({
    page,
  }) => {
    await openEditor(page);
    await createPage(page, 'Page B');
    await openPageFromSidebar(page, HOME);

    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Compare this with [[Page');
    const menu = page.locator('[data-testid="wikilink-menu"]');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText('Page B');
    await page.keyboard.press('Enter');

    const link = page.locator('[data-testid="wikilink"]');
    await expect(link).toHaveCount(1);
    await expect(link.locator('[data-testid="wikilink-text"]')).toHaveText('Page B');
    await expect(link).toHaveAttribute('data-broken', 'false');
    await page.keyboard.type('for details.');

    // The link index updates a moment after the document is saved.
    await openPageFromSidebar(page, 'Page B');
    const toggle = page.locator('[data-testid="backlinks-toggle"]');
    await expect(page.locator('[data-testid="backlinks-count"]')).toHaveText('1');
    await toggle.click();
    const group = page.locator('[data-testid="backlink-group"]');
    await expect(group).toContainText(HOME);
    await expect(group.locator('[data-testid="backlink-context"]')).toContainText(
      'Compare this with Page B',
    );

    // Renaming the target updates the display text of every incoming link.
    const titleArea = page.locator('textarea[placeholder="Untitled"]');
    await titleArea.fill('Page C');
    await titleArea.blur();
    await expect(page.locator('aside').getByText('Page C', { exact: true })).toBeVisible();
    await expect(page.locator('[data-testid="backlinks-count"]')).toHaveText('1');

    await openPageFromSidebar(page, HOME);
    await expect(page.locator('[data-testid="wikilink"] [data-testid="wikilink-text"]')).toHaveText(
      'Page C',
    );
    await expect(page.locator('[data-testid="wikilink"]')).toHaveAttribute('data-broken', 'false');
  });

  test('deleting the target leaves a tombstone with repair suggestions instead of vanishing', async ({
    page,
  }) => {
    await openEditor(page);
    await createPage(page, 'Quantum notes');
    await createPage(page, 'Quantum notes archive');
    await openPageFromSidebar(page, HOME);

    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Background: [[Quantum notes');
    const menu = page.locator('[data-testid="wikilink-menu"]');
    await expect(menu.locator('[data-testid="mention-item"]').first()).toContainText(
      'Quantum notes',
    );
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="wikilink"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="wikilink-text"]')).toHaveText('Quantum notes');

    const original = page.locator('aside').getByText('Quantum notes', { exact: true });
    await original.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(page.getByText('Page moved to Trash', { exact: true })).toBeVisible();

    await openPageFromSidebar(page, HOME);
    const link = page.locator('[data-testid="wikilink"]');
    await expect(link).toHaveAttribute('data-broken', 'true');
    await expect(link).toContainText('Quantum notes');
    await expect(link).toContainText('Deleted');

    await link.click();
    const card = page.locator('[data-testid="broken-link-card"]');
    await expect(card).toBeVisible();
    const suggestion = card.locator('[data-testid="broken-link-suggestion"]');
    await expect(suggestion).toContainText('Quantum notes archive');
    await suggestion.click();
    await expect(link).toHaveAttribute('data-broken', 'false');
    await expect(link.locator('[data-testid="wikilink-text"]')).toHaveText('Quantum notes archive');
  });

  test('unlinked mentions are found and turned into links with one click', async ({ page }) => {
    await openEditor(page);
    await createPage(page, 'Surface codes');
    await openPageFromSidebar(page, HOME);

    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Today I compared surface codes with other families.');
    // Allow the debounced save to store the page text for scanning.
    await page.waitForTimeout(1200);

    await openPageFromSidebar(page, 'Surface codes');
    await page.locator('[data-testid="backlinks-toggle"]').click();
    const mention = page.locator('[data-testid="unlinked-mention"]');
    await expect(mention).toHaveCount(1);
    await expect(mention).toContainText(HOME);
    await expect(mention).toContainText('compared surface codes with');

    await mention.locator('[data-testid="unlinked-mention-link"]').click();
    await expect(page.locator('[data-testid="links-message"]')).toContainText('Linked');
    await expect(page.locator('[data-testid="unlinked-mention"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="backlinks-count"]')).toHaveText('1');
    await expect(page.locator('[data-testid="backlink-context"]').first()).toContainText(
      'Today I compared',
    );

    await openPageFromSidebar(page, HOME);
    const link = page.locator('[data-testid="wikilink"]');
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('data-broken', 'false');
    await expect(page.locator('.notebarn-editor .ProseMirror')).toContainText(
      'with other families.',
    );
  });
});

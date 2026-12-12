// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

test.describe('Notebarn Block Editor E2E Acceptance Suite', () => {
  test.beforeEach(async ({ page, context }) => {
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {
      // safe fallback
    }
    page.on('console', (msg) => console.log('BROWSER LOG:', msg.text()));
    page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
    await page.goto('/');
    // Wait for the app shell to be ready
    await expect(page.locator('header[data-tauri-drag-region]')).toBeVisible();
    await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  });

  test('1. Title Enter key focuses editor first block (Keyboard-only flow)', async ({ page }) => {
    const titleArea = page.locator('textarea[placeholder="Untitled"]');
    await expect(titleArea).toBeVisible();

    // Focus title and press Enter
    await titleArea.focus();
    await page.keyboard.press('Enter');

    // Verify focus moved into ProseMirror
    const proseMirror = page.locator('.notebarn-editor .ProseMirror');
    await expect(proseMirror).toBeFocused();
  });

  test('2. Slash menu creates headings, lists, table, and callout via keyboard only', async ({
    page,
  }) => {
    const proseMirror = page.locator('.notebarn-editor .ProseMirror');
    await proseMirror.click();

    // 1. Heading 1 via Slash menu
    await page.keyboard.type('/h1');
    const slashMenu = page.locator('[data-testid="slash-menu"]');
    await expect(slashMenu).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Academic Research Notes');
    await page.keyboard.press('Enter');

    // 2. Bullet list via Slash menu
    await page.keyboard.type('/bullet');
    await expect(slashMenu).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('First key finding');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second key finding');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // Exit list

    // 3. Table via Slash menu
    await page.keyboard.type('/table');
    await expect(slashMenu).toBeVisible();
    await page.keyboard.press('Enter');
    const table = page.locator('.notebarn-editor table');
    await expect(table).toBeVisible();

    // 4. Callout via Slash menu
    // Move below table
    await proseMirror.click();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/callout');
    await expect(slashMenu).toBeVisible();
    await page.keyboard.press('Enter');
    const callout = page.locator('.notebarn-editor .callout-block');
    await expect(callout).toBeVisible();

    // Verify content structure exists
    const h1 = page.locator('.notebarn-editor h1');
    await expect(h1).toHaveText('Academic Research Notes');
  });

  test('3. Page settings: Font, Width, Lock toggle, and Markdown export', async ({ page }) => {
    // 1. Copy Markdown
    const copyMdBtn = page.locator('button[aria-label="Copy Markdown: copy page as Markdown"]');
    await expect(copyMdBtn).toBeVisible();
    await copyMdBtn.click();
    await expect(page.locator('text=Copied')).toBeVisible();

    // 2. Lock page toggle
    const lockBtn = page.locator('button[aria-label="Lock page"]');
    await expect(lockBtn).toBeVisible();
    await lockBtn.click();

    // Verify locked state
    const proseMirror = page.locator('.notebarn-editor .ProseMirror');
    await expect(proseMirror).toHaveAttribute('contenteditable', 'false');

    // Unlock
    const unlockBtn = page.locator('button[aria-label="Unlock page"]');
    await unlockBtn.click();
    await expect(proseMirror).toHaveAttribute('contenteditable', 'true');

    // 3. Options menu: Font & Width
    const settingsBtn = page.locator('button[aria-label="Page settings"]');
    await settingsBtn.click();

    // Select Serif font
    const serifBtn = page.locator('button:has-text("Serif")');
    await serifBtn.click();
    const editorContainer = page.locator('.notebarn-editor');
    await expect(editorContainer).toHaveAttribute('data-font', 'serif');

    // Select Wide width
    const wideBtn = page.locator('button:has-text("Wide")');
    await wideBtn.click();
    await expect(editorContainer).toHaveClass(/max-w-\[1100px\]/);
  });

  test('4. Block hover handle and Alt+Arrow keyboard reordering', async ({ page }) => {
    const proseMirror = page.locator('.notebarn-editor .ProseMirror');
    await proseMirror.click();

    // Type two distinct paragraphs
    await page.keyboard.type('Block Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Block Beta');

    // Hover first paragraph
    const p1 = proseMirror.locator('p').first();
    await p1.hover();

    // Verify block handle (+ and ⋮⋮) appears
    const addBlockBtn = page.locator('button[aria-label="Add block below"]');
    await expect(addBlockBtn).toBeVisible();

    const blockActionsBtn = page.locator('button[aria-label="Block actions"]');
    await expect(blockActionsBtn).toBeVisible();

    // Click block actions to verify Turn into menu
    await blockActionsBtn.click();
    await expect(page.locator('text=Turn into')).toBeVisible();

    // Test Alt+Up reordering: focus Block Beta and press Alt+ArrowUp
    const p2 = proseMirror.locator('p').nth(1);
    await p2.click();
    await page.keyboard.press('Alt+ArrowUp');

    // Verify Block Beta is now first
    const firstP = proseMirror.locator('p').first();
    await expect(firstP).toHaveText('Block Beta');
  });
});

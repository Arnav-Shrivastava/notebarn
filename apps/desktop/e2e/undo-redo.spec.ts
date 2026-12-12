// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { createPage, openEditor, openPageFromSidebar } from './helpers/editor';

// The undo history merges edits made within half a second, so each step below waits a little
// longer than that to count as its own step, as a person pausing between thoughts would.
const PAUSE = 650;

test.describe('Undo and redo', () => {
  test('steps back and forward through separate edits', async ({ page }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('alpha');
    await page.waitForTimeout(PAUSE);
    await page.keyboard.type(' beta');
    await page.waitForTimeout(PAUSE);
    await page.keyboard.type(' gamma');
    await expect(editor).toContainText('alpha beta gamma');

    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toContainText('alpha beta');
    await expect(editor).not.toContainText('gamma');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toContainText('alpha');
    await expect(editor).not.toContainText('beta');

    await page.keyboard.press('ControlOrMeta+y');
    await expect(editor).toContainText('alpha beta');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(editor).toContainText('alpha beta gamma');
  });

  test('a new edit after undoing replaces what was undone', async ({ page }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('first');
    await page.waitForTimeout(PAUSE);
    await page.keyboard.type(' second');
    await page.waitForTimeout(PAUSE);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).not.toContainText('second');
    await page.keyboard.type(' third');
    await page.waitForTimeout(PAUSE);
    // "second" cannot come back: redo has nothing to redo.
    await page.keyboard.press('ControlOrMeta+y');
    await expect(editor).toContainText('first third');
    await expect(editor).not.toContainText('second');
  });

  test('undo brings back a deleted block, and redo deletes it again', async ({ page }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('Intro line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/heading');
    await page.keyboard.press('Enter');
    await page.keyboard.type('A heading');
    await page.waitForTimeout(PAUSE);
    await expect(editor.getByRole('heading', { name: 'A heading' })).toBeVisible();

    // Delete the heading's text and the block with it.
    for (let i = 0; i < 'A heading'.length + 1; i++) await page.keyboard.press('Backspace');
    await page.waitForTimeout(PAUSE);
    await expect(editor.getByRole('heading')).toHaveCount(0);

    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor.getByRole('heading', { name: 'A heading' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+y');
    await expect(editor.getByRole('heading')).toHaveCount(0);
    await expect(editor).toContainText('Intro line');
  });

  test('undo in one page never changes another page', async ({ page }) => {
    await openEditor(page);
    await page.keyboard.type('Text on the welcome page');
    await page.waitForTimeout(PAUSE);

    await createPage(page, 'Second page');
    await page.locator('.notebarn-editor .ProseMirror').click();
    await page.keyboard.type('Text on the second page');
    await page.waitForTimeout(PAUSE);
    // Undo as far as it goes: it can only undo this page's own edits.
    for (let i = 0; i < 6; i++) await page.keyboard.press('ControlOrMeta+z');

    await openPageFromSidebar(page, 'Welcome to Notebarn');
    await expect(page.locator('.notebarn-editor .ProseMirror')).toContainText(
      'Text on the welcome page',
    );
  });

  test('undo history is for the current session: after switching pages it starts fresh, and undoing does not damage the saved text', async ({
    page,
  }) => {
    await openEditor(page);
    await page.keyboard.type('Saved text');
    await page.waitForTimeout(PAUSE);
    await createPage(page, 'Elsewhere');
    await openPageFromSidebar(page, 'Welcome to Notebarn');
    const editor = page.locator('.notebarn-editor .ProseMirror');
    await expect(editor).toContainText('Saved text');
    await editor.click();
    // Nothing was typed since the page was reopened, so there is nothing to undo.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toContainText('Saved text');
  });
});

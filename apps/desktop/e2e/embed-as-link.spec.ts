// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openEditor } from './helpers/editor';

// Stage O1 decision: Notebarn loads nothing from the internet inside a page. The slash menu no
// longer offers "Video / Embed", and an embed saved by an older version shows as a link, never a
// frame, with its address kept so nothing is lost.

test.describe('Embeds', () => {
  test('the slash menu does not offer a video or embed block', async ({ page }) => {
    const editor = await openEditor(page);
    await page.keyboard.type('/embed');
    await expect(page.getByText('Video / Embed')).toHaveCount(0);
    await expect(page.getByText('Embed YouTube, Vimeo, or PDF')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(editor).toBeVisible();
  });

  test('an embed from an older page is a link with its address kept, and no frame loads', async ({
    page,
  }) => {
    const editor = await openEditor(page);
    const address = 'https://www.youtube.com/watch?v=abc123';
    await page.evaluate((src) => {
      const data = new DataTransfer();
      data.setData('text/html', `<div data-type="embed-block" src="${src}"></div>`);
      const target = document.querySelector('.notebarn-editor .ProseMirror');
      target?.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, address);

    const card = editor.getByTestId('embed-as-link');
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: address })).toHaveAttribute('href', address);
    await expect(card.getByText('shown as a link')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
  });
});

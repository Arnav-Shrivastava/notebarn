// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

// The wizard tells the app whether the box holds a file's path or the text itself. The browser
// preview cannot read files, so `tests/import_file_path_tests.rs` proves the reading.

test('a file path is sent as a path and pasted text as text', async ({ page }) => {
  await page.goto('/');
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await page.evaluate(() => {
    const state = window as unknown as {
      __notebarn_ipc: typeof import('../src/lib/ipc').ipc;
      __previews: unknown[][];
    };
    state.__previews = [];
    const real = state.__notebarn_ipc.previewImport.bind(state.__notebarn_ipc);
    state.__notebarn_ipc.previewImport = (format, source, fromFile) => {
      state.__previews.push([format, source, fromFile]);
      return real(format, source, fromFile);
    };
  });
  const sent = () =>
    page.evaluate(() => (window as unknown as { __previews: unknown[] }).__previews);

  const open = async () => {
    await page
      .getByRole('button', { name: /^Import/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('BibTeX', { exact: false }).first().click();
    return dialog;
  };

  // The system's file dialog, answered by the test.
  await page.evaluate(() => {
    (window as unknown as { __notebarnPick: () => string }).__notebarnPick = () =>
      'C:/refs/mine.bib';
  });
  const byPath = await open();
  await byPath.getByRole('button', { name: 'Choose file…' }).click();
  await expect(byPath.getByTestId('import-chosen-path')).toHaveText('C:/refs/mine.bib');
  await byPath.getByRole('button', { name: /Inspect|Preview/ }).click();
  await expect(byPath).toContainText('references found');
  await page.keyboard.press('Escape');

  const pasted = await open();
  await pasted.getByRole('button', { name: 'Paste Text' }).click();
  await pasted.getByPlaceholder(/^Paste your/).fill('@article{a, title={One}}');
  await pasted.getByRole('button', { name: /Inspect|Preview/ }).click();
  await expect(pasted).toContainText('references found');

  expect(await sent()).toEqual([
    ['bibtex', 'C:/refs/mine.bib', true],
    ['bibtex', '@article{a, title={One}}', false],
  ]);
});

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Adding a PDF from the add dialog. These run against the in-browser library; the Rust tests in
// src-tauri/tests/pdf_import_tests.rs cover the file being copied into a real library.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_PDF = path.resolve(__dirname, '../public/fixtures/doc-rotated-multicolumn.pdf');

async function openPdfTab(page: Page) {
  await page.goto('/');
  await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue('Welcome to Notebarn');
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  await expect(
    page.locator('[role="grid"][aria-label="Library references database"]'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByRole('heading', { name: 'Add to library' })).toBeVisible();
  await page.getByRole('tab', { name: 'PDF File' }).click();
}

const NOT_A_PDF = 'This file is not a PDF. Choose a file that opens in a PDF reader.';

const grid = (page: Page) => page.locator('[role="grid"]');

test.describe('Adding a PDF', () => {
  test('a chosen PDF is added with the file attached', async ({ page }) => {
    await openPdfTab(page);
    await page.locator('#pdf-file-input').setInputFiles(SAMPLE_PDF);

    const title = page.getByPlaceholder('Title of the paper');
    await expect(title).toHaveValue('doc-rotated-multicolumn');
    await title.fill('Rotated columns study');
    await page.getByRole('button', { name: 'Add PDF' }).click();

    await expect(page.getByText('PDF added to library', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add to library' })).toBeHidden();

    const row = page.locator('[role="row"]').filter({ hasText: 'Rotated columns study' });
    await expect(row).toHaveCount(1);
    await row.hover();
    await row.getByRole('button', { name: /^Open / }).click();
    const detail = page.locator('[aria-label="Item detail"]');
    await expect(detail.getByText('Attachments (1)')).toBeVisible();
    await expect(detail.getByText('doc-rotated-multicolumn.pdf')).toBeVisible();
  });

  test('a dropped PDF is chosen like a selected one', async ({ page }) => {
    await openPdfTab(page);
    const bytes = [...readFileSync(SAMPLE_PDF)];
    const dataTransfer = await page.evaluateHandle((data) => {
      const dt = new DataTransfer();
      dt.items.add(
        new File([new Uint8Array(data)], 'dropped paper.pdf', { type: 'application/pdf' }),
      );
      return dt;
    }, bytes);
    const dropZone = page.getByRole('button', { name: /Click to choose a PDF, or drop one here/ });
    await dropZone.dispatchEvent('dragover', { dataTransfer });
    await dropZone.dispatchEvent('drop', { dataTransfer });

    await expect(page.getByPlaceholder('Title of the paper')).toHaveValue('dropped paper');
    await page.getByRole('button', { name: 'Add PDF' }).click();
    await expect(grid(page).getByText('dropped paper')).toBeVisible();
  });

  test('a file that is not a PDF is refused before anything is added', async ({ page }) => {
    await openPdfTab(page);
    await page.locator('#pdf-file-input').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('plain notes'),
    });

    await expect(page.getByText(NOT_A_PDF, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add PDF' })).toBeDisabled();
  });

  test('a renamed file that is not really a PDF adds nothing', async ({ page }) => {
    await openPdfTab(page);
    await page.locator('#pdf-file-input').setInputFiles({
      name: 'fake paper.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('this is not a PDF'),
    });
    await page.getByRole('button', { name: 'Add PDF' }).click();

    await expect(page.getByText('Could not add the PDF', { exact: true })).toBeVisible();
    await expect(page.getByText(NOT_A_PDF, { exact: true })).toBeVisible();
    // The dialog stays open with the file, and no item was created.
    await expect(page.getByRole('heading', { name: 'Add to library' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(grid(page).getByText('fake paper')).toHaveCount(0);
  });
});

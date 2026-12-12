// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The guide pictures that are not part of the tour: the other screens of the library, Settings, the
// worked examples. They run in the sample workspace after the tour, in the order that keeps the
// pictures true to the text: nothing is imported before the screens that show the library as it
// starts, and the papers of the sample file are in place before the writing example.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const SAMPLE_FILE = path.join(root, 'apps', 'landing', 'samples', 'sample-library.bib');

/**
 * @param {object} ctx
 * @param {import('playwright').Page} ctx.page
 * @param {(name: string) => Promise<void>} ctx.capture takes the picture of what is on screen now
 * @param {(work: () => Promise<void>) => Promise<void>} ctx.quiet hides the tour card while it runs
 * @param {(name: string) => boolean} ctx.wanted whether a picture was asked for
 * @param {(ms: number) => Promise<void>} ctx.sleep
 */
export async function captureExtras({ page, capture, quiet, wanted, sleep }) {
  const sidebar = (name) => page.getByRole('button', { name, exact: true }).first();
  const goLibrary = async () => {
    await page.getByText('Library', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Import', exact: true }).waitFor();
    await sleep(500);
  };
  const settingsTab = async (name) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await dialog.getByText(name, { exact: true }).first().click();
    await sleep(700);
    return dialog;
  };
  const closeDialog = async () => {
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' }).catch(() => {});
    await sleep(300);
  };
  const shot = async (name, before) => {
    if (!wanted(name)) return false;
    await quiet(async () => {
      if (before) await before();
      await capture(name);
    });
    return true;
  };

  await goLibrary();
  await shot('library-overview');

  // Settings screens.
  for (const [name, tab] of [
    ['settings-online', 'Online lookups'],
    ['settings-storage', 'Library & Storage'],
    ['settings-about', 'About'],
  ]) {
    if (!wanted(name)) continue;
    await settingsTab(tab);
    await quiet(() => capture(name));
    await closeDialog();
  }

  // The Feed.
  if (wanted('feed-view')) {
    await page.getByText('Feed', { exact: true }).first().click();
    await page.getByRole('heading', { name: 'Feed' }).waitFor();
    await sleep(500);
    await quiet(() => capture('feed-view'));
  }

  // A database.
  if (wanted('writing-database')) {
    await page.getByText('Projects', { exact: true }).first().click();
    await sleep(900);
    await quiet(() => capture('writing-database'));
  }

  // Worked example 1: import the sample library.
  const zotero = [
    'zotero-library',
    'zotero-wizard-format',
    'zotero-wizard-paste',
    'zotero-wizard-summary',
    'zotero-wizard-done',
    'zotero-library-after',
  ];
  const needsImport = zotero.some(wanted) || wanted('explore-tab') || wanted('review-new-page');
  if (needsImport) {
    await goLibrary();
    const importButton = page.getByRole('button', { name: 'Import', exact: true });
    await shot('zotero-library');
    await importButton.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Import Into Library' }).waitFor();
    await sleep(500);
    await quiet(() => capture('zotero-wizard-format'));
    await dialog.getByRole('button', { name: /^BibTeX/ }).click();
    await dialog.getByRole('button', { name: 'Paste Text' }).click();
    const box = dialog.getByPlaceholder(/Paste your BibTeX/);
    await box.fill(fs.readFileSync(SAMPLE_FILE, 'utf8'));
    await sleep(500);
    await quiet(() => capture('zotero-wizard-paste'));
    await dialog.getByRole('button', { name: 'Inspect & Preview' }).click();
    await dialog.getByText(/references found/).waitFor();
    await sleep(500);
    await quiet(() => capture('zotero-wizard-summary'));
    await dialog.getByRole('button', { name: 'Start Import' }).click();
    await dialog.getByText('Import Complete').waitFor({ timeout: 30000 });
    await sleep(500);
    await quiet(() => capture('zotero-wizard-done'));
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await sleep(800);
    await quiet(() => capture('zotero-library-after'));
  }

  // Explore a paper.
  if (wanted('explore-tab')) {
    await page.getByText('Sleep and memory consolidation', { exact: false }).first().hover();
    await page.getByRole('button', { name: /^Open Sleep and memory consolidation/ }).click();
    await page.locator('#item-tab-explore').click();
    await sleep(900);
    await quiet(() => capture('explore-tab'));
    await page.keyboard.press('Escape');
  }

  // Worked example 2: the writing screens.
  const writing = ['review-new-page', 'review-slash-menu', 'review-citation-picker', 'review-style-picker', 'review-manuscript'];
  if (writing.some(wanted)) {
    await page.getByRole('button', { name: 'Add a page' }).first().click();
    const title = page.locator('textarea[placeholder="Untitled"]');
    await title.waitFor();
    await title.fill('Sleep and memory: a short review');
    await sleep(500);
    await quiet(() => capture('review-new-page'));
    await title.press('Enter');
    await page.keyboard.type('Sleep seems to help memory');
    await page.keyboard.type(' /citation');
    await sleep(600);
    await quiet(() => capture('review-slash-menu'));
    await page.keyboard.press('Enter');
    await sleep(700);
    await quiet(() => capture('review-citation-picker'));
    await page.getByText(/Sleep and memory(:| consolidation)/).last().click();
    await sleep(600);
    await page.keyboard.type(' Short naps seem to help too.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/bib');
    await sleep(400);
    await page.keyboard.press('Enter');
    await sleep(900);
    if (wanted('review-style-picker')) {
      await settingsTab('Library & Storage');
      await page.getByTestId('citation-style-settings').scrollIntoViewIfNeeded();
      await sleep(600);
      await quiet(() => capture('review-style-picker'));
      await closeDialog();
    }
    if (wanted('review-manuscript')) {
      await page.getByRole('button', { name: 'Page settings' }).first().click();
      await page.getByTestId('page-manuscript').click();
      await page.getByRole('heading', { name: 'Manuscript' }).waitFor();
      await page.getByRole('button', { name: 'Export to Word' }).scrollIntoViewIfNeeded();
      await sleep(900);
      await quiet(() => capture('review-manuscript'));
      await page.keyboard.press('Escape');
    }
  }

  // Worked example 3: backups and the Trash.
  if (wanted('backup-confirm')) {
    const dialog = await settingsTab('Backups');
    await dialog.getByRole('button', { name: /^Restore the backup from/ }).first().click();
    await sleep(700);
    await quiet(() => capture('backup-confirm'));
    await closeDialog();
    await page.keyboard.press('Escape');
  }
  if (wanted('trash-view')) {
    await page.getByText('Welcome to N', { exact: false }).first().click();
    await page.getByRole('button', { name: 'More actions' }).first().click();
    await page.getByText('Move to Trash', { exact: true }).click();
    await sleep(500);
    await page.getByText('Trash', { exact: true }).last().click();
    await sleep(900);
    await quiet(() => capture('trash-view'));
  }
}

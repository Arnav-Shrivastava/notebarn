// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 7.1: Settings, Online lookups against the browser mock. The host list is the registry's
// own, so the page cannot name fewer hosts than the app can call.

async function openTab(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Online lookups', exact: true }).click();
  await expect(dialog.getByTestId('online-lookups')).toBeVisible();
  return dialog;
}

test.describe('Settings, Online lookups', () => {
  test('lists every host with what is sent and a switch for each lookup service', async ({
    page,
  }) => {
    await openApp(page);
    const dialog = await openTab(page);
    for (const id of [
      'crossref',
      'openalex',
      'pubmed',
      'arxiv',
      'doi',
      'unpaywall',
      'openlibrary',
      'googlebooks',
      'open_access_pdf',
      'connector_pdf',
      'openai',
    ]) {
      const host = dialog.getByTestId(`online-host-${id}`);
      await expect(host).toBeVisible();
      await expect(host).toContainText('What is sent');
    }
    await expect(dialog.getByTestId('online-host-crossref')).toContainText(
      "The DOI, or the title and first author's surname, and your email if you entered one.",
    );
    await expect(dialog.getByTestId('online-host-crossref')).toContainText('read on 2026-12-04');
    await expect(dialog.getByTestId('online-host-openai')).toContainText('Settings, AI');
    // Notebarn runs no server for the app, so there is no Notebarn host to list.
    await expect(dialog.getByTestId('online-host-notebarn_api')).toHaveCount(0);
    await expect(dialog.getByText('Thank you to arXiv')).toBeVisible();
    await expect(dialog.getByText('National Library of Medicine')).toBeVisible();
  });

  test('a service can be switched off and stays off', async ({ page }) => {
    await openApp(page);
    let dialog = await openTab(page);
    const toggle = dialog.getByTestId('online-switch-pubmed');
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.keyboard.press('Escape');
    dialog = await openTab(page);
    await expect(dialog.getByTestId('online-switch-pubmed')).not.toBeChecked();
  });

  test('the contact email is empty by default and can be saved and removed', async ({ page }) => {
    await openApp(page);
    const dialog = await openTab(page);
    const email = dialog.getByTestId('online-email');
    await expect(email).toHaveValue('');
    await expect(dialog.getByText('Leave it empty to stay anonymous')).toBeVisible();
    await email.fill('me@example.org');
    await dialog.getByTestId('online-email-save').click();
    await expect(dialog.getByTestId('online-note')).toHaveText('Email saved.');
    await email.fill('');
    await dialog.getByTestId('online-email-save').click();
    await expect(dialog.getByTestId('online-note')).toContainText('Nothing is sent');
  });

  test('the OpenAlex key is saved, never shown again, and deleted', async ({ page }) => {
    await openApp(page);
    const dialog = await openTab(page);
    await expect(dialog.getByTestId('online-key-state')).toHaveText('No key is saved.');
    await dialog.getByTestId('online-key-input').fill('abcd1234efgh5678');
    await dialog.getByTestId('online-key-save').click();
    await expect(dialog.getByTestId('online-key-state')).toHaveText('A key is saved.');
    await expect(dialog.getByTestId('online-key-input')).toHaveValue('');
    await expect(page.getByText('abcd1234efgh5678')).toHaveCount(0);
    await dialog.getByTestId('online-key-delete').click();
    await expect(dialog.getByTestId('online-key-state')).toHaveText('No key is saved.');
  });

  test("today's OpenAlex allowance is shown, the AI tab links here, and axe is clean", async ({
    page,
  }) => {
    await openApp(page);
    const dialog = await openTab(page);
    await expect(dialog.getByTestId('online-budget')).toContainText('% of today');
    await expect(dialog.getByText('No automatic check is turned on')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    await dialog.getByRole('tab', { name: 'AI', exact: true }).click();
    await dialog.getByTestId('ai-open-online-lookups').click();
    await expect(dialog.getByTestId('online-lookups')).toBeVisible();
  });
});

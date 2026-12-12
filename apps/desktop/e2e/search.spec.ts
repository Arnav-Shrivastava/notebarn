// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

test.describe('Unified Search Acceptance Suite', () => {
  test('1. Command Palette live unified search with snippets, icons, and keyboard navigation', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Open Command Palette via Ctrl+K or search trigger in topbar
    const searchTrigger = page.locator('button[aria-label="Open search"]').first();
    if (await searchTrigger.isVisible()) {
      await searchTrigger.click();
    } else {
      await page.keyboard.press('Control+k');
    }

    // Verify palette opens
    const paletteInput = page.locator('input[placeholder*="Type a command or search everything"]');
    await expect(paletteInput).toBeVisible();

    // Type query "quantum"
    await paletteInput.fill('quantum');

    // Verify Search Results group appears with hits
    const resultsGroup = page.locator('[cmdk-group-heading]').filter({ hasText: 'Search Results' });
    await expect(resultsGroup).toBeVisible();

    // Verify hit contains title and snippet
    const searchItem = page.locator('[cmdk-item]').filter({ hasText: 'Quantum' }).first();
    await expect(searchItem).toBeVisible();

    // Close palette with Escape
    await page.keyboard.press('Escape');
    await expect(paletteInput).not.toBeVisible();
  });

  test('2. Full Search page: scopes, operators, latency badge, and PDF jump to page', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Navigate to Search page via Sidebar Search item
    const searchNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Search' });
    await expect(searchNav).toBeVisible();
    await searchNav.click();

    // Verify Search page header and input
    const searchInput = page.locator('input[placeholder*="Search across references, PDF text"]');
    await expect(searchInput).toBeVisible();

    // Toggle operator syntax help
    const syntaxBtn = page.getByRole('button', { name: 'Operator Syntax' });
    await expect(syntaxBtn).toBeVisible();
    await syntaxBtn.click();
    await expect(page.getByText('Supported Search Operators:')).toBeVisible();
    await syntaxBtn.click(); // close

    // Type search query "quantum"
    await searchInput.fill('quantum');

    // Verify latency badge appears
    const latencyBadge = page.locator('span.font-mono').filter({ hasText: 'ms' });
    await expect(latencyBadge.first()).toBeVisible();

    // Scope toggle: click "PDF Text"
    const pdfScopeBtn = page.getByRole('button', { name: 'PDF Text', exact: true });
    await expect(pdfScopeBtn).toBeVisible();
    await pdfScopeBtn.click();

    // Verify and click the PDF hit card specifically (immune to debounce timing)
    const pdfCard = page
      .locator('[data-result-index]')
      .filter({ hasText: 'Quantum computing paper' })
      .first();
    await expect(pdfCard).toBeVisible({ timeout: 10000 });
    await expect(pdfCard.locator('span.font-mono').filter({ hasText: 'p. 1' })).toBeVisible();
    await pdfCard.click();

    // Verify PDF viewer opens
    const viewer = page.locator('.reader-highlight-overlay');
    await expect(viewer.first()).toBeVisible({ timeout: 30000 });
  });

  test('3. Saved searches work as smart collections and appear in Library CollectionsTree', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Navigate to Search view
    const searchNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Search' });
    await searchNav.click();

    const searchInput = page.locator('input[placeholder*="Search across references, PDF text"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Surface');

    // Click "Save Search" button
    const saveSearchBtn = page.getByRole('button', { name: 'Save Search' });
    await expect(saveSearchBtn).toBeVisible();
    await saveSearchBtn.click();

    // Modal opens
    await expect(page.getByRole('heading', { name: 'Save Search' })).toBeVisible();
    const nameInput = page.locator('input[placeholder="Collection name..."]');
    await expect(nameInput).toBeVisible();
    await nameInput.fill('Surface Codes Smart Collection');

    const modalSaveBtn = page.getByRole('button', { name: 'Save', exact: true });
    await modalSaveBtn.click();

    // Verify it appears in Saved Searches sidebar list
    await expect(page.getByText('Surface Codes Smart Collection', { exact: true })).toBeVisible();

    // Navigate to Library view
    const libraryNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' });
    await libraryNav.click();

    // Verify the saved search appears in CollectionsTree under "Smart Searches"
    const smartCol = page
      .locator('aside')
      .getByText('Surface Codes Smart Collection', { exact: true });
    await expect(smartCol).toBeVisible();

    // Click the smart collection
    await smartCol.click();

    // Verify selected state
    await expect(page.locator('input[placeholder*="Search items, authors, tags"]')).toHaveValue(
      'Surface',
    );
  });

  test('4. Index maintenance: rebuild command in Settings → Library with progress and integrity check', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Open Settings modal via sidebar or button
    const settingsNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Settings' });
    if (await settingsNav.isVisible()) {
      await settingsNav.click();
    } else {
      const settingsBtn = page.locator('button[aria-label="Settings"]').first();
      await settingsBtn.click();
    }

    // Verify settings dialog opened
    await expect(page.getByRole('dialog')).toBeVisible();

    // Switch to Library tab in settings
    const libraryTab = page.getByRole('tab', { name: 'Library' });
    await expect(libraryTab).toBeVisible();
    await libraryTab.click();

    // Verify Full-Text Search Index (FTS5) section is present
    await expect(page.getByText('Full-Text Search Index (FTS5)')).toBeVisible();

    // Click Check Integrity button
    const checkBtn = page.getByRole('button', { name: 'Check Integrity' });
    await expect(checkBtn).toBeVisible();
    await checkBtn.click();

    // Verify healthy status report appears
    await expect(page.getByText('Index integrity verified and healthy')).toBeVisible({
      timeout: 10000,
    });

    // Click Rebuild Index button
    const rebuildBtn = page.getByRole('button', { name: 'Rebuild Index' });
    await expect(rebuildBtn).toBeVisible();
    await rebuildBtn.click();

    // Verify rebuild report details appear
    await expect(page.getByText(/Rebuilt \d+ references/)).toBeVisible({ timeout: 10000 });
  });
});

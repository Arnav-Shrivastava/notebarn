// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page } from '@playwright/test';

/** Opens the app in the browser mock environment and focuses the first page's editor. */
export async function openEditor(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('BROWSER CONSOLE ERROR:', msg.text());
  });
  await page.goto('/');
  await expect(page.locator('header[data-tauri-drag-region]')).toBeVisible();
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible();
  const editor = page.locator('.notebarn-editor .ProseMirror');
  await expect(editor).toBeVisible();
  await editor.click();
  return editor;
}

/**
 * The dev server compiles lazy chunks on first request, which can take many seconds on a cold
 * start. Loading a lazy renderer up front keeps assertions about rendering deterministic.
 */
export async function warmKatex(page: Page) {
  await page.evaluate(async () => {
    const mod = await import('/src/components/editor/research/katexRender.ts');
    await mod.loadKatex();
  });
}

export async function warmMermaid(page: Page) {
  await page.evaluate(async () => {
    const mod = await import('/src/components/editor/research/MermaidBlock.tsx');
    await mod.loadMermaid();
  });
}

/** Creates a page from the sidebar, gives it a title, and leaves it open. */
export async function createPage(page: Page, title: string) {
  await page.locator('button[aria-label="Add a page"]').click();
  await expect(page.getByText('Page created', { exact: true }).last()).toBeVisible();
  const titleArea = page.locator('textarea[placeholder="Untitled"]');
  await titleArea.fill(title);
  await titleArea.blur();
  await expect(page.locator('aside').getByText(title, { exact: true })).toBeVisible();
}

/** Opens a page from the sidebar by its title. */
export async function openPageFromSidebar(page: Page, title: string) {
  await page.locator('aside').getByText(title, { exact: true }).first().click();
  await expect(page.locator('textarea[placeholder="Untitled"]')).toHaveValue(title);
  await expect(page.locator('.notebarn-editor .ProseMirror')).toBeVisible();
}

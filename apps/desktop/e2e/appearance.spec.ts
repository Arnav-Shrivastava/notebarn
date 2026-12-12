// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { openApp } from './helpers/database';
import { openEditor } from './helpers/editor';

test.describe('Appearance regressions', () => {
  test('the sidebar shows icons for built-in databases, not their names', async ({ page }) => {
    await openApp(page);
    const databases = page.locator('[data-testid="sidebar-databases"]');
    await expect(databases.getByText('Tasks', { exact: true })).toBeVisible();
    const text = (await databases.textContent()) ?? '';
    expect(text).not.toContain('folder-kanban');
    expect(text).not.toContain('check-square');
    expect(text).not.toContain('book-open');
  });

  test('every Settings tab fits inside the dialog', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const box = await dialog.boundingBox();
    if (!box) throw new Error('no dialog');
    for (const tab of await dialog.getByRole('tab').all()) {
      const t = await tab.boundingBox();
      if (!t) throw new Error('tab not laid out');
      expect(t.x).toBeGreaterThanOrEqual(box.x);
      expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width);
    }
  });

  test.describe('dark mode', () => {
    test.use({ colorScheme: 'dark' });
    test('page text is light on the dark page, not dark on dark', async ({ page }) => {
      const editor = await openEditor(page);
      await page.keyboard.type('Readable text');
      const [text, background] = await editor.evaluate((el) => {
        const lum = (css: string) => {
          const m = css.match(/\d+(\.\d+)?/g)?.map(Number) ?? [0, 0, 0];
          return (0.2126 * (m[0] ?? 0) + 0.7152 * (m[1] ?? 0) + 0.0722 * (m[2] ?? 0)) / 255;
        };
        const p = el.querySelector('p') as HTMLElement;
        return [
          lum(getComputedStyle(p).color),
          lum(getComputedStyle(document.body).backgroundColor),
        ];
      });
      expect(text).toBeGreaterThan(0.6);
      expect(background).toBeLessThan(0.3);
    });
  });
});

test('popovers such as the graph hover card have an opaque background', async ({ page }) => {
  await openApp(page);
  await page.locator('aside').getByText('Graph', { exact: true }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  const background = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.className = 'bg-surface';
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(background).not.toBe('rgba(0, 0, 0, 0)');
});

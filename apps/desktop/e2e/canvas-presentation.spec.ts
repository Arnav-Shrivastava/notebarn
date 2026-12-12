// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  card,
  type Ipc,
  live,
  openCanvasWith,
  selectionOf,
  storedItems,
  surface,
  viewportOf,
} from './helpers/canvas';
import { openApp } from './helpers/database';

/** Prompt 4.8: sections as slides, with the keyboard alone, and the view put back on exit. */

const section = (n: number, over: Record<string, unknown> = {}) => ({
  id: `sec-${n}`,
  itemType: 'section',
  x: (n % 5) * 700,
  y: Math.floor(n / 5) * 500,
  width: 600,
  height: 400,
  content: `Section ${n + 1}`,
  ...over,
});

const member = (n: number, text = `Card ${n + 1}`) => ({
  ...card((n % 5) * 700 + 30, Math.floor(n / 5) * 500 + 70, text),
  id: `card-${n}`,
  parentItemId: `sec-${n}`,
});

const tenSections = () => Array.from({ length: 10 }, (_, n) => [section(n), member(n)]).flat();

async function startFromKeyboard(page: Page) {
  await surface(page).focus();
  await page.keyboard.press('Shift+P');
  await expect(page.getByTestId('presentation-dialog')).toBeVisible();
  // Start has focus.
  await expect(page.getByTestId('presentation-start')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('canvas-presentation')).toBeVisible();
}

const counter = (page: Page) => page.getByTestId('presentation-counter');

test.describe('Presentation mode', () => {
  test('ten sections are presented start to end with the keyboard alone, and Escape puts the view back', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, tenSections(), {
      name: 'Ten slides',
      view: { x: 40, y: 120, zoom: 0.5 },
    });
    // Select a card first: the selection must come back too.
    await page.locator('[data-item-id="card-0"]').click({ position: { x: 20, y: 20 } });
    await expect.poll(() => selectionOf(page)).toEqual(['card-0']);
    const before = await viewportOf(page);
    const savedBefore = await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return ((await ipc.getCanvas(id)) as { viewport: string }).viewport;
    }, canvasId);

    await startFromKeyboard(page);
    await expect(counter(page)).toHaveText('Slide 1 of 10: Section 1');
    // The chrome is hidden and focus is inside the presentation.
    await expect(page.getByTestId('canvas-toolbar')).toBeHidden();
    await expect(page.getByTestId('canvas-tools')).toBeHidden();
    await expect(page.getByTestId('canvas-presentation')).toBeFocused();
    await expect(live(page)).toContainText('Slide 1 of 10: Section 1.');

    for (let n = 2; n <= 10; n++) {
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toHaveText(`Slide ${n} of 10: Section ${n}`);
      await expect(live(page)).toContainText(`Slide ${n} of 10: Section ${n}.`);
      // The slide fits its section on screen.
      await expect
        .poll(async () => {
          const v = await viewportOf(page);
          const box = await surface(page).boundingBox();
          const sx = ((n - 1) % 5) * 700;
          const sy = Math.floor((n - 1) / 5) * 500;
          return (
            v.x + sx * v.zoom >= -1 &&
            v.y + sy * v.zoom >= -1 &&
            v.x + (sx + 600) * v.zoom <= (box?.width ?? 0) + 1 &&
            v.y + (sy + 400) * v.zoom <= (box?.height ?? 0) + 1
          );
        })
        .toBe(true);
    }
    // The last slide stays the last.
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toHaveText('Slide 10 of 10: Section 10');
    await expect(page.getByTestId('presentation-progress')).toHaveAttribute('aria-valuenow', '10');
    await page.keyboard.press('Home');
    await expect(counter(page)).toHaveText('Slide 1 of 10: Section 1');
    await page.keyboard.press('End');
    await expect(counter(page)).toHaveText('Slide 10 of 10: Section 10');
    await page.keyboard.press('PageUp');
    await expect(counter(page)).toHaveText('Slide 9 of 10: Section 9');
    await page.keyboard.press('PageDown');
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');
    await expect(counter(page)).toHaveText('Slide 2 of 10: Section 2');
    await page.keyboard.press('ArrowLeft');
    await expect(counter(page)).toHaveText('Slide 1 of 10: Section 1');

    // Escape: the view, the selection and the focus come back; the stored view never changed.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('canvas-presentation')).toBeHidden();
    await expect(page.getByTestId('canvas-toolbar')).toBeVisible();
    await expect(surface(page)).toBeFocused();
    await expect.poll(() => viewportOf(page)).toEqual(before);
    await expect.poll(() => selectionOf(page)).toEqual(['card-0']);
    await page.waitForTimeout(700);
    const savedAfter = await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return ((await ipc.getCanvas(id)) as { viewport: string }).viewport;
    }, canvasId);
    expect(JSON.parse(savedAfter)).toEqual(JSON.parse(savedBefore));
  });

  test('the order can be changed and is saved; edge clicks and buttons move between slides', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, tenSections().slice(0, 6), {
      name: 'Order slides',
      view: { x: 40, y: 120, zoom: 0.5 },
    });
    await surface(page).focus();
    await page.keyboard.press('Shift+P');
    const order = page.getByTestId('presentation-order');
    await expect(order.locator('li')).toHaveCount(3);
    await order.locator('li').first().getByTestId('presentation-move-down').click();
    await expect(order.locator('li').first()).toContainText('Section 2');
    await page.getByTestId('presentation-start').click();
    await expect(counter(page)).toHaveText('Slide 1 of 3: Section 2');
    const saved = await page.evaluate(async (id) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return ((await ipc.getCanvas(id)) as { settings: string }).settings;
    }, canvasId);
    expect(JSON.parse(saved).presentation).toEqual(['sec-1', 'sec-0', 'sec-2']);
    await page.getByTestId('presentation-edge-next').click();
    await expect(counter(page)).toHaveText('Slide 2 of 3: Section 1');
    await page.getByTestId('presentation-edge-prev').click();
    await expect(counter(page)).toHaveText('Slide 1 of 3: Section 2');
    await page.getByTestId('presentation-next').click();
    await expect(counter(page)).toHaveText('Slide 2 of 3: Section 1');
    await page.getByTestId('presentation-exit').click();
    await expect(page.getByTestId('canvas-presentation')).toBeHidden();
    // The saved order is offered next time.
    await surface(page).focus();
    await page.keyboard.press('Shift+P');
    await expect(page.getByTestId('presentation-order').locator('li').first()).toContainText(
      'Section 2',
    );
  });

  test('a collapsed section is shown open for its slide and collapsed again after it', async ({
    page,
  }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(
      page,
      [
        section(0),
        member(0),
        section(1, { style: '{"collapsed":true}' }),
        member(1, 'Hidden until its slide'),
        section(2),
        member(2),
      ],
      { name: 'Collapsed slide', view: { x: 40, y: 120, zoom: 0.4 } },
    );
    const collapsed = async () =>
      JSON.parse((await storedItems(page, canvasId)).find((i) => i.id === 'sec-1')?.style ?? '{}')
        .collapsed;
    await expect(page.locator('[data-item-id="card-1"]')).toHaveCount(0);
    await startFromKeyboard(page);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toHaveText('Slide 2 of 3: Section 2');
    await expect(page.locator('[data-item-id="card-1"]')).toHaveCount(1);
    expect(await collapsed()).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-item-id="card-1"]')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('[data-item-id="card-1"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-item-id="card-1"]')).toHaveCount(0);
    expect(await collapsed()).toBe(true);
  });

  test('nothing can be edited during a presentation', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, tenSections().slice(0, 4), {
      name: 'Read only',
      view: { x: 40, y: 120, zoom: 0.5 },
    });
    const before = JSON.stringify(await storedItems(page, canvasId));
    await startFromKeyboard(page);
    const at = await surface(page).boundingBox();
    if (!at) throw new Error('no canvas');
    await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
    for (const key of ['n', 'Delete', 'Control+a', 'Control+z', 'Control+d', 'Shift+E']) {
      await page.keyboard.press(key);
    }
    await page.waitForTimeout(300);
    expect(JSON.stringify(await storedItems(page, canvasId))).toBe(before);
    await expect(page.getByTestId('canvas-card-editor')).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('a canvas with no sections says so and offers to make one', async ({ page }) => {
    await openApp(page);
    const { canvasId } = await openCanvasWith(page, [card(0, 0, 'Loose')], { name: 'No sections' });
    await surface(page).focus();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Canvas: present section by section');
    await page
      .getByRole('option', { name: 'Canvas: present section by section', exact: true })
      .click();
    const dialog = page.getByTestId('presentation-dialog');
    await expect(dialog).toContainText('no sections');
    await dialog.getByTestId('presentation-add-section').click();
    await expect
      .poll(
        async () =>
          (await storedItems(page, canvasId)).filter((i) => i.itemType === 'section').length,
      )
      .toBe(1);
  });

  test('reduced motion cuts straight to the slide', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await openCanvasWith(page, tenSections().slice(0, 6), {
      name: 'Reduced motion',
      view: { x: 40, y: 120, zoom: 0.5 },
    });
    await startFromKeyboard(page);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toHaveText('Slide 2 of 3: Section 2');
    const first = await viewportOf(page);
    await page.waitForTimeout(500);
    // It was already where it ends up: nothing moved after the first frame.
    expect(await viewportOf(page)).toEqual(first);
  });

  test('the dialog and a running presentation pass axe, light and dark', async ({ page }) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await openApp(page);
      await openCanvasWith(page, tenSections().slice(0, 4), {
        name: `Axe ${scheme}`,
        view: { x: 40, y: 120, zoom: 0.5 },
      });
      await surface(page).focus();
      await page.keyboard.press('Shift+P');
      const scan = async (within: string) => {
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .include(within)
          .analyze();
        expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      };
      await scan('[data-testid="presentation-dialog"]');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('canvas-presentation')).toBeVisible();
      await scan('[data-testid="canvas-presentation"]');
    }
  });
});

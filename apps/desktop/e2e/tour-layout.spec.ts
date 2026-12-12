// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

// The window sizes a person meets: a large screen, and the same screen at 125% and 150% scaling
// (a window of 1440x900 at 150% is 960x600 CSS pixels), then a small window.
const SIZES = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '125% scaling', width: 1152, height: 720 },
  { name: '150% scaling', width: 960, height: 600 },
  { name: 'small window', width: 800, height: 560 },
];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + 1 &&
  Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 1;

async function startTourAt(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  await page.getByTestId('welcome-dialog').getByRole('button', { name: 'Start empty' }).click();
  await page.getByTestId('tour-offer').getByRole('button', { name: 'Start the tour' }).click();
  await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
}

test.describe('The tour card never covers the control it describes', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const size of SIZES) {
    test(`${size.name}`, async ({ page }) => {
      test.setTimeout(120000);
      await page.setViewportSize({ width: size.width, height: size.height });
      await startTourAt(page);
      const card = page.getByTestId('tour-card');
      const seenRings: string[] = [];
      for (let step = 0; step < 8; step += 1) {
        const id = (await card.getAttribute('data-step')) ?? '';
        // Let the card settle next to its control.
        await page.waitForTimeout(400);
        const cardBox = (await card.boundingBox()) as Box;
        // It stays inside the window, so its buttons can always be reached.
        expect(cardBox.x, `${id} left edge`).toBeGreaterThanOrEqual(0);
        expect(cardBox.y, `${id} top edge`).toBeGreaterThanOrEqual(0);
        expect(cardBox.x + cardBox.width, `${id} right edge`).toBeLessThanOrEqual(size.width + 1);
        expect(cardBox.y + cardBox.height, `${id} bottom edge`).toBeLessThanOrEqual(
          size.height + 1,
        );
        const ring = page.getByTestId('tour-spotlight');
        if ((await ring.count()) > 0) {
          const ringBox = (await ring.boundingBox()) as Box;
          seenRings.push(id);
          expect(overlaps(cardBox, ringBox), `${id}: the card covers the highlighted control`).toBe(
            false,
          );
        }
        if (step < 7) await page.getByTestId('tour-skip-step').click();
      }
      // The highlight was there for most of the steps at every size.
      expect(seenRings.length).toBeGreaterThanOrEqual(4);
    });
  }
});

test.describe('The tour respects reduced motion', () => {
  test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: 'reduce' });

  test('nothing on the tour moves or fades when it is asked not to', async ({ page }) => {
    await startTourAt(page);
    const longest = () =>
      page.evaluate(() => {
        const mine = [
          ...document.querySelectorAll('[data-tour-card], [data-testid="tour-spotlight"]'),
        ];
        return Math.max(
          0,
          ...document
            .getAnimations()
            .filter((a) => mine.some((el) => (a.effect as KeyframeEffect | null)?.target === el))
            .map((a) => Number(a.effect?.getTiming().duration) || 0),
          ...mine.map((el) => {
            const style = getComputedStyle(el);
            return Math.max(
              ...style.transitionDuration.split(',').map((v) => Number.parseFloat(v) * 1000 || 0),
              ...style.animationDuration.split(',').map((v) => Number.parseFloat(v) * 1000 || 0),
            );
          }),
        );
      });
    expect(await longest()).toBeLessThanOrEqual(1);
    await page.getByTestId('tour-skip-step').click();
    expect(await longest()).toBeLessThanOrEqual(1);
  });
});

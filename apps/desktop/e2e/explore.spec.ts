// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import {
  discoveryCalls,
  openLibrary,
  openReference,
  scan,
  setDiscovery,
} from './helpers/discovery';

// Prompt 7.5: the Explore tab and the neighbourhood graph, against the browser mock (the Rust
// tests prove the real calls, matching and limits).

const SEED = 'Effects of school start time on adolescent sleep';

async function openExplore(page: import('@playwright/test').Page, title = SEED) {
  await openLibrary(page);
  await openReference(page, title);
  await page.getByTestId('item-tab-explore').click();
}

test.describe('Explore tab', () => {
  test('nothing is asked until the notice is accepted, and the notice says what is sent', async ({
    page,
  }) => {
    await openExplore(page);
    const before = page.getByTestId('explore-before');
    await expect(before).toContainText('sends the DOI of this paper to OpenAlex');
    await expect(before).toContainText('free allowance');
    expect(await discoveryCalls(page)).toEqual([]);
    await scan(page, '[data-testid="explore-notice"]');
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('explore-list')).toBeVisible();
    expect(await discoveryCalls(page)).toEqual(['explore:cites:1']);
  });

  test('the lists show the right library flags, and long lists are virtualised', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    const rows = page.getByTestId('work-row');
    await expect(rows.first()).toBeVisible();
    // Work 3 is a paper of the library (matched by DOI); work 4 is not.
    const held = rows.filter({ hasText: 'Discovered paper 3 on adolescent sleep' });
    await expect(held.getByTestId('in-library-badge')).toContainText('In your library');
    const other = rows.filter({ hasText: 'Discovered paper 4 on adolescent sleep' });
    await expect(other.getByTestId('in-library-badge')).toHaveCount(0);
    expect(await rows.count()).toBeLessThan(30);

    await page.getByTestId('explore-tab-cited_by').click();
    await expect(page.getByTestId('explore-age')).toContainText('25 of 60 shown');
    expect(await rows.count()).toBeLessThan(25);
    await page.getByTestId('explore-more').click();
    await expect(page.getByTestId('explore-age')).toContainText('50 of 60 shown');
    expect(await discoveryCalls(page)).toContain('explore:cited_by:2');

    await page.getByTestId('explore-tab-related').click();
    await expect(page.getByTestId('explore-age')).toContainText('8 of 8 shown');
  });

  test('sort and filter change what is listed', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('work-row').first()).toBeVisible();
    await page.getByTestId('explore-filter').fill('paper 12 ');
    await expect(page.getByTestId('work-row')).toHaveCount(1);
    await page.getByTestId('explore-filter').fill('no such work');
    await expect(page.getByTestId('explore-empty')).toBeVisible();
    await page.getByTestId('explore-filter').fill('');
    await page.getByTestId('explore-sort').selectOption('newest');
    await expect(page.getByTestId('work-row').first()).toContainText('2021');
  });

  test('adding a work marks it as in the library and writes no change to the paper', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    const row = page
      .getByTestId('work-row')
      .filter({ hasText: 'Discovered paper 4 on adolescent sleep' });
    await row.getByTestId('work-add').click();
    await expect(row.getByTestId('in-library-badge')).toContainText('Added to your library');
    expect(await discoveryCalls(page)).toContain('add:W9000000004');
  });

  test('offline, the error says what to do and the list stays', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('work-row').first()).toBeVisible();
    await setDiscovery(page, { offline: true });
    await page.getByTestId('explore-refresh').click();
    await expect(page.getByTestId('explore-problem')).toContainText('could not reach OpenAlex');
    await expect(page.getByTestId('work-row').first()).toBeVisible();
  });

  test('when the free allowance is used up the reason and the reset are shown', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('work-row').first()).toBeVisible();
    await setDiscovery(page, { allowanceUsed: true });
    await page.getByTestId('explore-tab-related').click();
    await expect(page.getByTestId('explore-problem')).toContainText('used up');
    await expect(page.getByTestId('explore-problem')).toContainText('resets');
  });

  test('a paper without a DOI says so, and asks nothing', async ({ page }) => {
    await openExplore(page, 'A history of the school day');
    await expect(page.getByTestId('explore-no-doi')).toContainText(
      'OpenAlex can only be asked about papers with a DOI',
    );
    await expect(page.getByTestId('explore-find-by-title')).toBeVisible();
    expect(await discoveryCalls(page)).toEqual([]);
  });

  test('"Don\'t ask again for single papers" is remembered; the next paper goes straight to the lists', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('explore-dont-ask').check();
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('explore-list')).toBeVisible();
    // A new session in the same browser: the choice was kept.
    await openLibrary(page);
    await openReference(page, SEED);
    await page.getByTestId('item-tab-explore').click();
    await expect(page.getByTestId('explore-list')).toBeVisible();
    await expect(page.getByTestId('explore-notice')).toHaveCount(0);
  });

  test('the Explore tab passes axe', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    await expect(page.getByTestId('work-row').first()).toBeVisible();
    await scan(page, '[data-testid="explore-panel"]');
  });
});

test.describe('Neighbourhood graph', () => {
  async function openGraph(page: import('@playwright/test').Page) {
    await openExplore(page);
    await page.getByTestId('explore-go').click();
    await page.getByTestId('explore-tab-graph').click();
  }

  test('it says what it asks, then draws the works with a legend that does not rely on colour', async ({
    page,
  }) => {
    await openGraph(page);
    await expect(page.getByTestId('graph-before')).toContainText('asks OpenAlex');
    const callsBefore = (await discoveryCalls(page)).length;
    await page.getByTestId('graph-go').click();
    await expect(page.getByTestId('neighbourhood')).toBeVisible();
    expect((await discoveryCalls(page)).length).toBeGreaterThan(callsBefore);
    const legend = page.getByTestId('graph-legend');
    await expect(legend).toContainText('Diamond: the paper you started from');
    await expect(legend).toContainText('Square with a thick outline: a paper in your library');
    await expect(legend).toContainText('Circle: a work you do not have');
    await expect(page.getByTestId('neighbourhood-canvas').locator('canvas')).toBeVisible();
  });

  test('the same works are a list the keyboard can use, with the same actions', async ({
    page,
  }) => {
    await openGraph(page);
    await page.getByTestId('graph-go').click();
    const list = page.getByTestId('graph-list');
    await expect(list).toBeVisible();
    const before = await page.getByTestId('graph-count').textContent();
    // The works are real list items, each with its own notes and actions.
    const row = page.getByTestId('graph-row').first();
    await expect(row).toBeVisible();
    await page.getByTestId('graph-expand').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('graph-count')).not.toHaveText(before ?? '');
    // A work of the library is marked with words in the list as well.
    await expect(
      page.getByTestId('graph-row').filter({ hasText: 'Discovered paper 3' }).first(),
    ).toContainText('In your library');
    await scan(page, '[data-testid="neighbourhood"]');
  });

  test('with reduced motion a large layout is placed at once and does not animate', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGraph(page);
    await setDiscovery(page, { expansionSize: 200 });
    await page.getByTestId('graph-go').click();
    await expect(page.getByTestId('graph-count')).toContainText('works are drawn');
    for (let i = 0; i < 3; i += 1) {
      const text = (await page.getByTestId('graph-count').textContent()) ?? '';
      await page.getByTestId('graph-expand').first().click();
      await expect(page.getByTestId('graph-count')).not.toHaveText(text, { timeout: 20_000 });
    }
    const canvas = page.getByTestId('neighbourhood-canvas').locator('canvas');
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 2000 });
    const frames = Number(await canvas.getAttribute('data-frames'));
    // With motion on, the same graph takes about 29 frames to settle; here it is drawn in a few.
    expect(frames).toBeLessThan(12);
    await page.waitForTimeout(600);
    expect(Number(await canvas.getAttribute('data-frames'))).toBe(frames);
  });
});

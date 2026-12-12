// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, type Page, test } from '@playwright/test';

async function firstLaunch(page: Page) {
  page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));
  await page.goto('/?fresh=1');
  const welcome = page.getByTestId('welcome-dialog');
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Start empty' }).click();
  await expect(welcome).toHaveCount(0);
}

async function startTour(page: Page) {
  await page.getByTestId('tour-offer').getByRole('button', { name: 'Start the tour' }).click();
  await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
}

/**
 * The check step never sends anything on its own: "Show me" opens the Check dialog, the person
 * presses Check, then opens the results to read one.
 */
async function checkLikeAPerson(page: Page) {
  const dialog = page.getByTestId('check-references-dialog');
  await expect(dialog.getByTestId('verify-plan')).toBeVisible();
  await dialog.getByTestId('verify-start').click();
  await expect(dialog.getByTestId('verify-finished')).toBeVisible();
  const no = page.getByTestId('offer-no');
  if (await no.isVisible().catch(() => false)) await no.click();
  // Escape closes a notice first, if one is up, and the dialog the next time.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await page.getByTestId('library-verification-results').click();
}

test.describe('The tour', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('"Show me" finishes every step and detects it', async ({ page }) => {
    test.setTimeout(120000);
    await firstLaunch(page);
    await startTour(page);
    const card = page.getByTestId('tour-card');
    const steps = ['library', 'reader', 'write', 'canvas', 'cite', 'check', 'backups', 'ai'];
    for (const id of steps) {
      await expect(card).toHaveAttribute('data-step', id);
      await page.getByTestId('tour-show-me').click();
      if (id === 'check') await checkLikeAPerson(page);
      const goals = card.locator('[data-goal]');
      const count = await goals.count();
      for (let i = 0; i < count; i += 1) {
        await expect(goals.nth(i), `${id} goal ${i}`).toHaveAttribute('data-done', 'true', {
          timeout: 20000,
        });
      }
      await page.screenshot({ path: `test-results/tour-${id}.png` });
      // The results are a modal list: closing it hands the screen back to the tour card.
      if (id === 'check') {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: /Verification results/ })).toHaveCount(0);
      }
      await page.getByTestId('tour-next').click();
    }
    await expect(page.getByTestId('tour-finished')).toBeVisible();
  });
});

test.describe('A finished tour', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('says "You\'re set" once, not again each time the app opens', async ({ page }) => {
    test.setTimeout(120000);
    await firstLaunch(page);
    await startTour(page);
    for (let step = 0; step < 7; step += 1) await page.getByTestId('tour-skip-step').click();
    await page.getByTestId('tour-next').click();
    const finished = page.getByTestId('tour-finished');
    await finished.getByRole('button', { name: 'Done' }).click();
    await expect(finished).toHaveCount(0);

    await page.goto('/');
    await expect(page.getByTestId('help-button')).toBeVisible();
    // The card would be back within a moment of the first paint.
    await page.waitForTimeout(1500);
    await expect(finished).toHaveCount(0);
  });
});

type Ipc = Record<string, (...args: unknown[]) => Promise<unknown>>;

/** Runs a call on the app's own data layer, as the screens do. */
async function inApp<T, A = undefined>(
  page: Page,
  run: (ipc: Ipc, sampleId: string, arg: A) => Promise<T>,
  arg?: A,
): Promise<T> {
  const source = run.toString();
  return page.evaluate(
    async ({ source: code, arg: input }) => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      const all = (await ipc.listWorkspaces()) as { id: string; slug: string }[];
      const sample = all.find((w) => w.slug.startsWith('notebarn-tour-sample'));
      // The function is rebuilt inside the page, where it can reach the app's data layer.
      return new Function(`return (${code})`)()(ipc, sample?.id ?? '', input);
    },
    { source, arg },
  );
}

async function skipTo(page: Page, id: string) {
  const card = page.getByTestId('tour-card');
  for (let guard = 0; guard < 8; guard += 1) {
    if ((await card.getAttribute('data-step')) === id) return;
    await page.getByTestId('tour-skip-step').click();
  }
  await expect(card).toHaveAttribute('data-step', id);
}

const done = (page: Page, goal: string) =>
  expect(page.getByTestId('tour-card').locator(`[data-goal="${goal}"]`)).toHaveAttribute(
    'data-done',
    'true',
  );
const notDone = (page: Page, goal: string) =>
  expect(page.getByTestId('tour-card').locator(`[data-goal="${goal}"]`)).toHaveAttribute(
    'data-done',
    'false',
  );

test.describe('The tour: skipping, closing and resuming', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('"Skip this step" moves on at once, and Back returns', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    const card = page.getByTestId('tour-card');
    await page.getByTestId('tour-skip-step').click();
    await expect(card).toHaveAttribute('data-step', 'reader');
    await page.getByTestId('tour-back').click();
    await expect(card).toHaveAttribute('data-step', 'library');
  });

  test('closing mid-tour remembers the place, and Help offers to resume', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'write');
    await page.getByTestId('tour-close').click();
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    // Nothing is locked: the app answers at once.
    await page.getByTestId('help-button').click();
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeVisible();
    await help.getByRole('button', { name: /Resume tour/ }).click();
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-step', 'write');
  });

  test('a closed tour is still there after the app is restarted', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'canvas');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    await page.reload();
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Resume tour/ })
      .click();
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-step', 'canvas');
  });

  test('the tour can be taken again from Help and from the command palette', async ({ page }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
    await page.keyboard.press('Control+k');
    await page
      .getByPlaceholder(/Search|Type a command/)
      .first()
      .fill('Take the tour');
    await page.getByRole('option', { name: /^Help: take the tour/ }).click();
    await page
      .getByTestId('tour-confirm')
      .getByRole('button', { name: 'Start in the sample workspace' })
      .click();
    await expect(page.getByTestId('tour-card')).toBeVisible({ timeout: 30000 });
  });
});

test.describe("The tour and a person's own work", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('with own work, the tour asks first and "Not now" changes nothing', async ({ page }) => {
    await firstLaunch(page);
    await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
    await page.getByTestId('help-button').click();
    await page
      .getByTestId('help-dialog')
      .getByRole('button', { name: /Take the tour/ })
      .click();
    const confirm = page.getByTestId('tour-confirm');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('sample');
    await confirm.getByRole('button', { name: 'Not now' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    const workspaces = await page.evaluate(async () => {
      const ipc = (window as unknown as { __notebarn_ipc: Ipc }).__notebarn_ipc;
      return ((await ipc.listWorkspaces()) as { slug: string }[]).map((w) => w.slug);
    });
    expect(workspaces.some((slug) => slug.startsWith('notebarn-tour-sample'))).toBe(false);
  });
});

test.describe('The tour: each step notices what a person does', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('library: a paper added by the person finishes the step', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await notDone(page, 'paper-added');
    await inApp(page, (ipc, ws) =>
      ipc.createItem({
        workspaceId: ws,
        itemType: 'journalArticle',
        title: 'A paper I added',
        abstractText: null,
        publicationTitle: null,
        date: '2024',
        volume: null,
        issue: null,
        pages: null,
        publisher: null,
        language: null,
        doi: null,
        isbn: null,
        url: null,
        extra: null,
      }),
    );
    await done(page, 'paper-added');
  });

  test('reader: a highlight alone is not enough, a highlight with a note is', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'reader');
    const make = (comment: string | null) =>
      inApp(page, async (ipc, ws) => {
        const items = (await ipc.listItems(ws)) as { id: string }[];
        const first = items[0];
        const detail = (await ipc.getItem(first?.id)) as { attachments: { id: string }[] };
        return ipc.createAnnotation({
          workspaceId: ws,
          attachmentId: detail.attachments[0]?.id,
          pageNumber: 1,
          annotationType: 'highlight',
          text: 'a passage',
          comment: null,
          color: 'yellow',
          positionData: JSON.stringify({ normalizedRects: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02 }] }),
        });
      }).then(() => comment);
    await make(null);
    await notDone(page, 'highlight-noted');
    await inApp(page, async (ipc, ws) => {
      const items = (await ipc.listItems(ws)) as { id: string }[];
      const detail = (await ipc.getItem(items[0]?.id)) as { attachments: { id: string }[] };
      return ipc.createAnnotation({
        workspaceId: ws,
        attachmentId: detail.attachments[0]?.id,
        pageNumber: 1,
        annotationType: 'highlight',
        text: 'another passage',
        comment: 'My own note',
        color: 'yellow',
        positionData: JSON.stringify({ normalizedRects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }] }),
      });
    });
    await done(page, 'highlight-noted');
  });

  test('canvas: a card, a paper and a connector are each noticed', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'canvas');
    const ids = await inApp(page, async (ipc, ws) => {
      const canvas = (await ipc.createCanvas({ workspaceId: ws, name: 'Mine' })) as { id: string };
      const card = (await ipc.createCanvasItems({
        workspaceId: ws,
        canvasId: canvas.id,
        items: [
          { itemType: 'card', x: 0, y: 0, width: 200, height: 100, textPreview: 'One' },
          { itemType: 'card', x: 300, y: 0, width: 200, height: 100, textPreview: 'Two' },
        ],
      })) as { id: string }[];
      return { canvasId: canvas.id, a: card[0]?.id, b: card[1]?.id };
    });
    await done(page, 'card-added');
    await notDone(page, 'paper-on-canvas');
    await notDone(page, 'cards-connected');
    await inApp(
      page,
      async (ipc, ws, canvasId) => {
        const items = (await ipc.listItems(ws)) as { id: string }[];
        return ipc.createCanvasItems({
          workspaceId: ws,
          canvasId,
          items: [
            {
              itemType: 'reference',
              sourceType: 'reference',
              sourceId: items[0]?.id,
              x: 0,
              y: 300,
              width: 240,
              height: 120,
            },
          ],
        });
      },
      ids.canvasId,
    );
    await done(page, 'paper-on-canvas');
    await inApp(
      page,
      (ipc, ws, made) =>
        ipc.createCanvasConnectors({
          workspaceId: ws,
          canvasId: made.canvasId,
          connectors: [{ fromItemId: made.a, toItemId: made.b }],
        }),
      ids,
    );
    await done(page, 'cards-connected');
  });

  test('keep it safe: the Back up now button in Settings finishes the step', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'backups');
    await notDone(page, 'backup-made');
    // The person opens Settings themselves; the tour card stays reachable beside it.
    await page.getByRole('treeitem', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Backups' }).click();
    await page.getByRole('button', { name: 'Back up now' }).click();
    await done(page, 'backup-made');
    await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-step', 'ai');
  });

  test('AI is optional: opening its settings finishes the step, and nothing is asked of the person', async ({
    page,
  }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'ai');
    await notDone(page, 'ai-settings-opened');
    await page.getByRole('treeitem', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'AI' }).click();
    await done(page, 'ai-settings-opened');
    // No key was needed to finish: AI stays off and the tour ends.
    await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('tour-finished')).toBeVisible();
  });

  test('cite: switching the citation style in Settings is noticed', async ({ page }) => {
    await firstLaunch(page);
    await startTour(page);
    await skipTo(page, 'cite');
    await notDone(page, 'style-switched');
    await page.getByRole('treeitem', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Library & Storage' }).click();
    // Any style other than the one in use will do.
    await page
      .getByTestId('citation-style-picker')
      .getByRole('radio', { checked: false })
      .first()
      .check();
    await done(page, 'style-switched');
  });
});

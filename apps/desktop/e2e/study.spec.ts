// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers/database';

// Prompt 6.7: study, against the browser mock. A card made from a highlight, the keyboard-only
// review screen, the scheduler's days, draft cards that wait for the person, and all of it with no
// account and no network. The Rust tests prove the real store and scheduler.

const WS = 'default-ws';

/** Makes a deck with cards through the app's own IPC, and returns their ids. */
async function seedDeck(page: Page, name: string, fronts: string[]) {
  return page.evaluate(
    async ({ ws, deckName, list }) => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const deck = await ipc.createStudyDeck(ws, deckName);
      const ids: string[] = [];
      for (const front of list) {
        const card = await ipc.createStudyCard(ws, deck.id, front, `Answer to ${front}`);
        ids.push(card.id);
      }
      return { deckId: deck.id, ids };
    },
    { ws: WS, deckName: name, list: fronts },
  );
}

async function openStudy(page: Page) {
  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Study' }).click();
  await expect(page.getByTestId('study-view')).toBeVisible();
}

async function scan(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(summary, `Accessibility violations:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('Make a card from a highlight', () => {
  test('the person writes the question, the highlight is the answer, and it works with no account', async ({
    page,
  }) => {
    const outside: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http')) {
        outside.push(request.url());
      }
    });
    await openApp(page);
    // No account and no AI key: the app works the same.

    const highlight = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      return ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: 'att-1',
        pageNumber: 3,
        annotationType: 'highlight',
        text: 'Topological codes   preserve\nlogical qubits.',
        comment: null,
        color: 'yellow',
        positionData: JSON.stringify({
          normalizedRects: [{ x: 0.1, y: 0.2, width: 0.8, height: 0.04 }],
        }),
      });
    });
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: `notebarn://item/item-1?page=3&annotation=${id}`,
        }),
      );
    }, highlight.id);

    const button = page.getByTestId('annotation-make-study-card').first();
    await expect(button).toBeVisible({ timeout: 20000 });
    await button.click();

    const dialog = page.getByTestId('make-card-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('make-card-answer')).toContainText(
      'Topological codes preserve logical qubits.',
    );
    await expect(page.getByTestId('make-card-go')).toBeDisabled();
    await scan(page, '[data-testid="make-card-dialog"]');
    await page.getByTestId('make-card-question').fill('What do topological codes preserve?');
    await page.getByTestId('make-card-go').click();
    await expect(dialog).toBeHidden();

    await openStudy(page);
    const decks = page.getByTestId('study-deck');
    await expect(decks).toHaveCount(1);
    await expect(decks.first()).toContainText('Fault-Tolerant Quantum Computation');
    await expect(decks.first()).toContainText('1 cards, 1 due');
    await expect(page.getByTestId('study-due-total')).toHaveText('1 card due today');

    await decks.first().getByRole('button').first().click();
    const card = page.getByTestId('study-card').first();
    await expect(card).toContainText('What do topological codes preserve?');
    await expect(card).toContainText('Topological codes preserve logical qubits.');
    await expect(card).toContainText('p. 3');
    expect(outside, 'study makes no request to anything outside this computer').toEqual([]);
  });

  test('a question is needed before a card can be made', async ({ page }) => {
    await openApp(page);
    const highlight = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      return ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: 'att-1',
        pageNumber: 1,
        annotationType: 'highlight',
        text: 'A short highlight.',
        comment: null,
        color: 'yellow',
        positionData: JSON.stringify({
          normalizedRects: [{ x: 0.1, y: 0.2, width: 0.2, height: 0.04 }],
        }),
      });
    });
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: `notebarn://item/item-1?page=1&annotation=${id}`,
        }),
      );
    }, highlight.id);
    await page.getByTestId('annotation-make-study-card').first().click({ timeout: 20000 });
    await page.getByTestId('make-card-question').fill('   ');
    await expect(page.getByTestId('make-card-go')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('make-card-dialog')).toBeHidden();
    await openStudy(page);
    await expect(page.getByText('No cards yet')).toBeVisible();
  });
});

test.describe('Review', () => {
  test('the keyboard is enough: Space shows the answer and 1 to 4 grade it', async ({ page }) => {
    await openApp(page);
    const { ids } = await seedDeck(page, 'Sleep', ['First?', 'Second?', 'Third?']);
    await openStudy(page);
    await expect(page.getByTestId('study-due-total')).toHaveText('3 cards due today');
    await page.getByTestId('study-all').click();

    const review = page.getByTestId('study-review');
    await expect(review).toBeVisible();
    await expect(page.getByTestId('study-front')).toHaveText('First?');
    await expect(page.getByTestId('study-progress')).toContainText('Card 1 of 3');
    await expect(page.getByTestId('study-answer')).toHaveCount(0);
    // Grades do nothing until the answer is shown.
    await page.keyboard.press('3');
    await expect(page.getByTestId('study-front')).toHaveText('First?');

    await page.keyboard.press('Space');
    await expect(page.getByTestId('study-answer')).toContainText('Answer to First?');
    await scan(page, '[data-testid="study-review"]');
    await page.keyboard.press('3');

    await expect(page.getByTestId('study-front')).toHaveText('Second?');
    await expect(page.getByTestId('study-progress')).toContainText('Card 2 of 3');
    await page.keyboard.press('Space');
    await page.keyboard.press('4');

    await expect(page.getByTestId('study-front')).toHaveText('Third?');
    await page.keyboard.press('Space');
    await page.keyboard.press('2');

    await expect(page.getByTestId('study-done')).toContainText('All done for now');
    await expect(page.getByTestId('study-done')).toContainText('You reviewed 3 cards');
    const kept = await page.evaluate((list) => {
      const mock = (
        window as unknown as {
          __notebarn_study_mock: { reviews(id: string): { grade: number; intervalDays: number }[] };
        }
      ).__notebarn_study_mock;
      return list.map((id) => mock.reviews(id));
    }, ids);
    // One answer each, kept with its grade; the first answer of a card schedules a day.
    expect(kept).toEqual([
      [{ grade: 3, intervalDays: 1, answer: null }],
      [{ grade: 4, intervalDays: 1, answer: null }],
      [{ grade: 2, intervalDays: 1, answer: null }],
    ]);
  });

  test('Again brings the card back in the same sitting, and the days pass', async ({ page }) => {
    await openApp(page);
    const { ids } = await seedDeck(page, 'Days', ['Only?']);
    await openStudy(page);
    await page.getByTestId('study-all').click();

    await page.keyboard.press('Space');
    await page.keyboard.press('1');
    // Still the same card: a missed card is due again straight away.
    await expect(page.getByTestId('study-front')).toHaveText('Only?');
    await expect(page.getByTestId('study-answer')).toHaveCount(0);
    await page.keyboard.press('Space');
    await page.keyboard.press('3');
    await expect(page.getByTestId('study-done')).toBeVisible();
    const [first, second] = await page.evaluate(
      (id) =>
        (
          window as unknown as {
            __notebarn_study_mock: {
              reviews(id: string): { grade: number; intervalDays: number }[];
            };
          }
        ).__notebarn_study_mock.reviews(id),
      ids[0] as string,
    );
    expect(first).toMatchObject({ grade: 1, intervalDays: 0 });
    expect(second).toMatchObject({ grade: 3, intervalDays: 1 });

    await page.getByTestId('study-back').click();
    await expect(page.getByTestId('study-due-total')).toHaveText('No cards are due today');
    await expect(page.getByTestId('study-all')).toBeDisabled();

    // The next day it is due again.
    await page.clock.setFixedTime(new Date(Date.now() + 36 * 3_600_000));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('notebarn:study-changed')));
    await expect(page.getByTestId('study-due-total')).toHaveText('1 card due today');
    await expect(page.getByTestId('study-all')).toBeEnabled();
  });

  test('a multiple-choice and a short-answer card keep what the person answered', async ({
    page,
  }) => {
    await openApp(page);
    const seeded = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');
      const mock = (
        window as unknown as {
          __notebarn_study_mock: {
            addDraft(
              ws: string,
              deck: string,
              front: string,
              back: string,
              options: { kind: string; choices?: string[]; pageNumber?: number },
            ): string;
          };
        }
      ).__notebarn_study_mock;
      const deck = await ipc.createStudyDeck('default-ws', 'Quiz');
      const choice = mock.addDraft('default-ws', deck.id, 'Which is a mammal?', 'Whale', {
        kind: 'choice',
        choices: ['Trout', 'Whale', 'Shark'],
        pageNumber: 2,
      });
      const short = mock.addDraft('default-ws', deck.id, 'Capital of France?', 'Paris', {
        kind: 'short',
        pageNumber: 5,
      });
      await ipc.setStudyCardState(choice, 'active');
      await ipc.setStudyCardState(short, 'active');
      return { choice, short };
    });
    await openStudy(page);
    await page.getByTestId('study-all').click();

    await expect(page.getByTestId('study-front')).toHaveText('Which is a mammal?');
    await page.getByTestId('study-choice').filter({ hasText: 'Trout' }).click();
    await page.getByTestId('study-show').click();
    await expect(page.getByTestId('study-verdict')).toHaveText('Not quite');
    await expect(page.getByTestId('study-answer')).toContainText('Whale');
    await page.keyboard.press('2');

    await expect(page.getByTestId('study-front')).toHaveText('Capital of France?');
    await page.getByTestId('study-short-input').fill('Paris, I think');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('study-answer')).toContainText('You answered: Paris, I think');
    await page.keyboard.press('3');
    await expect(page.getByTestId('study-done')).toBeVisible();

    const kept = await page.evaluate(
      (ids) => {
        const mock = (
          window as unknown as {
            __notebarn_study_mock: { reviews(id: string): { answer: string | null }[] };
          }
        ).__notebarn_study_mock;
        return ids.map((id) => mock.reviews(id).map((r) => r.answer));
      },
      [seeded.choice, seeded.short],
    );
    expect(kept).toEqual([['Trout'], ['Paris, I think']]);
  });

  test('Escape ends the sitting and keeps what was answered', async ({ page }) => {
    await openApp(page);
    await seedDeck(page, 'Short', ['One?', 'Two?']);
    await openStudy(page);
    await page.getByTestId('study-all').click();
    await page.keyboard.press('Space');
    await page.keyboard.press('3');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('study-review')).toHaveCount(0);
    await expect(page.getByTestId('study-due-total')).toHaveText('1 card due today');
  });
});

test.describe('Decks and cards', () => {
  test('write a card by hand, edit it, suspend it and delete the deck after confirming', async ({
    page,
  }) => {
    await openApp(page);
    await openStudy(page);
    await page.getByTestId('study-new-deck-name').fill('Exam');
    await page.getByTestId('study-new-deck').click();
    await expect(page.getByTestId('study-deck-name')).toHaveText('Exam');

    await page.getByTestId('study-add-front').fill('2 + 2?');
    await page.getByTestId('study-add-back').fill('4');
    await page.getByTestId('study-add-save').click();
    const card = page.getByTestId('study-card').first();
    await expect(card).toContainText('2 + 2?');
    await scan(page, '[data-testid="study-view"]');

    await card.getByRole('button', { name: 'Edit' }).click();
    await card.getByLabel('Answer').fill('Four');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card).toContainText('Four');

    await card.getByRole('button', { name: 'Suspend' }).click();
    await expect(card).toContainText('Suspended');
    await expect(page.getByTestId('study-deck-study')).toBeDisabled();
    await card.getByRole('button', { name: 'Turn back on' }).click();
    await expect(page.getByTestId('study-deck-study')).toBeEnabled();

    await page.getByTestId('study-deck-delete').click();
    await expect(page.getByTestId('study-delete-dialog')).toContainText(
      'Delete “Exam” and its 1 cards?',
    );
    await page.getByTestId('study-delete-confirm').click();
    await expect(page.getByText('No cards yet')).toBeVisible();
  });

  test('cards written by AI wait as drafts, are not scheduled, and are studied once accepted', async ({
    page,
  }) => {
    await openApp(page);
    const { deckId } = await seedDeck(page, 'Generated', ['Mine?']);
    await page.evaluate((id) => {
      (
        window as unknown as {
          __notebarn_study_mock: {
            addDraft(ws: string, deck: string, f: string, b: string): string;
          };
        }
      ).__notebarn_study_mock.addDraft('default-ws', id, 'Drafted?', 'Yes.');
    }, deckId);
    await openStudy(page);
    const deck = page.getByTestId('study-deck').first();
    await expect(deck).toContainText('1 cards, 1 due');
    await expect(deck).toContainText('1 to check');

    await deck.getByRole('button').first().click();
    const drafts = page.getByTestId('study-drafts');
    await expect(drafts).toContainText('Check before studying');
    await expect(drafts).toContainText('Made by AI');
    await scan(page, '[data-testid="study-drafts"]');

    // Studying now shows only the card the person made.
    await page.getByTestId('study-deck-study').click();
    await expect(page.getByTestId('study-front')).toHaveText('Mine?');
    await page.keyboard.press('Space');
    await page.keyboard.press('3');
    await expect(page.getByTestId('study-done')).toBeVisible();
    await page.getByTestId('study-back').click();

    await page.getByTestId('study-accept').click();
    await expect(page.getByTestId('study-drafts')).toHaveCount(0);
    await expect(page.getByTestId('study-card')).toHaveCount(2);
    await expect(page.getByTestId('study-deck-study')).toBeEnabled();
    await page.getByTestId('study-deck-study').click();
    await expect(page.getByTestId('study-front')).toHaveText('Drafted?');
  });

  test('the Study screen has no accessibility violations', async ({ page }) => {
    await openApp(page);
    await seedDeck(page, 'Axe', ['Q1?', 'Q2?']);
    await openStudy(page);
    await scan(page, '[data-testid="study-view"]');
  });
});

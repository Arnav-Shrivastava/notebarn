// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CardKind,
  CardState,
  DeckSource,
  DueCards,
  ReviewResult,
  StudyCard,
  StudyDeck,
} from '@notebarn/core';
import { dueAt, type Grade, NEW_CARD, nextSchedule, type Schedule } from './studyScheduler';

/**
 * Study in the browser (no Tauri, no network, no plan). It behaves like the Rust store: a card
 * made from a highlight gets a deck for its paper, drafts are never scheduled, answers are kept
 * and the schedule is SM-2. The Rust tests prove the real store; this lets the screens be tested.
 */

/** What the mock needs from the mock library: the highlight a card is made from. */
export interface StudyHost {
  highlight(annotationId: string): {
    text: string | null;
    pageNumber: number;
    referenceId: string | null;
    attachmentId?: string;
    title: string | null;
  } | null;
}

interface Card extends Omit<StudyCard, 'dueAt' | 'intervalDays' | 'reviewCount'> {
  deleted: boolean;
  reviews: { grade: Grade; at: Date; schedule: Schedule; due: Date; answer: string | null }[];
}

interface Deck extends Omit<StudyDeck, 'cardCount' | 'dueCount' | 'draftCount'> {
  deleted: boolean;
}

let decks: Deck[] = [];
let cards: Card[] = [];
let counter = 0;
let clock: Date | null = null;

const now = () => clock ?? new Date();
const nextId = (prefix: string) => `${prefix}-${++counter}`;

function problem(message: string) {
  return { code: 'VALIDATION', message, recoverable: true, suggestion: null };
}

function clean(text: string, max: number, what: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw problem(`The ${what} cannot be empty.`);
  if (trimmed.length > max)
    throw problem(`The ${what} is too long. Keep it under ${max} characters.`);
  return trimmed;
}

function latest(card: Card) {
  return card.reviews[card.reviews.length - 1] ?? null;
}

function scheduleOf(card: Card): Schedule {
  const last = latest(card);
  if (!last) return NEW_CARD;
  let repetitions = 0;
  for (let i = card.reviews.length - 1; i >= 0; i -= 1) {
    if (card.reviews[i]?.grade === 1) break;
    repetitions += 1;
  }
  return { repetitions, intervalDays: last.schedule.intervalDays, ease: last.schedule.ease };
}

function isDue(card: Card, before: Date): boolean {
  if (card.state !== 'active' || card.deleted) return false;
  const last = latest(card);
  return !last || last.due.getTime() <= before.getTime();
}

function view(card: Card): StudyCard {
  const last = latest(card);
  return {
    id: card.id,
    workspaceId: card.workspaceId,
    deckId: card.deckId,
    front: card.front,
    back: card.back,
    kind: card.kind,
    choices: card.choices,
    annotationId: card.annotationId,
    referenceId: card.referenceId,
    pageNumber: card.pageNumber,
    aiGenerated: card.aiGenerated,
    state: card.state,
    model: card.model,
    createdAt: card.createdAt,
    dueAt: last ? last.due.toISOString() : null,
    intervalDays: last ? last.schedule.intervalDays : null,
    reviewCount: card.reviews.length,
  };
}

function deckView(deck: Deck, before: Date): StudyDeck {
  const own = cards.filter((c) => c.deckId === deck.id && !c.deleted);
  return {
    id: deck.id,
    workspaceId: deck.workspaceId,
    name: deck.name,
    sourceType: deck.sourceType,
    sourceId: deck.sourceId,
    createdAt: deck.createdAt,
    cardCount: own.filter((c) => c.state === 'active').length,
    dueCount: own.filter((c) => isDue(c, before)).length,
    draftCount: own.filter((c) => c.state === 'draft').length,
  };
}

function liveDeck(id: string): Deck {
  const deck = decks.find((d) => d.id === id && !d.deleted);
  if (!deck) throw problem('That deck could not be found.');
  return deck;
}

function newDeck(
  workspaceId: string,
  name: string,
  sourceType: DeckSource,
  sourceId: string | null,
): Deck {
  const deck: Deck = {
    id: nextId('deck'),
    workspaceId,
    name,
    sourceType,
    sourceId,
    createdAt: now().toISOString(),
    deleted: false,
  };
  decks.push(deck);
  return deck;
}

let host: StudyHost = { highlight: () => null };

export const studyMockControls = {
  attach(next: StudyHost) {
    host = next;
  },
  /** Pretend it is this time (ISO), so a test can let days pass. Null goes back to the real clock. */
  setNow(iso: string | null) {
    clock = iso ? new Date(iso) : null;
  },
  /** Adds an AI-made draft card, as generation would, for the screens to show. */
  addDraft(
    workspaceId: string,
    deckId: string,
    front: string,
    back: string,
    options: {
      kind?: CardKind;
      choices?: string[];
      pageNumber?: number;
      annotationId?: string | null;
      referenceId?: string | null;
    } = {},
  ) {
    liveDeck(deckId);
    const card: Card = {
      id: nextId('card'),
      workspaceId,
      deckId,
      front,
      back,
      kind: options.kind ?? 'flashcard',
      choices: options.choices ?? [],
      annotationId: options.annotationId ?? null,
      referenceId: options.referenceId ?? null,
      pageNumber: options.pageNumber ?? null,
      aiGenerated: true,
      state: 'draft',
      model: 'gpt-5-mini',
      createdAt: now().toISOString(),
      deleted: false,
      reviews: [],
    };
    cards.push(card);
    return card.id;
  },
  hasDeck(deckId: string) {
    return decks.some((d) => d.id === deckId && !d.deleted);
  },
  reviews(cardId: string) {
    return (cards.find((c) => c.id === cardId)?.reviews ?? []).map((r) => ({
      grade: r.grade,
      intervalDays: r.schedule.intervalDays,
      answer: r.answer,
    }));
  },
  reset() {
    decks = [];
    cards = [];
    counter = 0;
    clock = null;
  },
};

export const mockStudy = {
  attach: studyMockControls.attach,

  createDeck(workspaceId: string, name: string): StudyDeck {
    const deck = newDeck(workspaceId, clean(name, 100, 'deck name'), 'manual', null);
    return deckView(deck, now());
  },

  listDecks(workspaceId: string, dueBefore: string): StudyDeck[] {
    const before = new Date(dueBefore);
    return decks
      .filter((d) => d.workspaceId === workspaceId && !d.deleted)
      .map((d) => deckView(d, before));
  },

  renameDeck(deckId: string, name: string) {
    liveDeck(deckId).name = clean(name, 100, 'deck name');
  },

  deleteDeck(deckId: string) {
    liveDeck(deckId).deleted = true;
    for (const card of cards.filter((c) => c.deckId === deckId)) card.deleted = true;
  },

  createCard(workspaceId: string, deckId: string, front: string, back: string): StudyCard {
    const deck = liveDeck(deckId);
    if (deck.workspaceId !== workspaceId) throw problem('That deck is not in this workspace.');
    const card = addCard({
      workspaceId,
      deckId,
      front: clean(front, 1000, 'question'),
      back: clean(back, 4000, 'answer'),
    });
    return view(card);
  },

  makeCardFromHighlight(
    workspaceId: string,
    annotationId: string,
    front: string,
    deckId: string | null,
  ): StudyCard {
    const question = clean(front, 1000, 'question');
    const found = host.highlight(annotationId);
    if (!found) throw problem('That highlight could not be found.');
    const words = (found.text ?? '').split(/\s+/).filter(Boolean).join(' ');
    if (!words) {
      throw problem(
        'This highlight has no text to use as the answer. Choose a highlight with text.',
      );
    }
    let target: string;
    if (deckId) target = liveDeck(deckId).id;
    else {
      const existing = decks.find(
        (d) =>
          !d.deleted &&
          d.workspaceId === workspaceId &&
          (found.referenceId
            ? d.sourceType === 'reference' && d.sourceId === found.referenceId
            : d.sourceType === 'manual' && d.name === 'My cards'),
      );
      target = (
        existing ??
        newDeck(
          workspaceId,
          found.referenceId ? (found.title?.trim() || 'Untitled paper').slice(0, 100) : 'My cards',
          found.referenceId ? 'reference' : 'manual',
          found.referenceId,
        )
      ).id;
    }
    const card = addCard({
      workspaceId,
      deckId: target,
      front: question,
      back: clean(words, 4000, 'answer'),
      annotationId,
      referenceId: found.referenceId,
      pageNumber: found.pageNumber,
    });
    return view(card);
  },

  listCards(deckId: string): StudyCard[] {
    return cards.filter((c) => c.deckId === deckId && !c.deleted).map(view);
  },

  updateCard(cardId: string, front: string, back: string): StudyCard {
    const card = liveCard(cardId);
    card.front = clean(front, 1000, 'question');
    card.back = clean(back, 4000, 'answer');
    return view(card);
  },

  setCardState(cardId: string, state: CardState): StudyCard {
    const card = liveCard(cardId);
    if (state === 'draft' && card.state !== 'draft') {
      throw problem('A card that was accepted cannot go back to a draft.');
    }
    card.state = state;
    return view(card);
  },

  deleteCard(cardId: string) {
    liveCard(cardId).deleted = true;
  },

  listDue(workspaceId: string, dueBefore: string, deckId: string | null): DueCards {
    const before = new Date(dueBefore);
    const due = cards
      .filter(
        (c) =>
          c.workspaceId === workspaceId && (!deckId || c.deckId === deckId) && isDue(c, before),
      )
      .sort((a, b) => {
        const la = latest(a);
        const lb = latest(b);
        if (!la !== !lb) return la ? -1 : 1;
        return (la?.due.getTime() ?? 0) - (lb?.due.getTime() ?? 0);
      });
    return { total: due.length, cards: due.slice(0, 200).map(view) };
  },

  review(cardId: string, grade: number, answerGiven: string | null): ReviewResult {
    if (![1, 2, 3, 4].includes(grade)) throw problem('Choose a grade from 1 to 4.');
    const card = liveCard(cardId);
    if (card.state === 'draft') {
      throw problem('This card is a draft. Check it and accept it before you study it.');
    }
    if (card.state === 'suspended') {
      throw problem('This card is suspended. Turn it back on to study it.');
    }
    const schedule = nextSchedule(scheduleOf(card), grade as Grade);
    const at = now();
    const due = dueAt(at, schedule);
    card.reviews.push({
      grade: grade as Grade,
      at,
      schedule,
      due,
      answer: answerGiven?.trim() ? answerGiven.trim() : null,
    });
    return {
      cardId,
      intervalDays: schedule.intervalDays,
      ease: schedule.ease,
      dueAt: due.toISOString(),
    };
  },
};

function liveCard(id: string): Card {
  const card = cards.find((c) => c.id === id && !c.deleted);
  if (!card) throw problem('That card could not be found.');
  return card;
}

function addCard(input: {
  workspaceId: string;
  deckId: string;
  front: string;
  back: string;
  annotationId?: string;
  referenceId?: string | null;
  pageNumber?: number;
}): Card {
  const card: Card = {
    id: nextId('card'),
    workspaceId: input.workspaceId,
    deckId: input.deckId,
    front: input.front,
    back: input.back,
    kind: 'flashcard',
    choices: [],
    annotationId: input.annotationId ?? null,
    referenceId: input.referenceId ?? null,
    pageNumber: input.pageNumber ?? null,
    aiGenerated: false,
    state: 'active',
    model: null,
    createdAt: now().toISOString(),
    deleted: false,
    reviews: [],
  };
  cards.push(card);
  return card;
}

if (typeof window !== 'undefined') {
  (window as unknown as { __notebarn_study_mock: typeof studyMockControls }).__notebarn_study_mock =
    studyMockControls;
}

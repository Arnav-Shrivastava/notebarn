// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { StudyCard, StudyDeck } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Textarea,
} from '@notebarn/ui';
import { GraduationCap } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { endOfToday } from '../../lib/studyScheduler';
import { aiMessage } from '../ai/aiMessage';
import { GenerateCardsDialog } from './GenerateCardsDialog';
import { ReviewScreen } from './ReviewScreen';
import { notifyStudyChanged, onStudyChanged } from './studyEvents';

interface StudyViewProps {
  workspaceId: string;
}

type Mode =
  | { kind: 'decks' }
  | { kind: 'deck'; deckId: string }
  | { kind: 'review'; deckId: string | null };

function dueWords(count: number): string {
  if (count === 0) return t('study.none_due');
  if (count === 1) return t('study.due_today_one');
  return t('study.due_today', { count });
}

/**
 * The Study tab: decks, the cards in each, and the way into a review. Everything here works on
 * every plan, offline and with no account. Cards written by AI wait as drafts until accepted.
 */
export function StudyView({ workspaceId }: StudyViewProps) {
  const [mode, setMode] = React.useState<Mode>({ kind: 'decks' });
  const [decks, setDecks] = React.useState<StudyDeck[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setDecks(await ipc.listStudyDecks(workspaceId, endOfToday().toISOString()));
      setError(null);
    } catch (failure) {
      setError(aiMessage(failure, t('study.load_failed')));
      setDecks([]);
    }
  }, [workspaceId]);

  React.useEffect(() => {
    void load();
    return onStudyChanged(() => void load());
  }, [load]);

  if (mode.kind === 'review') {
    return (
      <div className="h-full overflow-y-auto" data-testid="study-view">
        <ReviewScreen
          workspaceId={workspaceId}
          deckId={mode.deckId}
          onExit={() => {
            setMode(mode.deckId ? { kind: 'deck', deckId: mode.deckId } : { kind: 'decks' });
            void load();
          }}
        />
      </div>
    );
  }

  const dueTotal = (decks ?? []).reduce((sum, deck) => sum + deck.dueCount, 0);

  if (mode.kind === 'deck') {
    const deck = (decks ?? []).find((d) => d.id === mode.deckId);
    return (
      <div className="h-full overflow-y-auto" data-testid="study-view">
        <DeckDetail
          workspaceId={workspaceId}
          deck={deck ?? null}
          deckId={mode.deckId}
          onBack={() => setMode({ kind: 'decks' })}
          onStudy={() => setMode({ kind: 'review', deckId: mode.deckId })}
          onDeleted={() => {
            setMode({ kind: 'decks' });
            notifyStudyChanged();
          }}
        />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto" data-testid="study-view">
      <div className="mx-auto max-w-3xl space-y-5 p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/10 text-accent">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-text-primary">{t('study.title')}</h1>
              <p className="text-xs text-text-secondary" data-testid="study-due-total">
                {dueWords(dueTotal)}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            disabled={dueTotal === 0}
            onClick={() => setMode({ kind: 'review', deckId: null })}
            data-testid="study-all"
          >
            {t('study.study_all')}
          </Button>
        </header>

        {error ? (
          <p role="alert" className="text-xs text-text-primary">
            {error}
          </p>
        ) : null}

        <NewDeckForm
          workspaceId={workspaceId}
          onCreated={(deck) => {
            notifyStudyChanged();
            setMode({ kind: 'deck', deckId: deck.id });
          }}
        />

        {decks && decks.length === 0 ? (
          <EmptyState
            icon={<GraduationCap className="h-5 w-5" aria-hidden="true" />}
            title={t('study.empty_title')}
            description={t('study.empty_description')}
          />
        ) : null}

        {decks && decks.length > 0 ? (
          <section aria-labelledby="study-decks-h">
            <h2 id="study-decks-h" className="mb-2 text-xs font-medium text-text-secondary">
              {t('study.decks')}
            </h2>
            <ul className="space-y-2" data-testid="study-decks">
              {decks.map((deck) => (
                <li
                  key={deck.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
                  data-testid="study-deck"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setMode({ kind: 'deck', deckId: deck.id })}
                      className="truncate text-left text-sm font-medium text-text-primary hover:underline"
                    >
                      {deck.name}
                    </button>
                    <p className="text-[11px] text-text-secondary">
                      {t('study.deck_counts', { cards: deck.cardCount, due: deck.dueCount })}
                      {deck.draftCount > 0
                        ? ` · ${t('study.drafts_count', { count: deck.draftCount })}`
                        : ''}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={deck.dueCount === 0}
                    onClick={() => setMode({ kind: 'review', deckId: deck.id })}
                    aria-label={t('study.study_deck_label', { deck: deck.name })}
                    data-testid="study-deck-go"
                  >
                    {t('study.study_deck')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function NewDeckForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (deck: StudyDeck) => void;
}) {
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const id = React.useId();

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      const deck = await ipc.createStudyDeck(workspaceId, name);
      setName('');
      setError(null);
      onCreated(deck);
    } catch (failure) {
      setError(aiMessage(failure, t('study.load_failed')));
    }
  };

  return (
    <form onSubmit={(event) => void create(event)} className="flex items-end gap-2">
      <div className="flex-1 space-y-1">
        <label htmlFor={id} className="text-xs font-medium text-text-primary">
          {t('study.deck_name')}
        </label>
        <Input
          id={id}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={100}
          data-testid="study-new-deck-name"
        />
      </div>
      <Button
        type="submit"
        variant="secondary"
        disabled={!name.trim()}
        data-testid="study-new-deck"
      >
        {t('study.create_deck')}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-text-primary">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function DeckDetail({
  workspaceId,
  deck,
  deckId,
  onBack,
  onStudy,
  onDeleted,
}: {
  workspaceId: string;
  deck: StudyDeck | null;
  deckId: string;
  onBack: () => void;
  onStudy: () => void;
  onDeleted: () => void;
}) {
  const [cards, setCards] = React.useState<StudyCard[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [generating, setGenerating] = React.useState(false);

  const reload = React.useCallback(async () => {
    try {
      setCards(await ipc.listStudyCards(deckId));
      setError(null);
    } catch (failure) {
      setError(aiMessage(failure, t('study.load_failed')));
    }
  }, [deckId]);

  React.useEffect(() => {
    void reload();
    return onStudyChanged(() => void reload());
  }, [reload]);

  const act = async (run: () => Promise<unknown>) => {
    try {
      await run();
      notifyStudyChanged();
      await reload();
    } catch (failure) {
      setError(aiMessage(failure, t('study.load_failed')));
    }
  };

  const drafts = cards.filter((c) => c.state === 'draft');
  const rest = cards.filter((c) => c.state !== 'draft');

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack} data-testid="study-deck-back">
            ← {t('study.back_to_decks')}
          </Button>
          <h1
            className="mt-1 text-base font-semibold text-text-primary"
            data-testid="study-deck-name"
          >
            {deck?.name ?? ''}
          </h1>
          {deck ? (
            <p className="text-xs text-text-secondary">
              {t('study.deck_counts', { cards: deck.cardCount, due: deck.dueCount })}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            variant="primary"
            disabled={!deck || deck.dueCount === 0}
            onClick={onStudy}
            data-testid="study-deck-study"
          >
            {t('study.study_deck')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => setGenerating(true)}
            data-testid="study-ai-open"
          >
            {t('study.ai_make')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => setConfirmDelete(true)}
            data-testid="study-deck-delete"
          >
            {t('study.delete_deck')}
          </Button>
        </div>
      </header>

      {error ? (
        <p role="alert" className="text-xs text-text-primary">
          {error}
        </p>
      ) : null}

      {drafts.length > 0 ? (
        <section
          aria-labelledby="study-drafts-h"
          className="space-y-2 rounded-lg border border-border p-4"
          data-testid="study-drafts"
        >
          <div className="flex items-center justify-between">
            <h2 id="study-drafts-h" className="text-sm font-medium text-text-primary">
              {t('study.check_before')}
            </h2>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void act(() =>
                  Promise.all(drafts.map((d) => ipc.setStudyCardState(d.id, 'active'))),
                )
              }
              data-testid="study-accept-all"
            >
              {t('study.accept_all')}
            </Button>
          </div>
          <p className="text-xs text-text-secondary">{t('study.check_hint')}</p>
          <ul className="space-y-2">
            {drafts.map((card) => (
              <li
                key={card.id}
                className="rounded-md border border-border p-3"
                data-testid="study-draft"
              >
                <CardText card={card} />
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void act(() => ipc.setStudyCardState(card.id, 'active'))}
                    aria-label={`${t('study.accept')}: ${card.front}`}
                    data-testid="study-accept"
                  >
                    {t('study.accept')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void act(() => ipc.deleteStudyCard(card.id))}
                    aria-label={`${t('study.discard')}: ${card.front}`}
                    data-testid="study-discard"
                  >
                    {t('study.discard')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <AddCardForm
        workspaceId={workspaceId}
        deckId={deckId}
        deckName={deck?.name ?? ''}
        onAdded={() => void act(async () => undefined)}
      />

      <section aria-labelledby="study-cards-h">
        <h2 id="study-cards-h" className="mb-2 text-xs font-medium text-text-secondary">
          {t('study.cards')}
        </h2>
        <ul className="space-y-2" data-testid="study-cards">
          {rest.map((card) => (
            <li
              key={card.id}
              className="rounded-md border border-border bg-surface p-3"
              data-testid="study-card"
            >
              {editing === card.id ? (
                <EditCard
                  card={card}
                  onCancel={() => setEditing(null)}
                  onSave={(front, back) =>
                    void act(async () => {
                      await ipc.updateStudyCard(card.id, front, back);
                      setEditing(null);
                    })
                  }
                />
              ) : (
                <>
                  <CardText card={card} />
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
                    {card.state === 'suspended' ? <span>{t('study.suspended')}</span> : null}
                    {card.reviewCount === 0 && card.state === 'active' ? (
                      <span>{t('study.new_card')}</span>
                    ) : null}
                    {card.dueAt ? (
                      <span>
                        {t('study.next_due', { date: new Date(card.dueAt).toLocaleDateString() })}
                      </span>
                    ) : null}
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => setEditing(card.id)}>
                      {t('study.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void act(() =>
                          ipc.setStudyCardState(
                            card.id,
                            card.state === 'suspended' ? 'active' : 'suspended',
                          ),
                        )
                      }
                    >
                      {card.state === 'suspended' ? t('study.resume') : t('study.suspend')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void act(() => ipc.deleteStudyCard(card.id))}
                      data-testid="study-card-delete"
                    >
                      {t('study.delete_card')}
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <GenerateCardsDialog
        open={generating}
        onOpenChange={setGenerating}
        workspaceId={workspaceId}
        deckId={deckId}
      />

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent data-testid="study-delete-dialog">
          <DialogHeader>
            <DialogTitle>{t('study.delete_deck')}</DialogTitle>
            <DialogDescription>
              {t('study.delete_deck_confirm', { deck: deck?.name ?? '', count: cards.length })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              {t('study.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                void act(async () => {
                  await ipc.deleteStudyDeck(deckId);
                  setConfirmDelete(false);
                  onDeleted();
                })
              }
              data-testid="study-delete-confirm"
            >
              {t('study.confirm_delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CardText({ card }: { card: StudyCard }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium text-text-primary">{card.front}</p>
      <p className="whitespace-pre-wrap text-text-secondary">{card.back}</p>
      {card.choices.length > 0 ? (
        <ul className="list-disc pl-4 text-xs text-text-secondary">
          {card.choices.map((choice) => (
            <li key={choice}>{choice}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-[11px] text-text-secondary">
        {card.aiGenerated ? t('study.ai_label') : ''}
        {card.aiGenerated && card.pageNumber ? ' · ' : ''}
        {card.pageNumber ? t('study.page', { page: card.pageNumber }) : ''}
      </p>
    </div>
  );
}

function AddCardForm({
  workspaceId,
  deckId,
  deckName,
  onAdded,
}: {
  workspaceId: string;
  deckId: string;
  deckName: string;
  onAdded: () => void;
}) {
  const [front, setFront] = React.useState('');
  const [back, setBack] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const frontId = React.useId();
  const backId = React.useId();

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!front.trim() || !back.trim()) return;
    try {
      await ipc.createStudyCard(workspaceId, deckId, front, back);
      setFront('');
      setBack('');
      setError(null);
      onAdded();
    } catch (failure) {
      setError(aiMessage(failure, t('study.load_failed')));
    }
  };

  return (
    <form
      onSubmit={(event) => void add(event)}
      className="space-y-2 rounded-lg border border-border p-4"
      aria-label={t('study.add_card_to', { deck: deckName })}
    >
      <h2 className="text-sm font-medium text-text-primary">{t('study.add_card')}</h2>
      <div className="space-y-1">
        <label htmlFor={frontId} className="text-xs font-medium text-text-primary">
          {t('study.question')}
        </label>
        <Textarea
          id={frontId}
          value={front}
          onChange={(event) => setFront(event.target.value)}
          className="min-h-[56px]"
          data-testid="study-add-front"
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={backId} className="text-xs font-medium text-text-primary">
          {t('study.answer')}
        </label>
        <Textarea
          id={backId}
          value={back}
          onChange={(event) => setBack(event.target.value)}
          className="min-h-[56px]"
          data-testid="study-add-back"
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-text-primary">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="secondary"
        disabled={!front.trim() || !back.trim()}
        data-testid="study-add-save"
      >
        {t('study.save_card')}
      </Button>
    </form>
  );
}

function EditCard({
  card,
  onCancel,
  onSave,
}: {
  card: StudyCard;
  onCancel: () => void;
  onSave: (front: string, back: string) => void;
}) {
  const [front, setFront] = React.useState(card.front);
  const [back, setBack] = React.useState(card.back);
  const frontId = React.useId();
  const backId = React.useId();
  return (
    <div className="space-y-2">
      <label htmlFor={frontId} className="text-xs font-medium text-text-primary">
        {t('study.question')}
      </label>
      <Textarea
        id={frontId}
        value={front}
        onChange={(e) => setFront(e.target.value)}
        className="min-h-[56px]"
      />
      <label htmlFor={backId} className="text-xs font-medium text-text-primary">
        {t('study.answer')}
      </label>
      <Textarea
        id={backId}
        value={back}
        onChange={(e) => setBack(e.target.value)}
        className="min-h-[56px]"
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => onSave(front, back)}
          disabled={!front.trim() || !back.trim()}
        >
          {t('study.save')}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {t('study.cancel')}
        </Button>
      </div>
    </div>
  );
}

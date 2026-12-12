// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ChatMessage, ChatPassage } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../../lib/i18n';

interface ChatMessageViewProps {
  message: ChatMessage;
  /** Opens the source a chip or a passage points to, at its page, with the passage marked. */
  onOpenPassage: (passage: ChatPassage) => void;
}

function declinedReason(message: ChatMessage): string {
  switch (message.declined) {
    case 'weak_retrieval':
      return t('chat.not_supported_weak');
    case 'no_valid_claims':
      return t('chat.not_supported_invalid');
    default:
      return t('chat.not_supported_model');
  }
}

/** One source chip: a button that opens the paper at the page the statement rests on. Its name is
 * the words on it, so a screen reader and a voice command say the same as the eye reads. */
export function SourceChip({
  passage,
  onOpen,
  testId = 'chat-chip',
}: {
  passage: ChatPassage;
  onOpen: (passage: ChatPassage) => void;
  testId?: string;
}) {
  const page = passage.pageNumber;
  const where =
    page !== null
      ? t('chat.source_chip', { item: passage.item, page })
      : t('chat.source_chip_no_page', { item: passage.item });
  const name = passage.highlight ? t('chat.source_chip_highlight', { name: where }) : where;
  return (
    <button
      type="button"
      className="inline-flex max-w-full items-center rounded-md border border-border bg-sidebar/40 px-1.5 py-0.5 text-[11px] text-text-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      title={name}
      data-testid={testId}
      onClick={() => onOpen(passage)}
    >
      <span className="max-w-[16rem] truncate">{name}</span>
    </button>
  );
}

function PassageList({
  message,
  onOpenPassage,
  id,
}: ChatMessageViewProps & {
  id: string;
}) {
  return (
    <ul
      id={id}
      aria-label={t('chat.passages_label')}
      className="mt-2 space-y-2"
      data-testid="chat-passages"
    >
      {message.passages.map((passage) => (
        <li
          key={passage.id}
          className="rounded-md border border-border p-2 text-xs"
          data-testid="chat-passage"
          data-sent={passage.sent ? 'true' : 'false'}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-text-primary">
              {passage.item}
              {passage.pageNumber !== null ? `, p. ${passage.pageNumber}` : ''}
            </span>
            <span className="text-text-secondary">
              {passage.sent ? t('chat.passage_sent') : t('chat.passage_not_sent')}
              {' · '}
              {t('chat.passage_score', { score: passage.score.toFixed(2) })}
            </span>
          </div>
          <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-text-secondary">
            {passage.quote}
          </p>
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => onOpenPassage(passage)}>
            {passage.pageNumber !== null
              ? t('chat.passage_open', { item: passage.item, page: passage.pageNumber })
              : t('chat.passage_open_no_page', { item: passage.item })}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * A question or an answer. An answer is plain text: each statement is followed by chips for the
 * passages it rests on (a statement without one is never shown), and "Show passages" lists
 * everything that was found, sent or not. Nothing in it is rendered as HTML.
 */
export function ChatMessageView({ message, onOpenPassage }: ChatMessageViewProps) {
  const [showPassages, setShowPassages] = React.useState(false);
  const listId = `chat-passages-${message.id}`;

  if (message.role === 'user') {
    return (
      <li className="flex flex-col items-end gap-0.5" data-testid="chat-question">
        <span className="text-[11px] text-text-secondary">{t('chat.you')}</span>
        <p className="max-w-[90%] whitespace-pre-wrap rounded-lg bg-sidebar/60 px-3 py-2 text-sm text-text-primary">
          {message.text}
        </p>
      </li>
    );
  }

  const byId = new Map(message.passages.map((p) => [p.id, p]));
  return (
    <li className="space-y-2" data-testid="chat-answer">
      <span className="text-[11px] text-text-secondary">{t('chat.answer')}</span>
      {message.declined ? (
        <div className="rounded-md border border-border p-3" data-testid="chat-declined">
          <p className="text-sm font-medium text-text-primary">{t('chat.not_supported')}</p>
          <p className="mt-1 text-xs text-text-secondary">{declinedReason(message)}</p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label={t('chat.answer')}>
          {message.claims.map((claim) => (
            <li key={`${claim.text}-${claim.passageIds.join(',')}`} data-testid="chat-claim">
              <p className="whitespace-pre-wrap text-sm text-text-primary">{claim.text}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {claim.passageIds.map((id) => {
                  const passage = byId.get(id);
                  return passage ? (
                    <SourceChip key={id} passage={passage} onOpen={onOpenPassage} />
                  ) : null;
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {message.dropped > 0 && !message.declined ? (
        <p className="text-xs text-text-secondary" data-testid="chat-dropped">
          {message.dropped === 1
            ? t('chat.dropped_one')
            : t('chat.dropped_many', { count: message.dropped })}
        </p>
      ) : null}
      {message.model ? (
        <p className="text-[11px] text-text-secondary">
          {t('chat.model_line', { model: message.model })} {t('chat.ai_generated')}
        </p>
      ) : null}
      {message.passages.length > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showPassages}
            aria-controls={listId}
            onClick={() => setShowPassages((open) => !open)}
          >
            {showPassages
              ? t('chat.hide_passages')
              : t('chat.show_passages', { count: message.passages.length })}
          </Button>
          {showPassages ? (
            <PassageList id={listId} message={message} onOpenPassage={onOpenPassage} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

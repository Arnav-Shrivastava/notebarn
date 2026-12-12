// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ChatMessage, ChatPassage, ChatScope, Preview, ThreadSummary } from '@notebarn/core';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@notebarn/ui';
import { History, MessageSquarePlus } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { AiPreviewDialog } from '../AiPreviewDialog';
import { aiMessage } from '../aiMessage';
import { type ScopeChoice, scopeKey } from './askEvents';
import { ChatHistory } from './ChatHistory';
import { ChatMessageView } from './ChatMessageView';

interface AskSourcesPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  /** Where the panel was opened from: the scope the selector starts on. */
  initialScope: ChatScope;
  /** Every place a question can look, with the one the panel was opened from among them. */
  choices: ScopeChoice[];
  /** Opens the passage's source at its page, with the passage marked. */
  onOpenPassage: (passage: ChatPassage) => void;
}

/**
 * "Ask your sources": a panel beside the work, not over it. Questions are answered only from the
 * person's own library; every statement carries chips for the passages it rests on, and the
 * conversation is kept on this computer.
 */
export function AskSourcesPanel({
  open,
  onOpenChange,
  workspaceId,
  initialScope,
  choices,
  onOpenPassage,
}: AskSourcesPanelProps) {
  const [scopeChoice, setScopeChoice] = React.useState(scopeKey(initialScope));
  const [threadId, setThreadId] = React.useState<string | null>(null);
  const [threadTitle, setThreadTitle] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [question, setQuestion] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [view, setView] = React.useState<'chat' | 'history'>('chat');
  const [threads, setThreads] = React.useState<ThreadSummary[]>([]);
  const [flagged, setFlagged] = React.useState<ThreadSummary[]>([]);
  const [announcement, setAnnouncement] = React.useState('');
  const endRef = React.useRef<HTMLDivElement>(null);

  // Opening the panel from somewhere else starts on that place, in a fresh conversation.
  const initialKey = scopeKey(initialScope);
  React.useEffect(() => {
    if (!open) return;
    setScopeChoice(initialKey);
    setThreadId(null);
    setThreadTitle(null);
    setMessages([]);
    setError(null);
    setView('chat');
  }, [open, initialKey]);

  const reloadThreads = React.useCallback(async () => {
    try {
      const [all, flaggedThreads] = await Promise.all([
        ipc.listAiThreads(workspaceId),
        ipc.listFlaggedAiThreads(workspaceId),
      ]);
      setThreads(all);
      setFlagged(flaggedThreads);
    } catch {
      // The list is a convenience; a failure to read it must not block asking.
    }
  }, [workspaceId]);

  React.useEffect(() => {
    if (open) void reloadThreads();
  }, [open, reloadThreads]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a message is added
  React.useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);

  const chosen = choices.find((c) => c.key === scopeChoice) ?? choices[0];

  const showAnswered = (answer: ChatMessage, question: ChatMessage, thread: ThreadSummary) => {
    setThreadId(thread.id);
    setThreadTitle(thread.title);
    setMessages((previous) => [...previous, question, answer]);
    setQuestion('');
    setAnnouncement(
      answer.declined
        ? t('chat.announce_declined')
        : t('chat.announce_answer', { count: answer.claims.length }),
    );
    void reloadThreads();
  };

  const ask = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy || !chosen) return;
    setBusy(true);
    setError(null);
    setAnnouncement('');
    try {
      const outcome = await ipc.askSources(workspaceId, chosen.scope, text, threadId);
      if (outcome.status === 'needs_consent') setPreview(outcome.preview);
      else showAnswered(outcome.answer, outcome.question, outcome.thread);
    } catch (failure) {
      setError(aiMessage(failure, t('chat.error_prefix')));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (dontAskAgain: boolean) => {
    if (!preview) return;
    setBusy(true);
    try {
      const outcome = await ipc.confirmAiChat(preview.id, dontAskAgain);
      setPreview(null);
      if (outcome.status === 'answered') {
        showAnswered(outcome.answer, outcome.question, outcome.thread);
      }
    } catch (failure) {
      setPreview(null);
      setError(aiMessage(failure, t('chat.error_prefix')));
    } finally {
      setBusy(false);
    }
  };

  const cancelPreview = () => {
    if (preview) void ipc.cancelAiPreview(preview.id);
    setPreview(null);
  };

  const openThread = async (thread: ThreadSummary) => {
    try {
      const loaded = await ipc.getAiThread(thread.id);
      setThreadId(thread.id);
      setThreadTitle(thread.title);
      setMessages(loaded.messages);
      setScopeChoice(scopeKey(thread.scope));
      setError(null);
      setView('chat');
    } catch (failure) {
      setError(aiMessage(failure, t('chat.error_prefix')));
    }
  };

  const newConversation = () => {
    setThreadId(null);
    setThreadTitle(null);
    setMessages([]);
    setError(null);
    setView('chat');
  };

  // Deleting the open conversation empties the panel but leaves the list in view.
  const deleted = (ids: string[]) => {
    if (threadId && ids.includes(threadId)) {
      setThreadId(null);
      setThreadTitle(null);
      setMessages([]);
    }
  };

  // A conversation keeps the scope it started with; the selector is for new ones.
  const scopeLocked = threadId !== null;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-3 p-4 sm:max-w-md"
          data-testid="ask-sources-panel"
          // The panel sits beside the reader and the page, so clicking them must not close it.
          onInteractOutside={(event) => event.preventDefault()}
        >
          <SheetHeader>
            <SheetTitle>{t('chat.title')}</SheetTitle>
            <SheetDescription>{t('chat.description')}</SheetDescription>
          </SheetHeader>

          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="chat-scope" className="mb-1 block text-xs font-medium">
                {t('chat.scope_label')}
              </label>
              <select
                id="chat-scope"
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
                value={chosen?.key ?? ''}
                disabled={scopeLocked}
                onChange={(event) => setScopeChoice(event.target.value)}
                data-testid="chat-scope"
              >
                {choices.map((choice) => (
                  <option key={choice.key} value={choice.key}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setView(view === 'history' ? 'chat' : 'history')}
              aria-pressed={view === 'history'}
              data-testid="chat-history-toggle"
            >
              <History className="h-4 w-4" aria-hidden="true" />
              {view === 'history' ? t('chat.back_to_chat') : t('chat.history')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={newConversation}
              disabled={messages.length === 0 && view === 'chat'}
            >
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
              {t('chat.new')}
            </Button>
          </div>

          {view === 'history' ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ChatHistory
                workspaceId={workspaceId}
                threads={threads}
                flagged={flagged}
                activeId={threadId}
                onOpen={(thread) => void openThread(thread)}
                onChanged={() => void reloadThreads()}
                onDeleted={deleted}
                onError={setError}
              />
            </div>
          ) : (
            <div
              className="min-h-0 flex-1 overflow-y-auto"
              // A scrollable region must be reachable by keyboard.
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable conversation
              tabIndex={0}
              role="region"
              aria-label={threadTitle ?? t('chat.title')}
            >
              <ol className="space-y-4 pr-1">
                {messages.map((message) => (
                  <ChatMessageView
                    key={message.id}
                    message={message}
                    onOpenPassage={onOpenPassage}
                  />
                ))}
              </ol>
              <div ref={endRef} />
            </div>
          )}

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-border p-2 text-xs text-text-primary"
              data-testid="chat-error"
            >
              {error}
            </p>
          ) : null}

          {view === 'chat' ? (
            <form onSubmit={(event) => void ask(event)} className="space-y-2">
              <label htmlFor="chat-question" className="block text-xs font-medium">
                {t('chat.question_label')}
              </label>
              <Textarea
                id="chat-question"
                rows={2}
                value={question}
                placeholder={t('chat.question_placeholder')}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                data-testid="chat-question"
              />
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-text-secondary">{t('chat.history_note')}</p>
                <Button type="submit" size="sm" disabled={busy || question.trim() === ''}>
                  {busy ? t('chat.asking') : t('chat.ask')}
                </Button>
              </div>
            </form>
          ) : null}

          {/* Said once, politely, when an answer arrives. */}
          <div role="status" aria-live="polite" className="sr-only" data-testid="chat-live">
            {announcement}
          </div>
        </SheetContent>
      </Sheet>

      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAskAgain) => void confirm(dontAskAgain)}
        onCancel={cancelPreview}
      />
    </>
  );
}

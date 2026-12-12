// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ThreadSummary } from '@notebarn/core';
import { Button, Input } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { aiMessage } from '../aiMessage';

interface ChatHistoryProps {
  workspaceId: string;
  threads: ThreadSummary[];
  /** Conversations that sent something now marked No AI. */
  flagged: ThreadSummary[];
  activeId: string | null;
  onOpen: (thread: ThreadSummary) => void;
  /** Called after a rename or a delete, so the list is read again. */
  onChanged: () => void;
  /** The open conversation was deleted. */
  onDeleted: (ids: string[]) => void;
  onError: (message: string) => void;
}

type Confirming = { kind: 'one'; id: string } | { kind: 'all' } | null;

/**
 * The conversations kept on this computer: open, rename, delete one or all, and, when something
 * they used has since been marked No AI, delete those.
 */
export function ChatHistory({
  workspaceId,
  threads,
  flagged,
  activeId,
  onOpen,
  onChanged,
  onDeleted,
  onError,
}: ChatHistoryProps) {
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState('');
  const [confirming, setConfirming] = React.useState<Confirming>(null);

  const run = async (work: () => Promise<void>) => {
    try {
      await work();
      onChanged();
    } catch (error) {
      onError(aiMessage(error, t('chat.error_prefix')));
    }
  };

  return (
    <div className="space-y-3" data-testid="chat-history">
      <p className="text-xs text-text-secondary">{t('chat.history_note')}</p>

      {flagged.length > 0 ? (
        <div className="rounded-md border border-border p-2 text-xs" data-testid="chat-flagged">
          <p className="text-text-primary">
            {flagged.length === 1
              ? t('chat.flagged_notice_one')
              : t('chat.flagged_notice', { count: flagged.length })}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() =>
              void run(async () => {
                await ipc.deleteFlaggedAiThreads(workspaceId);
                onDeleted(flagged.map((thread) => thread.id));
              })
            }
          >
            {t('chat.flagged_delete')}
          </Button>
        </div>
      ) : null}

      {threads.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('chat.history_empty')}</p>
      ) : (
        <ul className="space-y-1">
          {threads.map((thread) => (
            <li
              key={thread.id}
              className="rounded-md border border-border p-2"
              data-testid="chat-thread"
            >
              {renaming === thread.id ? (
                <form
                  className="flex gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      await ipc.renameAiThread(thread.id, draft);
                      setRenaming(null);
                    });
                  }}
                >
                  <Input
                    aria-label={t('chat.rename_label')}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    autoFocus
                  />
                  <Button type="submit" size="sm">
                    {t('chat.rename_save')}
                  </Button>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate rounded-sm text-left text-sm text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-current={thread.id === activeId ? 'true' : undefined}
                    aria-label={t('chat.history_open', { title: thread.title })}
                    onClick={() => onOpen(thread)}
                  >
                    {thread.title}
                  </button>
                  <span className="shrink-0 text-[11px] text-text-secondary">
                    {new Date(thread.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              )}
              {renaming !== thread.id ? (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenaming(thread.id);
                      setDraft(thread.title);
                    }}
                  >
                    {t('chat.rename')}
                  </Button>
                  {confirming?.kind === 'one' && confirming.id === thread.id ? (
                    <>
                      <span className="text-xs text-text-secondary">
                        {t('chat.delete_confirm')}
                      </span>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() =>
                          void run(async () => {
                            await ipc.deleteAiThread(thread.id);
                            setConfirming(null);
                            onDeleted([thread.id]);
                          })
                        }
                      >
                        {t('chat.delete_yes')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                        {t('chat.delete_no')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirming({ kind: 'one', id: thread.id })}
                    >
                      {t('chat.delete')}
                    </Button>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {threads.length > 1 ? (
        confirming?.kind === 'all' ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-text-secondary">
              {t('chat.delete_all_confirm', { count: threads.length })}
            </span>
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                void run(async () => {
                  await ipc.deleteAllAiThreads(workspaceId);
                  setConfirming(null);
                  onDeleted(threads.map((thread) => thread.id));
                })
              }
            >
              {t('chat.delete_yes')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
              {t('chat.delete_no')}
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirming({ kind: 'all' })}>
            {t('chat.delete_all')}
          </Button>
        )
      ) : null}
    </div>
  );
}

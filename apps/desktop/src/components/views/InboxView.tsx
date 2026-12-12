// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { InboxItem } from '@notebarn/core';
import { Button, EmptyState, Tabs, TabsContent, TabsList, TabsTrigger } from '@notebarn/ui';
import { Inbox } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { onInboxChanged } from '../../lib/inbox';
import { fileAsPage, fileAsReference, fileAsTask } from '../../lib/inboxFiling';
import { ipc } from '../../lib/ipc';

type Status = 'new' | 'filed' | 'dismissed';

const KIND_LABEL: Record<string, string> = {
  note: t('inboxView.note'),
  task: t('inboxView.task'),
  link: t('inboxView.link'),
  doi: 'DOI',
};

const FILED_LABEL: Record<string, string> = {
  task: t('inboxView.made_into_a_task'),
  page: t('inboxView.made_into_a_page'),
  reference: t('inboxView.added_to_your_library'),
};

interface InboxViewProps {
  workspaceId: string;
  /** Called after a capture becomes a page, so the sidebar can show it. */
  onPageCreated: (pageId: string) => void;
}

function whenText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Review what was captured, and turn each item into a task, a page or a reference. */
export function InboxView({ workspaceId, onPageCreated }: InboxViewProps) {
  const [status, setStatus] = React.useState<Status>('new');
  const [items, setItems] = React.useState<InboxItem[]>([]);
  const [editing, setEditing] = React.useState<{ id: string; text: string } | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    ipc
      .listInboxItems(workspaceId, status)
      .then(setItems)
      .catch(() => setError(t('inboxView.could_not_load_the_inbox_close')));
  }, [workspaceId, status]);

  React.useEffect(() => {
    load();
    return onInboxChanged(load);
  }, [load]);

  const run = async (item: InboxItem, action: () => Promise<string | null>) => {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (e) {
      setError(
        e instanceof Error && e.message ? e.message : t('inboxView.that_did_not_work_the_item'),
      );
    } finally {
      setBusyId(null);
      load();
    }
  };

  const saveEdit = async (item: InboxItem) => {
    if (!editing) return;
    await run(item, async () => {
      await ipc.updateInboxItem(item.id, { body: editing.text });
      setEditing(null);
      return null;
    });
  };

  const renderItem = (item: InboxItem) => {
    const busy = busyId === item.id;
    const isEditing = editing?.id === item.id;
    return (
      <li
        key={item.id}
        data-testid="inbox-item"
        data-kind={item.kind}
        className="rounded-md border border-[var(--border)] p-3"
      >
        <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-tertiary)]">
          <span className="rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[var(--text-secondary)]">
            {KIND_LABEL[item.kind] ?? item.kind}
          </span>
          <time dateTime={item.createdAt}>{whenText(item.createdAt)}</time>
        </div>
        {isEditing && editing ? (
          <textarea
            aria-label={t('inboxView.edit_captured_text')}
            value={editing.text}
            onChange={(e) => setEditing({ id: item.id, text: e.target.value })}
            rows={3}
            className="w-full rounded-md border border-[var(--border)] bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          />
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-[var(--text-primary)]">
            {item.body}
          </p>
        )}
        {status === 'new' ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {isEditing ? (
              <>
                <Button size="sm" disabled={busy} onClick={() => saveEdit(item)}>
                  {t('inboxView.save_changes')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  {t('inboxView.cancel')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    run(item, async () => {
                      await fileAsTask(item);
                      return t('inboxView.made_a_task_find_it_in');
                    })
                  }
                >
                  {t('inboxView.make_a_task')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    run(item, async () => {
                      const page = await fileAsPage(item);
                      onPageCreated(page.id);
                      return t('inboxView.made_a_page_it_is_in');
                    })
                  }
                >
                  {t('inboxView.make_a_page')}
                </Button>
                {item.kind === 'link' || item.kind === 'doi' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => run(item, async () => (await fileAsReference(item)).message)}
                  >
                    {t('inboxView.add_to_library')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ id: item.id, text: item.body })}
                >
                  {t('inboxView.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    run(item, async () => {
                      await ipc.dismissInboxItem(item.id);
                      return t('inboxView.set_aside_you_can_put_it');
                    })
                  }
                >
                  {t('inboxView.set_aside')}
                </Button>
              </>
            )}
          </div>
        ) : status === 'dismissed' ? (
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                run(item, async () => {
                  await ipc.restoreInboxItem(item.id);
                  return null;
                })
              }
            >
              {t('inboxView.put_back')}
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[var(--text-secondary)]">
            {FILED_LABEL[item.filedType ?? ''] ?? t('inboxView.filed')}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto h-full w-full max-w-3xl overflow-y-auto p-8" data-testid="inbox-view">
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">{t('inboxView.inbox')}</h1>
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        {t('inboxView.things_you_captured_quickly_turn_each')}
      </p>
      <Tabs value={status} onValueChange={(v) => setStatus(v as Status)}>
        <TabsList>
          <TabsTrigger value="new">{t('inboxView.to_file')}</TabsTrigger>
          <TabsTrigger value="filed">{t('inboxView.filed')}</TabsTrigger>
          <TabsTrigger value="dismissed">{t('inboxView.set_aside')}</TabsTrigger>
        </TabsList>
        {notice ? (
          <p role="status" className="mt-3 text-sm text-[var(--text-secondary)]">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        {(['new', 'filed', 'dismissed'] as Status[]).map((tab) => (
          <TabsContent key={tab} value={tab} className="mt-4">
            {items.length === 0 ? (
              <EmptyState
                icon={<Inbox className="h-8 w-8 text-accent" />}
                title={
                  tab === 'new'
                    ? t('inboxView.your_inbox_is_empty')
                    : tab === 'filed'
                      ? t('inboxView.nothing_filed_yet')
                      : t('inboxView.nothing_set_aside')
                }
                description={
                  tab === 'new'
                    ? t('inboxView.press_ctrl_shift_space_cmd_shift')
                    : t('inboxView.items_you_file_or_set_aside')
                }
              />
            ) : (
              <ul className="space-y-3">{items.map(renderItem)}</ul>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

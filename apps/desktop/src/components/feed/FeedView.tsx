// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { FeedItem, FeedItemState, Follow, FollowRunSummary } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { BookCheck } from 'lucide-react';
import * as React from 'react';
import { notifyFeedChanged } from '../../lib/feedEvents';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { authorsText, doiUrl, whenText } from '../discovery/format';
import { errorMessage } from '../integrity/errorMessage';
import { FollowDialog, type FollowStart } from './FollowDialog';

type StateFilter = 'active' | FeedItemState;

const STATE_OPTIONS: { value: StateFilter; label: MessageKey }[] = [
  { value: 'active', label: 'feed.state_active' },
  { value: 'new', label: 'feed.state_new' },
  { value: 'seen', label: 'feed.state_seen' },
  { value: 'saved', label: 'feed.state_saved' },
  { value: 'dismissed', label: 'feed.state_dismissed' },
];

function summaryText(summary: FollowRunSummary, follows: Follow[]): string {
  const parts: string[] = [];
  if (summary.checked === 0) return t('feed.no_follows');
  for (const [id, count] of Object.entries(summary.baselines)) {
    const label = follows.find((f) => f.id === id)?.label ?? '';
    parts.push(t('feed.baseline', { count, label }));
  }
  parts.push(
    summary.newPapers === 0
      ? t('feed.run_none', { checked: summary.checked })
      : t('feed.run_new', { checked: summary.checked, count: summary.newPapers }),
  );
  if (summary.stopped === 'allowance_used') parts.push(t('feed.stopped_allowance'));
  if (summary.stopped === 'offline') parts.push(t('feed.stopped_offline'));
  if (summary.stopped === 'slow_down') parts.push(t('feed.stopped_slow_down'));
  return parts.join(' ');
}

/**
 * The Feed: what the follows found. It is read from this computer, so it works offline. J and K
 * move between papers, A adds the paper to the library and D dismisses it.
 */
export function FeedView({ workspaceId }: { workspaceId: string }) {
  const [follows, setFollows] = React.useState<Follow[]>([]);
  const [items, setItems] = React.useState<FeedItem[]>([]);
  const [followId, setFollowId] = React.useState('');
  const [stateFilter, setStateFilter] = React.useState<StateFilter>('active');
  const [heldDois, setHeldDois] = React.useState<Set<string>>(new Set());
  const [addedIds, setAddedIds] = React.useState<Set<string>>(new Set());
  const [active, setActive] = React.useState(0);
  const [checking, setChecking] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [follow, setFollow] = React.useState<FollowStart | null>(null);
  const listRef = React.useRef<HTMLDivElement>(null);

  const reload = React.useCallback(async () => {
    const [list, feed, library] = await Promise.all([
      ipc.followList(workspaceId),
      ipc.feedList(workspaceId, {
        followId: followId || undefined,
        state: stateFilter === 'active' ? undefined : stateFilter,
      }),
      ipc.listItems(workspaceId),
    ]);
    setFollows(list);
    setItems(stateFilter === 'active' ? feed.filter((i) => i.state !== 'dismissed') : feed);
    setHeldDois(new Set(library.map((i) => i.doi?.toLowerCase()).filter((d): d is string => !!d)));
  }, [workspaceId, followId, stateFilter]);

  React.useEffect(() => {
    void reload().catch((error) => setProblem(errorMessage(error)));
  }, [reload]);

  React.useEffect(() => {
    setActive((i) => Math.min(i, Math.max(items.length - 1, 0)));
  }, [items.length]);

  const focusItem = (index: number) => {
    setActive(index);
    const node = listRef.current?.querySelectorAll<HTMLElement>('[data-feed-item]')[index];
    node?.focus();
  };

  const setState = async (item: FeedItem, state: FeedItemState) => {
    try {
      await ipc.feedSetState(item.id, state);
      await reload();
      notifyFeedChanged();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const add = async (item: FeedItem) => {
    setProblem(null);
    try {
      await ipc.discoveryAddWork(workspaceId, null, 'unrelated', {
        openalexId: item.openalexId,
        doi: item.doi,
        title: item.title,
        authors: item.authors,
        year: item.year,
        venue: item.venue,
        citedByCount: 0,
      });
      setAddedIds((ids) => new Set(ids).add(item.id));
      if (item.state === 'new') await ipc.feedSetState(item.id, 'seen');
      await reload();
      notifyFeedChanged();
    } catch (error) {
      setProblem(`${t('feed.add_failed')} ${errorMessage(error)}`);
    }
  };

  const checkNow = async (id?: string) => {
    setChecking(true);
    setProblem(null);
    setStatus(null);
    try {
      const summary = await ipc.followCheckNow(workspaceId, id ?? null);
      const list = await ipc.followList(workspaceId);
      setStatus(summaryText(summary, list));
      await reload();
      notifyFeedChanged();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setChecking(false);
    }
  };

  const markAllSeen = async () => {
    try {
      await ipc.feedMarkAllSeen(workspaceId);
      await reload();
      notifyFeedChanged();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const mute = async (item: FeedItem) => {
    try {
      await ipc.followSetEnabled(item.followId, false);
      setStatus(t('feed.muted', { label: item.followLabel }));
      await reload();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const item = items[active];
    if (key === 'j') {
      event.preventDefault();
      focusItem(Math.min(active + 1, items.length - 1));
    } else if (key === 'k') {
      event.preventDefault();
      focusItem(Math.max(active - 1, 0));
    } else if (key === 'a' && item) {
      event.preventDefault();
      void add(item);
    } else if (key === 'd' && item) {
      event.preventDefault();
      void setState(item, 'dismissed');
    }
  };

  const newCount = items.filter((i) => i.state === 'new').length;
  return (
    <div
      className="mx-auto flex h-full w-full max-w-3xl flex-col gap-3 overflow-y-auto px-6 py-6"
      data-testid="feed-view"
    >
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold text-[var(--text-primary)]">{t('feed.title')}</h1>
        <p className="text-sm text-[var(--text-secondary)]">{t('feed.intro')}</p>
        <p className="text-xs text-[var(--text-secondary)]" data-testid="feed-no-email">
          {t('follow.no_email')}
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-secondary)]">
          {t('feed.filter_follow')}
          <select
            value={followId}
            onChange={(e) => setFollowId(e.target.value)}
            className="h-8 rounded border border-[var(--border)] bg-transparent px-1 text-xs text-[var(--text-primary)]"
            data-testid="feed-filter-follow"
          >
            <option value="">{t('feed.all_follows')}</option>
            {follows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-secondary)]">
          {t('feed.filter_state')}
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as StateFilter)}
            className="h-8 rounded border border-[var(--border)] bg-transparent px-1 text-xs text-[var(--text-primary)]"
            data-testid="feed-filter-state"
          >
            {STATE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="secondary"
          size="sm"
          disabled={checking || follows.length === 0}
          onClick={() => void checkNow()}
          data-testid="feed-check-now"
        >
          {checking ? t('feed.checking') : t('feed.check_all')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={newCount === 0}
          onClick={() => void markAllSeen()}
          data-testid="feed-mark-all-seen"
        >
          {t('feed.mark_all_seen')}
        </Button>
      </div>

      <p className="text-xs text-[var(--text-secondary)]" data-testid="feed-help">
        {t('feed.help')} {t('feed.offline_note')}
      </p>
      {status && (
        <p role="status" className="text-sm text-[var(--text-primary)]" data-testid="feed-status">
          {status}
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="rounded border border-[var(--border-strong)] p-2 text-sm"
          data-testid="feed-problem"
        >
          {problem}
        </p>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]" data-testid="feed-empty">
          {follows.length === 0 ? t('feed.no_follows') : t('feed.empty')}
        </p>
      ) : (
        <div
          ref={listRef}
          role="list"
          aria-label={t('feed.list_label')}
          className="flex flex-col gap-2"
          data-testid="feed-list"
          onKeyDown={onKeyDown}
        >
          {items.map((item, index) => {
            const held = item.doi ? heldDois.has(item.doi.toLowerCase()) : false;
            const firstAuthor = item.authors.find((a) => a.openalexId);
            const meta = [
              authorsText({ ...item, citedByCount: 0 }),
              item.year ? String(item.year) : '',
              item.venue ?? '',
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <article
                key={item.id}
                role="listitem"
                data-feed-item
                data-testid="feed-item"
                data-state={item.state}
                tabIndex={index === active ? 0 : -1}
                onFocus={() => setActive(index)}
                aria-label={item.title}
                className="flex flex-col gap-1 rounded border border-[var(--border)] bg-[var(--bg-card)] p-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-medium leading-snug text-[var(--text-primary)]">
                    {item.title}
                  </h2>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.state === 'new' && (
                      <span className="rounded border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px]">
                        {t('feed.new_badge')}
                      </span>
                    )}
                    {(held || addedIds.has(item.id)) && (
                      <span
                        data-testid="in-library-badge"
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                      >
                        <BookCheck className="h-3 w-3" aria-hidden="true" />
                        {t('feed.in_library')}
                      </span>
                    )}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{meta}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {item.followLabel === 'A follow you deleted'
                    ? t('feed.deleted_follow')
                    : t('feed.found_by', { label: item.followLabel })}
                  {' · '}
                  {whenText(item.firstSeenAt)}
                </p>
                {item.abstractSnippet && (
                  <p className="text-xs text-[var(--text-secondary)]">{item.abstractSnippet}</p>
                )}
                <div className="flex flex-wrap items-center gap-1">
                  {item.doi && (
                    <a
                      href={doiUrl(item.doi)}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex h-7 items-center rounded px-2 text-xs text-[var(--accent)] underline hover:bg-[var(--bg-hover)]"
                    >
                      {t('explore.open_doi')}
                      <span className="sr-only"> {item.title}</span>
                    </a>
                  )}
                  {!(held || addedIds.has(item.id)) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void add(item)}
                      aria-label={`${t('explore.add')}: ${item.title}`}
                      data-testid="feed-add"
                    >
                      {t('explore.add')}
                    </Button>
                  )}
                  {item.state === 'saved' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void setState(item, 'seen')}
                      aria-label={`${t('feed.unsave')}: ${item.title}`}
                    >
                      {t('feed.unsave')}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void setState(item, 'saved')}
                      aria-label={`${t('feed.save')}: ${item.title}`}
                      data-testid="feed-save"
                    >
                      {t('feed.save')}
                    </Button>
                  )}
                  {item.state === 'dismissed' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void setState(item, 'seen')}
                      aria-label={`${t('feed.restore')}: ${item.title}`}
                    >
                      {t('feed.restore')}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void setState(item, 'dismissed')}
                      aria-label={`${t('feed.dismiss')}: ${item.title}`}
                      data-testid="feed-dismiss"
                    >
                      {t('feed.dismiss')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => void mute(item)}
                    aria-label={`${t('feed.mute')}: ${item.followLabel}`}
                    data-testid="feed-mute"
                  >
                    {t('feed.mute')}
                  </Button>
                  {firstAuthor?.openalexId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        setFollow({
                          kind: 'author',
                          label: firstAuthor.name,
                          openalexId: firstAuthor.openalexId,
                        })
                      }
                      aria-label={`${t('feed.follow_author')}: ${firstAuthor.name}`}
                    >
                      {t('feed.follow_author')}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <FollowDialog
        open={follow !== null}
        onOpenChange={(open) => {
          if (!open) setFollow(null);
        }}
        workspaceId={workspaceId}
        start={follow}
        onCreated={() => void reload()}
      />
    </div>
  );
}

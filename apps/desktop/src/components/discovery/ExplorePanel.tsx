// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  DiscoveryAnswer,
  DiscoveryCitedBySort,
  DiscoveryDirection,
  DiscoveryPlan,
  DiscoverySection,
  DiscoveryWork,
} from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { useVirtualizer } from '@tanstack/react-virtual';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { FollowDialog, type FollowStart } from '../feed/FollowDialog';
import { CheckReferencesDialog } from '../integrity/CheckReferencesDialog';
import { errorMessage } from '../integrity/errorMessage';
import { VerificationResultsDialog } from '../integrity/VerificationResultsDialog';
import { planShare, whenText } from './format';
import { NeighbourhoodGraph } from './NeighbourhoodGraph';
import { noteSinglePaperNoticeSeen, singlePaperNoticeDue } from './planGate';
import { WorkRow } from './WorkRow';

type ListSection = DiscoverySection;
type View = ListSection | 'graph';

const SECTIONS: {
  id: View;
  label: 'explore.cites' | 'explore.cited_by' | 'explore.related' | 'explore.graph';
}[] = [
  { id: 'cites', label: 'explore.cites' },
  { id: 'cited_by', label: 'explore.cited_by' },
  { id: 'related', label: 'explore.related' },
  { id: 'graph', label: 'explore.graph' },
];

const DIRECTION: Record<ListSection, DiscoveryDirection> = {
  cites: 'cited_by_paper',
  cited_by: 'cites_paper',
  related: 'unrelated',
};

interface Loaded {
  works: DiscoveryWork[];
  inLibrary: DiscoveryAnswer['inLibrary'];
  total?: number;
  page: number;
  hasMore: boolean;
  fetchedAt: string;
  fromCache: boolean;
  stale: boolean;
  leftOut: number;
  sort: DiscoveryCitedBySort;
}

const ROW_ESTIMATE = 112;

/**
 * The Explore tab of a paper: what it cites, what cites it and what is related, from OpenAlex.
 * Nothing is asked until the person has seen what is sent and pressed the button, and then only
 * for the list they open.
 */
export function ExplorePanel({
  workspaceId,
  referenceId,
  title,
  hasDoi,
  onShowCitedHere,
  onOpenReference,
}: {
  workspaceId: string;
  referenceId: string;
  title: string;
  hasDoi: boolean;
  /** Opens the existing "what this paper cites that I don't have" view. */
  onShowCitedHere?: () => void;
  onOpenReference?: (referenceId: string) => void;
}) {
  const [plan, setPlan] = React.useState<DiscoveryPlan | null>(null);
  const [noticeDue, setNoticeDue] = React.useState(() => singlePaperNoticeDue());
  const [dontAsk, setDontAsk] = React.useState(false);
  const [view, setView] = React.useState<View>('cites');
  const [lists, setLists] = React.useState<Partial<Record<ListSection, Loaded>>>({});
  const [loading, setLoading] = React.useState<ListSection | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<'most_cited' | 'newest'>('most_cited');
  const [filter, setFilter] = React.useState('');
  const [adding, setAdding] = React.useState<string | null>(null);
  const [addedIds, setAddedIds] = React.useState<Record<string, string>>({});
  const [follow, setFollow] = React.useState<FollowStart | null>(null);
  const [checkOpen, setCheckOpen] = React.useState(false);
  const [resultsOpen, setResultsOpen] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // What would be sent is worked out on this computer: no request.
  React.useEffect(() => {
    let live = true;
    void ipc.discoveryPlan('paper', 1).then((p) => {
      if (live) setPlan(p);
    });
    return () => {
      live = false;
    };
  }, []);

  const load = React.useCallback(
    async (
      section: ListSection,
      options: { page?: number; sort?: DiscoveryCitedBySort; refresh?: boolean } = {},
    ) => {
      setLoading(section);
      setProblem(null);
      try {
        const answer = await ipc.discoveryExplore(workspaceId, { referenceId }, section, options);
        setLists((current) => {
          const page = answer.list.page;
          const before = current[section];
          const keep = page > 1 && before ? before.works : [];
          return {
            ...current,
            [section]: {
              works: [...keep, ...answer.list.works],
              inLibrary: { ...(page > 1 && before ? before.inLibrary : {}), ...answer.inLibrary },
              total: answer.list.total,
              page,
              hasMore: answer.list.hasMore,
              fetchedAt: answer.list.fetchedAt,
              fromCache: answer.list.fromCache,
              stale: answer.list.stale,
              leftOut: answer.list.leftOut,
              sort: options.sort ?? 'most_cited',
            },
          };
        });
      } catch (error) {
        // A list shown before stays; the reason sits above it.
        setProblem(errorMessage(error));
      } finally {
        setLoading(null);
      }
    },
    [workspaceId, referenceId],
  );

  // Opening a list asks for it once. The notice has been accepted by then.
  React.useEffect(() => {
    if (noticeDue || !hasDoi || view === 'graph') return;
    if (lists[view] || loading === view) return;
    void load(view, { sort: view === 'cited_by' ? sort : undefined });
  }, [noticeDue, hasDoi, view, lists, loading, load, sort]);

  const accept = () => {
    noteSinglePaperNoticeSeen(dontAsk);
    setNoticeDue(false);
  };

  const current = view === 'graph' ? undefined : lists[view];

  const shown = React.useMemo(() => {
    if (!current) return [];
    const words = filter.trim().toLowerCase();
    let works = current.works;
    if (words) {
      works = works.filter((w) =>
        [w.title, w.venue ?? '', ...w.authors.map((a) => a.name)]
          .join(' ')
          .toLowerCase()
          .includes(words),
      );
    }
    if (view !== 'cited_by') {
      works = [...works].sort((a, b) =>
        sort === 'newest'
          ? (b.year ?? 0) - (a.year ?? 0) || b.citedByCount - a.citedByCount
          : b.citedByCount - a.citedByCount,
      );
    }
    return works;
  }, [current, filter, sort, view]);

  const virtualizer = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: 6,
  });

  const changeSort = (next: 'most_cited' | 'newest') => {
    setSort(next);
    if (view === 'cited_by') void load('cited_by', { sort: next });
  };

  const add = async (work: DiscoveryWork) => {
    if (view === 'graph') return;
    setAdding(work.openalexId);
    setMessage(null);
    try {
      const result = await ipc.discoveryAddWork(workspaceId, referenceId, DIRECTION[view], work);
      setAddedIds((ids) => ({ ...ids, [work.openalexId]: result.referenceId }));
      setMessage(t('explore.added'));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setAdding(null);
    }
  };

  if (!hasDoi) {
    return (
      <div className="flex flex-col gap-3 text-xs" data-testid="explore-no-doi">
        <p className="text-[var(--text-secondary)]">{t('explore.no_doi')}</p>
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCheckOpen(true)}
            data-testid="explore-find-by-title"
          >
            {t('explore.find_by_title')}
          </Button>
        </div>
        <CheckReferencesDialog
          open={checkOpen}
          onOpenChange={setCheckOpen}
          workspaceId={workspaceId}
          selectedIds={[referenceId]}
          collection={null}
          onShowResults={() => setResultsOpen(true)}
        />
        <VerificationResultsDialog
          open={resultsOpen}
          onOpenChange={setResultsOpen}
          workspaceId={workspaceId}
          onOpenReference={(id) => onOpenReference?.(id)}
        />
      </div>
    );
  }

  if (noticeDue) {
    return (
      <div className="flex flex-col gap-3 text-xs" data-testid="explore-notice">
        <p data-testid="explore-before" className="text-[var(--text-primary)]">
          {plan
            ? t('explore.before', { requests: plan.requests, share: planShare(plan) })
            : t('explore.loading')}
        </p>
        <label className="flex items-center gap-2 text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={dontAsk}
            onChange={(e) => setDontAsk(e.target.checked)}
            data-testid="explore-dont-ask"
          />
          {t('explore.dont_ask')}
        </label>
        <div>
          <Button size="sm" disabled={!plan} onClick={accept} data-testid="explore-go">
            {t('explore.show_lists')}
          </Button>
        </div>
      </div>
    );
  }

  const age = current
    ? current.fromCache
      ? t('explore.saved_answer', { when: whenText(current.fetchedAt) })
      : t('explore.asked', { when: whenText(current.fetchedAt) })
    : null;

  return (
    <div className="flex flex-col gap-3 text-xs" data-testid="explore-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t('explore.lists_label')} className="flex gap-1">
          {SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              role="tab"
              id={`explore-tab-${section.id}`}
              aria-selected={view === section.id}
              aria-controls="explore-body"
              data-testid={`explore-tab-${section.id}`}
              onClick={() => setView(section.id)}
              className={`rounded px-2 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                view === section.id
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] underline underline-offset-4'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {t(section.label)}
              {section.id !== 'graph' && lists[section.id]?.total !== undefined
                ? ` (${lists[section.id]?.total})`
                : ''}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={() => setFollow({ kind: 'seed', label: title, referenceId })}
            data-testid="explore-follow-cites"
          >
            {t('explore.follow_cites')}
          </Button>
          {onShowCitedHere && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={onShowCitedHere}
              data-testid="explore-cited-here"
            >
              {t('explore.cited_here')}
            </Button>
          )}
        </div>
      </div>

      <div
        id="explore-body"
        role="tabpanel"
        aria-labelledby={`explore-tab-${view}`}
        className="flex flex-col gap-2"
      >
        {view === 'graph' ? (
          <NeighbourhoodGraph
            workspaceId={workspaceId}
            referenceId={referenceId}
            title={title}
            onFollowAuthor={(author) =>
              setFollow({ kind: 'author', label: author.name, openalexId: author.openalexId })
            }
          />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-secondary)]">
                {t('explore.filter')}
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="h-7 w-44 rounded border border-[var(--border)] bg-transparent px-2 text-xs text-[var(--text-primary)]"
                  data-testid="explore-filter"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-secondary)]">
                {t('explore.sort')}
                <select
                  value={sort}
                  onChange={(e) => changeSort(e.target.value as 'most_cited' | 'newest')}
                  className="h-7 rounded border border-[var(--border)] bg-transparent px-1 text-xs text-[var(--text-primary)]"
                  data-testid="explore-sort"
                >
                  <option value="most_cited">{t('explore.sort_most_cited')}</option>
                  <option value="newest">{t('explore.sort_newest')}</option>
                </select>
              </label>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px]"
                disabled={loading !== null}
                onClick={() =>
                  void load(view, { refresh: true, sort: view === 'cited_by' ? sort : undefined })
                }
                data-testid="explore-refresh"
              >
                {t('explore.refresh')}
              </Button>
            </div>

            {problem && (
              <p
                role="alert"
                data-testid="explore-problem"
                className="rounded border border-[var(--border-strong)] p-2 text-[var(--text-primary)]"
              >
                {problem}
              </p>
            )}
            {message && (
              <p
                role="status"
                data-testid="explore-message"
                className="text-[var(--text-secondary)]"
              >
                {message}
              </p>
            )}
            {current && (
              <p className="text-[var(--text-secondary)]" data-testid="explore-age">
                {age}
                {current.stale ? ` ${t('explore.stale')}` : ''}
                {current.total !== undefined
                  ? ` ${t('explore.shown', { shown: current.works.length, count: current.total })}`
                  : ''}
              </p>
            )}
            {loading === view && !current && (
              <p role="status" className="text-[var(--text-secondary)]">
                {t('explore.loading')}
              </p>
            )}
            {current && shown.length === 0 && (
              <p className="text-[var(--text-secondary)]" data-testid="explore-empty">
                {current.works.length === 0 ? t('explore.empty') : t('explore.filter_empty')}
              </p>
            )}
            {current && shown.length > 0 && (
              <div
                ref={scrollRef}
                className="h-[28rem] overflow-y-auto rounded border border-[var(--border)]"
                data-testid="explore-list"
                role="list"
                aria-label={t(SECTIONS.find((s) => s.id === view)?.label ?? 'explore.cites')}
              >
                <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                  {virtualizer.getVirtualItems().map((item) => {
                    const work = shown[item.index] as DiscoveryWork;
                    return (
                      <div
                        key={work.openalexId}
                        role="listitem"
                        data-index={item.index}
                        ref={virtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${item.start}px)`,
                          padding: '4px',
                        }}
                      >
                        <WorkRow
                          work={work}
                          inLibrary={Boolean(current.inLibrary[work.openalexId])}
                          added={Boolean(addedIds[work.openalexId])}
                          adding={adding === work.openalexId}
                          onAdd={(w) => void add(w)}
                          onFollowAuthor={(author) =>
                            setFollow({
                              kind: 'author',
                              label: author.name,
                              openalexId: author.openalexId,
                            })
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {current?.leftOut ? (
              <p className="text-[var(--text-secondary)]">
                {t('explore.left_out', { count: current.leftOut })}
              </p>
            ) : null}
            {current?.hasMore && (
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loading !== null}
                  onClick={() =>
                    void load(view, {
                      page: current.page + 1,
                      sort: view === 'cited_by' ? sort : undefined,
                    })
                  }
                  data-testid="explore-more"
                >
                  {t('explore.more')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <p className="text-[10px] text-[var(--text-tertiary)]">{t('explore.disclosure')}</p>
      <FollowDialog
        open={follow !== null}
        onOpenChange={(open) => {
          if (!open) setFollow(null);
        }}
        workspaceId={workspaceId}
        start={follow}
      />
    </div>
  );
}

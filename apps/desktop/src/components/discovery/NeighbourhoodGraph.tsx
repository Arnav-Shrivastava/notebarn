// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DiscoveryPlan, DiscoveryWork, GraphEdge, GraphNode } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { useVirtualizer } from '@tanstack/react-virtual';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { GraphCanvas } from '../graph/GraphCanvas';
import { errorMessage } from '../integrity/errorMessage';
import { planShare } from './format';
import { WorkRow } from './WorkRow';

/** At most this many new works per expansion, and this many in all. */
export const EXPANSION_LIMIT = 200;
export const GRAPH_LIMIT = 1000;

type Kind = 'seed' | 'held' | 'work';

interface Entry {
  work: DiscoveryWork;
  kind: Kind;
  referenceId?: string;
}

/** A graph of works as the shared canvas wants it: nodes, edges, a type that picks the shape. */
export function toGraph(
  entries: Map<string, Entry>,
  edges: { from: string; to: string }[],
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }
  const nodes: GraphNode[] = [...entries.values()].map(({ work, kind }) => ({
    id: work.openalexId,
    nodeType:
      kind === 'seed' ? 'discovery_seed' : kind === 'held' ? 'discovery_held' : 'discovery_work',
    label: work.title,
    group: null,
    degree: degree.get(work.openalexId) ?? 0,
  }));
  return {
    nodes,
    edges: edges
      .filter((e) => entries.has(e.from) && entries.has(e.to))
      .map((e) => ({ source: e.from, target: e.to, edgeType: 'citation' })),
  };
}

/**
 * The neighbourhood of a paper: the works it cites and the works that cite it. Drawn on the
 * shared graph canvas, with the same works as a list for the keyboard and screen readers.
 */
export function NeighbourhoodGraph({
  workspaceId,
  referenceId,
  title,
  onFollowAuthor,
}: {
  workspaceId: string;
  referenceId: string;
  title: string;
  onFollowAuthor: (author: { name: string; openalexId: string }) => void;
}) {
  const [plan, setPlan] = React.useState<DiscoveryPlan | null>(null);
  const [started, setStarted] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [entries, setEntries] = React.useState<Map<string, Entry>>(new Map());
  const [links, setLinks] = React.useState<{ from: string; to: string }[]>([]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [added, setAdded] = React.useState<Record<string, string>>({});
  const [adding, setAdding] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState('');
  const listRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let live = true;
    void ipc.discoveryPlan('seeds', 1).then((p) => {
      if (live) setPlan(p);
    });
    return () => {
      live = false;
    };
  }, []);

  /** Asks for the works around one work and merges them in, within the limits. */
  const grow = React.useCallback(
    async (
      centre: { id: string; target: { referenceId?: string; openalexId?: string } },
      into: { entries: Map<string, Entry>; links: { from: string; to: string }[] },
    ) => {
      const [cites, citedBy] = await Promise.all([
        ipc.discoveryExplore(workspaceId, centre.target, 'cites'),
        ipc.discoveryExplore(workspaceId, centre.target, 'cited_by'),
      ]);
      let room = Math.min(EXPANSION_LIMIT, GRAPH_LIMIT - into.entries.size);
      const take = (answer: typeof cites, direction: 'cites' | 'cited_by') => {
        for (const work of answer.list.works) {
          const held = answer.inLibrary[work.openalexId];
          if (!into.entries.has(work.openalexId)) {
            if (room <= 0) continue;
            room -= 1;
            into.entries.set(work.openalexId, {
              work,
              kind: held ? 'held' : 'work',
              referenceId: held?.referenceId,
            });
          }
          into.links.push(
            direction === 'cites'
              ? { from: centre.id, to: work.openalexId }
              : { from: work.openalexId, to: centre.id },
          );
        }
      };
      take(cites, 'cites');
      take(citedBy, 'cited_by');
    },
    [workspaceId],
  );

  const start = async () => {
    setStarted(true);
    setBusy(true);
    setProblem(null);
    try {
      const seedId = await ipc.followResolvePaper(referenceId);
      const next = new Map<string, Entry>([
        [
          seedId,
          {
            kind: 'seed',
            referenceId,
            work: { openalexId: seedId, title, authors: [], citedByCount: 0 },
          },
        ],
      ]);
      const nextLinks: { from: string; to: string }[] = [];
      await grow({ id: seedId, target: { referenceId } }, { entries: next, links: nextLinks });
      setEntries(next);
      setLinks(nextLinks);
      setExpanded(new Set([seedId]));
      setSelected(seedId);
      setAnnounce(t('explore.graph_limit', { shown: next.size, max: GRAPH_LIMIT }));
    } catch (error) {
      setProblem(errorMessage(error));
      setStarted(false);
    } finally {
      setBusy(false);
    }
  };

  const expand = async (id: string) => {
    if (expanded.has(id) || entries.size >= GRAPH_LIMIT) return;
    setBusy(true);
    setProblem(null);
    try {
      const next = new Map(entries);
      const nextLinks = [...links];
      await grow({ id, target: { openalexId: id } }, { entries: next, links: nextLinks });
      setEntries(next);
      setLinks(nextLinks);
      setExpanded((s) => new Set(s).add(id));
      setAnnounce(t('explore.graph_limit', { shown: next.size, max: GRAPH_LIMIT }));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const add = async (work: DiscoveryWork) => {
    setAdding(work.openalexId);
    try {
      const result = await ipc.discoveryAddWork(workspaceId, referenceId, 'unrelated', work);
      setAdded((a) => ({ ...a, [work.openalexId]: result.referenceId }));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setAdding(null);
    }
  };

  const graph = React.useMemo(() => toGraph(entries, links), [entries, links]);
  const rows = React.useMemo(
    () =>
      [...entries.values()].sort(
        (a, b) =>
          Number(b.kind === 'seed') - Number(a.kind === 'seed') ||
          b.work.citedByCount - a.work.citedByCount ||
          a.work.openalexId.localeCompare(b.work.openalexId),
      ),
    [entries],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 120,
    overscan: 6,
  });
  const rowFor = (entry: Entry, testId: string) => {
    const id = entry.work.openalexId;
    return (
      <WorkRow
        work={entry.work}
        inLibrary={entry.kind === 'held' || entry.kind === 'seed'}
        added={Boolean(added[id])}
        adding={adding === id}
        selected={selected === id}
        onSelect={(w) => setSelected(w.openalexId)}
        onAdd={entry.kind === 'work' ? (w) => void add(w) : undefined}
        onFollowAuthor={onFollowAuthor}
        note={
          entry.kind === 'seed'
            ? t('explore.legend_seed')
            : entry.kind === 'held'
              ? t('explore.legend_library')
              : t('explore.legend_other')
        }
        testId={testId}
        extra={
          entry.kind !== 'seed' && !expanded.has(id) ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11px]"
              disabled={busy || atLimit}
              onClick={() => void expand(id)}
              aria-label={`${t('explore.expand')}: ${entry.work.title}`}
              data-testid="graph-expand"
            >
              {t('explore.expand')}
            </Button>
          ) : null
        }
      />
    );
  };

  const selectedEntry = selected ? entries.get(selected) : undefined;
  const atLimit = entries.size >= GRAPH_LIMIT;

  if (!started) {
    return (
      <div className="flex flex-col gap-3" data-testid="graph-start">
        <p className="text-[var(--text-secondary)]">{t('explore.graph_intro')}</p>
        <p data-testid="graph-before">
          {plan ? t('explore.graph_before', { requests: plan.requests }) : t('explore.loading')}
          {plan ? ` ${planShare(plan)}` : ''}
        </p>
        {problem && (
          <p role="alert" className="rounded border border-[var(--border-strong)] p-2">
            {problem}
          </p>
        )}
        <div>
          <Button size="sm" disabled={!plan} onClick={() => void start()} data-testid="graph-go">
            {t('explore.graph_start')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="neighbourhood">
      <div className="flex flex-col gap-1" data-testid="graph-legend">
        <p className="text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
          {t('explore.legend')}
        </p>
        <ul className="flex flex-col gap-0.5 text-[11px] text-[var(--text-secondary)]">
          <li className="flex items-center gap-2">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M7 1 L13 7 L7 13 L1 7 Z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
            {t('explore.legend_seed')}
          </li>
          <li className="flex items-center gap-2">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <rect
                x="2"
                y="2"
                width="10"
                height="10"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="2.4"
              />
            </svg>
            {t('explore.legend_library')}
          </li>
          <li className="flex items-center gap-2">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" fill="currentColor" />
            </svg>
            {t('explore.legend_other')}
          </li>
          <li>{t('explore.legend_cites')}</li>
        </ul>
      </div>

      <div
        className="overflow-hidden rounded border border-[var(--border)]"
        data-testid="neighbourhood-canvas"
      >
        <GraphCanvas
          nodes={graph.nodes}
          edges={graph.edges}
          focusId={selected}
          ariaLabel={t('explore.graph_label')}
          className="h-72 w-full"
          onOpenNode={(node) => setSelected(node.id)}
        />
      </div>

      <p
        role="status"
        className="text-[11px] text-[var(--text-secondary)]"
        data-testid="graph-count"
      >
        {announce}
      </p>
      {atLimit && (
        <p className="text-[11px] text-[var(--text-secondary)]">
          {t('explore.graph_limit_reached', { max: GRAPH_LIMIT })}
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="rounded border border-[var(--border-strong)] p-2"
          data-testid="graph-problem"
        >
          {problem}
        </p>
      )}

      {selectedEntry && (
        <div className="flex flex-col gap-1" data-testid="graph-selected">
          <p className="text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
            {t('explore.selected')}
          </p>
          {rowFor(selectedEntry, 'graph-selected-row')}
          {selectedEntry.kind !== 'seed' && !expanded.has(selectedEntry.work.openalexId) && (
            <p className="text-[var(--text-secondary)]">{t('explore.expand_cost')}</p>
          )}
        </div>
      )}

      <section aria-labelledby="graph-list-title" className="flex flex-col gap-2">
        <h3 id="graph-list-title" className="text-[11px] font-semibold">
          {t('explore.list_alternative')} ({rows.length})
        </h3>
        <div
          ref={listRef}
          role="list"
          className="h-80 overflow-y-auto rounded border border-[var(--border)]"
          data-testid="graph-list"
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const entry = rows[item.index] as Entry;
              const id = entry.work.openalexId;
              return (
                <div
                  key={id}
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
                  {rowFor(entry, 'graph-row')}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

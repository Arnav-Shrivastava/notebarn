// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DiscoveryPlan, DiscoveryWork, SeedCandidate, SeedExpansion } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { errorMessage } from '../integrity/errorMessage';
import { planShare, whenText } from './format';
import { WorkRow } from './WorkRow';

const MAX_SEEDS = 30;

type Scope = 'selected' | 'collection';

/**
 * "Find related to these": works connected to the most of up to 30 chosen papers. It shows what
 * will be sent and the number of requests first, and asks every time.
 */
export function FindRelatedDialog({
  open,
  onOpenChange,
  workspaceId,
  selectedIds,
  collection,
  collections,
  collectionIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  selectedIds: string[];
  collection: { id: string; name: string; count: number } | null;
  /** The collections a candidate can be filed into. */
  collections: { id: string; name: string }[];
  /** The papers of the open collection, read when the scope is the collection. */
  collectionIds: () => Promise<string[]>;
}) {
  const [scope, setScope] = React.useState<Scope>('selected');
  const [ids, setIds] = React.useState<string[]>([]);
  const [plan, setPlan] = React.useState<DiscoveryPlan | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<SeedExpansion | null>(null);
  const [dismissed, setDismissed] = React.useState<Record<string, string>>({});
  const [added, setAdded] = React.useState<Record<string, string>>({});
  const [adding, setAdding] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setResult(null);
    setProblem(null);
    setMessage(null);
    setDismissed({});
    setAdded({});
    setScope(selectedIds.length > 0 || !collection ? 'selected' : 'collection');
  }, [open, selectedIds.length, collection]);

  // The papers for the scope, and what sending them would cost. Worked out here: no request.
  React.useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const chosen = scope === 'selected' ? selectedIds : await collectionIds();
      const used = chosen.slice(0, MAX_SEEDS);
      const p = used.length > 0 ? await ipc.discoveryPlan('seeds', used.length) : null;
      if (!live) return;
      setIds(chosen);
      setPlan(p);
    })();
    return () => {
      live = false;
    };
  }, [open, scope, selectedIds, collectionIds]);

  const run = async (refresh = false) => {
    setBusy(true);
    setProblem(null);
    try {
      setResult(await ipc.discoveryFindRelated(workspaceId, ids.slice(0, MAX_SEEDS), refresh));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const add = async (candidate: SeedCandidate, collectionId?: string) => {
    setAdding(candidate.work.openalexId);
    setMessage(null);
    try {
      const done = await ipc.discoveryAddWork(workspaceId, null, 'unrelated', candidate.work);
      setAdded((a) => ({ ...a, [candidate.work.openalexId]: done.referenceId }));
      if (collectionId) await ipc.bulkAddCollection([done.referenceId], collectionId);
      setMessage(t('explore.added'));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setAdding(null);
    }
  };

  const dismiss = async (work: DiscoveryWork) => {
    try {
      const id = await ipc.discoveryDismissCandidate(workspaceId, work.openalexId);
      setDismissed((d) => ({ ...d, [work.openalexId]: id }));
      setMessage(t('seeds.dismissed'));
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const undo = async (work: DiscoveryWork) => {
    const id = dismissed[work.openalexId];
    if (!id) return;
    await ipc.discoveryUndoDismiss(id);
    setDismissed((d) => {
      const next = { ...d };
      delete next[work.openalexId];
      return next;
    });
  };

  const total = Math.min(ids.length, MAX_SEEDS);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="seeds-dialog">
        <DialogHeader>
          <DialogTitle>{t('seeds.title')}</DialogTitle>
          <DialogDescription>{t('seeds.intro')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          {collection && (
            <fieldset className="flex flex-col gap-1">
              <legend className="text-xs font-medium">{t('seeds.which')}</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="seed-scope"
                  checked={scope === 'selected'}
                  disabled={selectedIds.length === 0}
                  onChange={() => setScope('selected')}
                />
                {t('seeds.selected', { count: selectedIds.length })}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="seed-scope"
                  checked={scope === 'collection'}
                  onChange={() => setScope('collection')}
                />
                {t('seeds.collection', { count: collection.count })}
              </label>
            </fieldset>
          )}

          {ids.length === 0 && <p data-testid="seeds-none">{t('seeds.none')}</p>}
          {ids.length > MAX_SEEDS && (
            <p className="text-xs text-[var(--text-secondary)]">
              {t('seeds.limit', { count: MAX_SEEDS })}
            </p>
          )}
          {plan && !result && (
            <p data-testid="seeds-before">
              {t('seeds.before', {
                items: total,
                requests: plan.requests,
                share: planShare(plan),
              })}
            </p>
          )}
          {problem && (
            <p
              role="alert"
              data-testid="seeds-problem"
              className="rounded border border-[var(--border-strong)] p-2 text-xs"
            >
              {problem}
            </p>
          )}
          {message && (
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              {message}
            </p>
          )}

          {result && (
            <div className="flex flex-col gap-2" data-testid="seeds-result">
              <p className="text-xs text-[var(--text-secondary)]">
                {t('seeds.used', { used: result.seedsUsed, without: result.seedsWithoutDoi })}{' '}
                {result.seedsUnknown > 0 ? t('seeds.unknown', { count: result.seedsUnknown }) : ''}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {t('explore.asked', { when: whenText(result.fetchedAt) })}{' '}
                {result.stale ? t('explore.stale') : ''}
              </p>
              {result.candidates.length === 0 ? (
                <p>{t('seeds.empty')}</p>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('seeds.top', { count: result.candidates.length })}
                </p>
              )}
              <div role="list" className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto">
                {result.candidates.map((candidate) => {
                  const id = candidate.work.openalexId;
                  if (dismissed[id]) {
                    return (
                      <div
                        key={id}
                        role="listitem"
                        className="flex items-center justify-between rounded border border-dashed border-[var(--border)] p-2 text-xs"
                      >
                        <span>{candidate.work.title}</span>
                        <Button variant="ghost" size="sm" onClick={() => void undo(candidate.work)}>
                          {t('seeds.undo')}
                        </Button>
                      </div>
                    );
                  }
                  return (
                    <div key={id} role="listitem">
                      <WorkRow
                        work={candidate.work}
                        inLibrary={false}
                        added={Boolean(added[id])}
                        adding={adding === id}
                        note={t('seeds.cited_by_n', {
                          count: candidate.seedCount,
                          total: result.seedsUsed,
                        })}
                        onAdd={() => void add(candidate)}
                        testId="seeds-row"
                        extra={
                          <>
                            <label className="sr-only" htmlFor={`seed-col-${id}`}>
                              {t('seeds.add_to_collection')}: {candidate.work.title}
                            </label>
                            <select
                              id={`seed-col-${id}`}
                              className="h-6 rounded border border-[var(--border)] bg-transparent px-1 text-[11px]"
                              value=""
                              disabled={adding === id || Boolean(added[id])}
                              onChange={(e) =>
                                e.target.value && void add(candidate, e.target.value)
                              }
                              data-testid="seeds-add-to-collection"
                            >
                              <option value="">{t('seeds.add_to_collection')}</option>
                              {collections.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => void dismiss(candidate.work)}
                              aria-label={`${t('seeds.dismiss')}: ${candidate.work.title}`}
                              data-testid="seeds-dismiss"
                            >
                              {t('seeds.dismiss')}
                            </Button>
                          </>
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('follow.cancel')}
          </Button>
          {result ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run(true)}
              data-testid="seeds-refresh"
            >
              {t('explore.refresh')}
            </Button>
          ) : (
            <Button
              disabled={busy || ids.length === 0 || !plan || plan.exhausted}
              onClick={() => void run()}
              data-testid="seeds-go"
            >
              {t('seeds.go')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

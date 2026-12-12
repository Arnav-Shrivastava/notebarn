// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackgroundJob, DiscoveryPlan, DiscoveryWork, MissingReport } from '@notebarn/core';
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
import { dayText, planShare, whenText } from './format';
import { WorkRow } from './WorkRow';

const POLL_MS = 1000;
const THRESHOLD = 2;

type Scope = 'library' | 'collection';

/**
 * "Missing from my library": works that several of the person's papers cite and the library lacks.
 * A background job that asks in groups of 100 papers, can stop when the day's allowance is used up
 * and carries on from the saved groups when the person presses Resume. It always asks first.
 */
export function MissingDialog({
  open,
  onOpenChange,
  workspaceId,
  libraryCount,
  collection,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  libraryCount: number;
  collection: { id: string; name: string; count: number } | null;
}) {
  const [scope, setScope] = React.useState<Scope>('library');
  const [plan, setPlan] = React.useState<DiscoveryPlan | null>(null);
  const [report, setReport] = React.useState<MissingReport | null>(null);
  const [job, setJob] = React.useState<BackgroundJob | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [added, setAdded] = React.useState<Record<string, string>>({});
  const [adding, setAdding] = React.useState<string | null>(null);
  const [stopped, setStopped] = React.useState(false);

  const collectionId = scope === 'collection' && collection ? collection.id : null;
  const items = scope === 'collection' && collection ? collection.count : libraryCount;

  React.useEffect(() => {
    if (!open) return;
    setJob(null);
    setProblem(null);
    setStopped(false);
    setAdded({});
    setScope(collection ? 'collection' : 'library');
  }, [open, collection]);

  // Worked out on this computer: no request. The last report is read from this computer too.
  React.useEffect(() => {
    if (!open) return;
    let live = true;
    void ipc.discoveryPlan('missing', items).then((p) => live && setPlan(p));
    void ipc.discoveryMissingReport(workspaceId, collectionId).then((r) => live && setReport(r));
    return () => {
      live = false;
    };
  }, [open, items, workspaceId, collectionId]);

  // While it runs, look at the saved report once a second.
  React.useEffect(() => {
    if (!open || !job || stopped) return;
    if (report?.status === 'done' || report?.status === 'waiting_for_reset') return;
    const timer = window.setInterval(() => {
      void ipc.discoveryMissingReport(workspaceId, collectionId).then(setReport);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [open, job, stopped, report?.status, workspaceId, collectionId]);

  const start = async () => {
    setProblem(null);
    setStopped(false);
    try {
      const started = await ipc.discoveryStartMissing(workspaceId, collectionId, THRESHOLD);
      setJob(started);
      setReport(await ipc.discoveryMissingReport(workspaceId, collectionId));
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const stop = () => {
    if (job) ipc.cancelBackgroundJob(job.id);
    setStopped(true);
  };

  const add = async (work: DiscoveryWork) => {
    setAdding(work.openalexId);
    try {
      const done = await ipc.discoveryAddWork(workspaceId, null, 'unrelated', work);
      setAdded((a) => ({ ...a, [work.openalexId]: done.referenceId }));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setAdding(null);
    }
  };

  const running = report?.status === 'running' && !stopped && job !== null;
  const waiting = report?.status === 'waiting_for_reset';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-2xl overflow-y-auto"
        data-testid="missing-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('missing.title')}</DialogTitle>
          <DialogDescription>{t('missing.intro', { threshold: THRESHOLD })}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          {collection && (
            <fieldset className="flex flex-col gap-1">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="missing-scope"
                  checked={scope === 'library'}
                  onChange={() => setScope('library')}
                />
                {t('missing.scope_library')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="missing-scope"
                  checked={scope === 'collection'}
                  onChange={() => setScope('collection')}
                />
                {t('missing.scope_collection', { name: collection.name })}
              </label>
            </fieldset>
          )}

          {plan && !running && (
            <p data-testid="missing-before">
              {t('missing.before', {
                items,
                requests: plan.requests,
                share: planShare(plan),
              })}
            </p>
          )}
          {running && report && (
            <p role="status" data-testid="missing-progress">
              {t('missing.running', { done: report.batchesDone, total: report.batchesTotal })}
            </p>
          )}
          {waiting && report && (
            <p role="status" data-testid="missing-waiting">
              {t('missing.waiting', {
                when: report.resetsAt ? whenText(report.resetsAt) : '',
              })}
            </p>
          )}
          {stopped && <p role="status">{t('missing.stopped')}</p>}
          {problem && (
            <p
              role="alert"
              data-testid="missing-problem"
              className="rounded border border-[var(--border-strong)] p-2 text-xs"
            >
              {problem}
            </p>
          )}

          {report && report.status !== 'running' && report.computedAt && (
            <div className="flex flex-col gap-2" data-testid="missing-result">
              <p className="text-xs text-[var(--text-secondary)]">
                {t('missing.last', { date: dayText(report.computedAt) })}.{' '}
                {t('missing.done', {
                  papers: report.papersChecked,
                  date: dayText(report.computedAt),
                  requests: report.requestsMade,
                })}{' '}
                {report.papersWithoutDoi > 0
                  ? t('missing.no_doi', { count: report.papersWithoutDoi })
                  : ''}
              </p>
              {report.items.length === 0 ? (
                <p>{t('missing.empty')}</p>
              ) : (
                <div role="list" className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto">
                  {report.items.map((item) => (
                    <div key={item.work.openalexId} role="listitem">
                      <WorkRow
                        work={item.work}
                        inLibrary={false}
                        added={Boolean(added[item.work.openalexId])}
                        adding={adding === item.work.openalexId}
                        note={t('missing.cited_by_n', { count: item.citedByLibrary })}
                        onAdd={(w) => void add(w)}
                        testId="missing-row"
                      />
                    </div>
                  ))}
                </div>
              )}
              {report.leftOut > 0 && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('missing.left_out', { count: report.leftOut })}
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('follow.cancel')}
          </Button>
          {running ? (
            <Button variant="secondary" onClick={stop} data-testid="missing-stop">
              {t('missing.stop')}
            </Button>
          ) : waiting ? (
            <Button onClick={() => void start()} data-testid="missing-resume">
              {t('missing.resume')}
            </Button>
          ) : (
            <Button
              disabled={!plan || plan.exhausted || items === 0}
              onClick={() => void start()}
              data-testid="missing-go"
            >
              {report?.computedAt ? t('missing.run_again') : t('missing.go')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

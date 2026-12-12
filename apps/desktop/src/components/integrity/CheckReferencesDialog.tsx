// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackgroundJob, VerificationPlan } from '@notebarn/core';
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
import { listText } from '../../lib/listText';
import { errorMessage } from './errorMessage';
import { RetractionOfferDialog, retractionOfferIsDue } from './RetractionOfferDialog';
import { BetaMarker } from './useMaturity';

type Scope = 'selected' | 'collection' | 'library';

const POLL_MS = 1000;

const duration = (seconds: number) =>
  seconds >= 90
    ? t('verify.plan_minutes', { minutes: Math.round(seconds / 60) })
    : t('verify.plan_seconds', { seconds: Math.max(1, Math.round(seconds)) });

/**
 * Asks before a run of checks: which references, what will be sent and to whom, how long it takes
 * and how much of today's OpenAlex allowance it uses. Nothing is sent until "Check" is pressed.
 */
export function CheckReferencesDialog({
  open,
  onOpenChange,
  workspaceId,
  selectedIds,
  collection,
  onFinished,
  onShowResults,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  selectedIds: string[];
  collection: { id: string; name: string } | null;
  onFinished?: () => void;
  onShowResults: () => void;
}) {
  const [scope, setScope] = React.useState<Scope>('library');
  const [ids, setIds] = React.useState<string[]>([]);
  const [plan, setPlan] = React.useState<VerificationPlan | null>(null);
  const [job, setJob] = React.useState<BackgroundJob | null>(null);
  const [offer, setOffer] = React.useState(false);
  const [outcome, setOutcome] = React.useState<{ flagged: number; total: number } | null>(null);
  const [stopped, setStopped] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  // The Library passes a new object on every render, so the effects follow the id: otherwise any
  // redraw behind the dialog would drop a running check and show the plan again.
  const collectionId = collection?.id ?? null;

  // Start from the narrowest scope that has references in it.
  React.useEffect(() => {
    if (!open) return;
    setJob(null);
    setOutcome(null);
    setStopped(false);
    setProblem(null);
    setScope(selectedIds.length > 0 ? 'selected' : collectionId ? 'collection' : 'library');
  }, [open, selectedIds.length, collectionId]);

  // Work out the plan for the chosen scope.
  React.useEffect(() => {
    if (!open || job) return;
    let live = true;
    setPlan(null);
    void (async () => {
      try {
        let chosen: string[];
        if (scope === 'selected') {
          chosen = selectedIds;
        } else {
          const items = await ipc.listItems(workspaceId);
          chosen = (
            scope === 'collection' && collectionId
              ? items.filter((item) => item.collectionIds.includes(collectionId))
              : items
          ).map((item) => item.id);
        }
        const next = await ipc.planVerification(chosen);
        if (live) {
          setIds(chosen);
          setPlan(next);
        }
      } catch (error) {
        if (live) setProblem(t('verify.check_failed', { message: errorMessage(error) }));
      }
    })();
    return () => {
      live = false;
    };
  }, [open, scope, selectedIds, collectionId, workspaceId, job]);

  // Follow the job while it runs.
  React.useEffect(() => {
    if (!job || ['completed', 'failed', 'cancelled'].includes(job.status)) return;
    const timer = window.setInterval(() => {
      void ipc.getBackgroundJob(job.id).then((fresh) => setJob({ ...fresh }));
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [job]);

  // When it ends, count what needs a look.
  React.useEffect(() => {
    if (!job || !['completed', 'failed', 'cancelled'].includes(job.status)) return;
    if (job.status === 'cancelled') setStopped(true);
    void ipc.listVerifications(workspaceId).then((all) => {
      const wanted = new Set(ids);
      const mine = all.filter((v) => wanted.has(v.referenceId));
      setOutcome({
        flagged: mine.filter((v) => v.status !== 'verified' && !v.dismissed).length,
        total: ids.length,
      });
      onFinished?.();
      // The first finished check is the moment to offer the retraction schedule, once.
      if (job.status === 'completed') void retractionOfferIsDue().then(setOffer);
    });
  }, [job, ids, workspaceId, onFinished]);

  const start = async () => {
    if (!plan || ids.length === 0) return;
    try {
      setJob(await ipc.startVerification(workspaceId, ids, plan.openalexSearchCap));
    } catch (error) {
      setProblem(t('verify.check_failed', { message: errorMessage(error) }));
    }
  };

  const stop = async () => {
    if (job) await ipc.cancelBackgroundJob(job.id);
  };

  const scopes: { id: Scope; label: string }[] = [];
  if (selectedIds.length > 0) {
    scopes.push({
      id: 'selected',
      label: t('verify.scope_selected', { count: selectedIds.length }),
    });
  }
  if (collection) {
    scopes.push({
      id: 'collection',
      label: t('verify.scope_collection', { name: collection.name }),
    });
  }
  scopes.push({ id: 'library', label: t('verify.scope_library') });

  const off = plan?.loads.filter((l) => l.switchedOff).map((l) => l.service) ?? [];
  const asking =
    plan?.loads.filter((l) => !l.switchedOff && l.requests > 0).map((l) => l.service) ?? [];
  const running = job !== null && !outcome;
  const percent = job ? Math.round(job.progress * 100) : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg" data-testid="check-references-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {t('verify.dialog_title')}
              <BetaMarker checkId="reference_verification" />
            </DialogTitle>
            <DialogDescription>{t('verify.dialog_intro')}</DialogDescription>
          </DialogHeader>

          {!job ? (
            <>
              <fieldset className="space-y-1.5">
                <legend className="text-xs font-medium text-text-primary">
                  {t('verify.scope_label')}
                </legend>
                {scopes.map((option) => (
                  <label key={option.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="radio"
                      name="verify-scope"
                      checked={scope === option.id}
                      onChange={() => setScope(option.id)}
                      data-testid={`verify-scope-${option.id}`}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>

              <div className="space-y-2 text-xs text-text-primary" data-testid="verify-plan">
                {!plan ? (
                  <p>{t('verify.plan_loading')}</p>
                ) : plan.references === 0 ? (
                  <p>{t('verify.plan_none')}</p>
                ) : (
                  <>
                    <p>
                      {t('verify.plan_sentence', {
                        count: plan.references,
                        services: listText(asking.length > 0 ? asking : [t('verify.no_service')]),
                        time: duration(plan.seconds),
                      })}
                    </p>
                    {plan.openalexSearchesExpected > 0 && !plan.openalexExhausted ? (
                      <p>
                        {t('verify.plan_openalex', {
                          searches: plan.openalexSearchesExpected,
                          percent: Math.round(plan.openalexShareOfAllowance * 100),
                          cap: plan.openalexSearchCap,
                        })}
                      </p>
                    ) : null}
                    {plan.openalexExhausted ? <p>{t('verify.plan_exhausted')}</p> : null}
                    {off.length > 0 ? (
                      <p>{t('verify.plan_off', { services: listText(off), count: off.length })}</p>
                    ) : null}
                  </>
                )}
              </div>
            </>
          ) : null}

          {running ? (
            <div className="space-y-2 text-xs" data-testid="verify-running">
              <p>{t('verify.running_percent', { percent })}</p>
              <progress
                className="w-full"
                value={percent}
                max={100}
                aria-label={t('verify.checking')}
              />
            </div>
          ) : null}

          {outcome ? (
            <p className="text-xs text-text-primary" data-testid="verify-finished">
              {stopped
                ? t('verify.stopped')
                : t('verify.finished', { flagged: outcome.flagged, total: outcome.total })}
            </p>
          ) : null}

          {problem ? <p className="text-xs text-danger">{problem}</p> : null}

          <DialogFooter>
            {running ? (
              <Button variant="ghost" onClick={() => void stop()} data-testid="verify-stop">
                {t('verify.stop')}
              </Button>
            ) : null}
            {outcome ? (
              <Button
                onClick={() => {
                  onOpenChange(false);
                  onShowResults();
                }}
                data-testid="verify-view-results"
              >
                {t('verify.view_results')}
              </Button>
            ) : null}
            {!job ? (
              <>
                <Button variant="ghost" onClick={() => onOpenChange(false)}>
                  {t('verify.cancel')}
                </Button>
                <Button
                  disabled={!plan || plan.references === 0}
                  onClick={() => void start()}
                  data-testid="verify-start"
                >
                  {t('verify.plan_start', { count: plan?.references ?? 0 })}
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RetractionOfferDialog open={offer} onOpenChange={setOffer} />
    </>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CollectStarted,
  CollectStatus,
  DatabaseRow,
  ItemSummary,
  Preview,
  Property,
} from '@notebarn/core';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { AiPreviewDialog } from '../AiPreviewDialog';
import { aiMessage } from '../aiMessage';

const MAX_SEEDS = 3;
const PROMPT_LIMIT = 1_000;
const POLL_MS = 400;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  /** Opens the candidates table as a database. */
  onOpenDatabase?: (databaseId: string) => void;
}

interface Candidate {
  rowId: string;
  title: string;
  authors: string;
  year: string;
  doi: string;
  why: string;
  status: string;
  inLibrary: boolean;
}

function readCandidates(rows: DatabaseRow[], properties: Property[]): Candidate[] {
  const idOf = (name: string) => properties.find((p) => p.name === name)?.id ?? '';
  const ids = {
    title: idOf(t('findAndCollect.title')),
    authors: idOf(t('findAndCollect.authors')),
    year: idOf(t('findAndCollect.year')),
    doi: idOf('DOI'),
    why: idOf(t('findAndCollect.why_suggested')),
    status: idOf(t('findAndCollect.status')),
    inLibrary: idOf(t('findAndCollect.in_library')),
  };
  return rows.map((row) => {
    const values = JSON.parse(row.valuesJson) as Record<string, unknown>;
    const text = (id: string) => {
      const value = values[id];
      if (value && typeof value === 'object' && 'name' in value) {
        return String((value as { name: unknown }).name);
      }
      return value === null || value === undefined ? '' : String(value);
    };
    return {
      rowId: row.id,
      title: text(ids.title),
      authors: text(ids.authors),
      year: text(ids.year),
      doi: text(ids.doi),
      why: text(ids.why),
      status: text(ids.status),
      inLibrary: values[ids.inLibrary] === true,
    };
  });
}

function stepLine(status: CollectStatus): string {
  switch (status.step) {
    case 'planning':
      return t('collect.step_planning');
    case 'searching':
      return t('collect.step_searching', {
        done: status.searchesDone,
        total: status.searchesTotal,
      });
    case 'ranking':
      return t('collect.step_ranking', { count: status.candidatesFound });
    case 'finished':
      return t('collect.step_finished');
    default:
      return t('collect.step_waiting');
  }
}

/**
 * Find and collect: describe the papers you want, approve one preview, and a run searches OpenAlex
 * and proposes papers in a table. The run is read-only; adding to the library is always your
 * choice, one paper or many.
 */
export function FindAndCollect({ open, onOpenChange, workspaceId, onOpenDatabase }: Props) {
  const [prompt, setPrompt] = React.useState('');
  const [library, setLibrary] = React.useState<ItemSummary[]>([]);
  const [seeds, setSeeds] = React.useState<string[]>([]);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [run, setRun] = React.useState<CollectStarted | null>(null);
  const [status, setStatus] = React.useState<CollectStatus | null>(null);
  const [candidates, setCandidates] = React.useState<Candidate[]>([]);
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  // A fresh form each time the dialog opens, with the papers that can be used as examples.
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setMessage(null);
    void ipc
      .listItems(workspaceId)
      .then((items) => setLibrary(items.slice(0, 50)))
      .catch(() => setLibrary([]));
  }, [open, workspaceId]);

  const loadCandidates = React.useCallback(async (databaseId: string) => {
    const [properties, result] = await Promise.all([
      ipc.listProperties(databaseId),
      ipc.queryDatabaseRows(databaseId, { sorts: [], aggregates: [], limit: 200 }),
    ]);
    setCandidates(readCandidates(result.rows, properties));
  }, []);

  // Follow the run while it works, then read the table it filled.
  React.useEffect(() => {
    if (!run) return;
    let stopped = false;
    const tick = async () => {
      try {
        const next = await ipc.getCollectStatus(run.runId);
        if (stopped) return;
        setStatus(next);
        if (next.candidatesStaged > 0 || next.state !== 'running') {
          await loadCandidates(run.databaseId);
        }
        if (next.state === 'running') timer = window.setTimeout(() => void tick(), POLL_MS);
      } catch (e) {
        if (!stopped) setError(aiMessage(e, t('collect.status_failed')));
      }
    };
    let timer = window.setTimeout(() => void tick(), 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [run, loadCandidates]);

  const running = status?.state === 'running';
  const canStart = prompt.trim().length > 0 && !busy && !running;

  const reset = () => {
    setRun(null);
    setStatus(null);
    setCandidates([]);
    setChosen([]);
    setMessage(null);
    setError(null);
  };

  const begin = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const outcome = await ipc.startCollectRun(workspaceId, prompt.trim(), seeds);
      if (outcome.status === 'needs_consent') {
        setPreview(outcome.preview);
      } else {
        reset();
        setRun(outcome.run);
      }
    } catch (e) {
      setError(aiMessage(e, t('collect.start_failed')));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (dontAskAgain: boolean) => {
    if (!preview) return;
    setBusy(true);
    try {
      const started = await ipc.confirmCollectRun(preview.id, dontAskAgain);
      setPreview(null);
      reset();
      setRun(started);
    } catch (e) {
      setPreview(null);
      setError(aiMessage(e, t('collect.start_failed')));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!run) return;
    try {
      await ipc.cancelBackgroundJob(run.jobId);
      setStatus(await ipc.getCollectStatus(run.runId));
      await loadCandidates(run.databaseId);
    } catch (e) {
      setError(aiMessage(e, t('collect.stop_failed')));
    }
  };

  const proposed = candidates.filter((c) => c.status === 'Proposed');
  const pick = (rowId: string, on: boolean) =>
    setChosen((now) => (on ? [...now, rowId] : now.filter((id) => id !== rowId)));

  const add = async () => {
    if (!run || chosen.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const done = await ipc.addCollectCandidates(workspaceId, run.databaseId, chosen);
      const added = done.filter((d) => d.outcome === 'added').length;
      const already = done.filter((d) => d.outcome === 'already_in_library').length;
      const failed = done.filter((d) => d.outcome === 'failed');
      setMessage(
        failed.length > 0
          ? t('collect.added_some', { added, failed: failed.length })
          : t('collect.added', { added, already }),
      );
      setChosen([]);
      await loadCandidates(run.databaseId);
    } catch (e) {
      setError(aiMessage(e, t('collect.add_failed')));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async () => {
    if (!run || chosen.length === 0) return;
    setBusy(true);
    try {
      await ipc.dismissCollectCandidates(run.databaseId, chosen);
      setChosen([]);
      await loadCandidates(run.databaseId);
    } catch (e) {
      setError(aiMessage(e, t('collect.add_failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
        <DialogContent className="max-w-2xl" data-testid="collect-dialog">
          <DialogHeader>
            <DialogTitle>{t('collect.title')}</DialogTitle>
            <DialogDescription>{t('collect.description')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label htmlFor="collect-prompt" className="font-medium text-text-primary">
                {t('collect.prompt_label')}
              </label>
              <textarea
                id="collect-prompt"
                data-testid="collect-prompt"
                className="min-h-20 w-full rounded border border-border-strong bg-bg-page p-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                value={prompt}
                maxLength={PROMPT_LIMIT}
                placeholder={t('collect.prompt_placeholder')}
                onChange={(event) => setPrompt(event.target.value)}
                disabled={running}
              />
            </div>

            {library.length > 0 && !run ? (
              <fieldset className="space-y-1" data-testid="collect-seeds">
                <legend className="font-medium text-text-primary">
                  {t('collect.seeds_label', { max: MAX_SEEDS })}
                </legend>
                <p className="text-text-secondary">{t('collect.seeds_help')}</p>
                <ul className="max-h-28 space-y-1 overflow-y-auto">
                  {library.map((item) => {
                    const on = seeds.includes(item.id);
                    return (
                      <li key={item.id}>
                        <label className="flex items-center gap-2 text-text-primary">
                          <Checkbox
                            checked={on}
                            disabled={!on && seeds.length >= MAX_SEEDS}
                            onCheckedChange={(checked) =>
                              setSeeds((now) =>
                                checked === true
                                  ? [...now, item.id]
                                  : now.filter((id) => id !== item.id),
                              )
                            }
                          />
                          <span className="truncate">{item.title}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ) : null}

            <p className="text-text-secondary" data-testid="collect-limits-note">
              {t('collect.limits_note')}
            </p>

            {error ? (
              <p role="alert" className="text-danger" data-testid="collect-error">
                {error}
              </p>
            ) : null}

            {status ? (
              <section aria-live="polite" className="space-y-2" data-testid="collect-progress">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-text-primary" data-testid="collect-step">
                    {stepLine(status)}
                  </p>
                  {running ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void stop()}
                      data-testid="collect-stop"
                    >
                      {t('collect.stop')}
                    </Button>
                  ) : null}
                </div>
                <progress
                  className="h-1.5 w-full"
                  max={status.maxSteps}
                  value={status.stepsDone}
                  aria-label={t('collect.progress_label')}
                />
                <p className="text-text-secondary" data-testid="collect-usage">
                  {t('collect.usage', {
                    requests: status.aiRequests,
                    maxRequests: status.maxAiRequests,
                    tokens: status.inputTokens + status.outputTokens,
                  })}
                </p>
                {status.note ? (
                  <p className="text-text-secondary" data-testid="collect-note">
                    {status.note}
                  </p>
                ) : null}
              </section>
            ) : null}

            {candidates.length > 0 ? (
              <section className="space-y-2" data-testid="collect-candidates">
                <h3 className="font-medium text-text-primary">{t('collect.candidates_title')}</h3>
                <p className="text-text-secondary">{t('collect.candidates_help')}</p>
                <ul className="max-h-60 space-y-2 overflow-y-auto">
                  {candidates.map((c) => (
                    <li
                      key={c.rowId}
                      className="rounded border border-border-subtle p-2"
                      data-testid="collect-candidate"
                    >
                      <label className="flex items-start gap-2">
                        <Checkbox
                          className="mt-0.5"
                          checked={chosen.includes(c.rowId)}
                          disabled={c.status !== 'Proposed'}
                          onCheckedChange={(checked) => pick(c.rowId, checked === true)}
                          aria-label={c.title}
                        />
                        <span className="min-w-0 space-y-0.5">
                          <span className="block text-sm text-text-primary">{c.title}</span>
                          <span className="block text-text-secondary">
                            {[c.authors, c.year].filter(Boolean).join(' · ')}
                          </span>
                          <span className="block text-text-secondary">
                            {t('collect.ai_reason', { reason: c.why })}
                          </span>
                          <span className="block text-text-secondary">
                            {c.status === 'Added'
                              ? t('collect.state_added')
                              : c.status === 'Dismissed'
                                ? t('collect.state_dismissed')
                                : c.inLibrary
                                  ? t('collect.state_in_library')
                                  : t('collect.state_proposed')}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {message ? (
                  <p className="text-text-primary" role="status" data-testid="collect-message">
                    {message}
                  </p>
                ) : null}
              </section>
            ) : null}
          </div>

          <DialogFooter>
            {run && onOpenDatabase ? (
              <Button
                variant="ghost"
                onClick={() => onOpenDatabase(run.databaseId)}
                data-testid="collect-open-table"
              >
                {t('collect.open_table')}
              </Button>
            ) : null}
            {proposed.length > 0 ? (
              <>
                <Button
                  variant="secondary"
                  disabled={chosen.length === 0 || busy}
                  onClick={() => void dismiss()}
                  data-testid="collect-dismiss"
                >
                  {t('collect.dismiss')}
                </Button>
                <Button
                  disabled={chosen.length === 0 || busy}
                  onClick={() => void add()}
                  data-testid="collect-add"
                >
                  {t('collect.add')}
                </Button>
              </>
            ) : null}
            <Button
              disabled={!canStart}
              onClick={() => void begin()}
              data-testid="collect-start"
              variant={run ? 'secondary' : 'primary'}
            >
              {run ? t('collect.start_again') : t('collect.start')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAskAgain) => void approve(dontAskAgain)}
        onCancel={() => setPreview(null)}
      />
    </>
  );
}

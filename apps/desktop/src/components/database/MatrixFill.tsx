// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CellPassage,
  CellProvenance,
  CellRef,
  ChatPassage,
  FillOutcome,
  FillPlan,
  FillStatus,
  Preview,
  Property,
} from '@notebarn/core';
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
import { cellKey } from '../../lib/matrixProvenance';
import { AiPreviewDialog } from '../ai/AiPreviewDialog';
import { aiMessage } from '../ai/aiMessage';
import type { MatrixCellApi } from './AiCellMark';

/** The columns a fill can write: text and number. Title, Reference and Relevance are never. */
export function fillableColumns(properties: Property[]): Property[] {
  return properties.filter((p) => p.propertyType === 'text' || p.propertyType === 'number');
}

/** A literature-review matrix links each row to a paper through a citation column. */
export function isMatrix(properties: Property[]): boolean {
  return (
    properties.some((p) => p.propertyType === 'citation') && fillableColumns(properties).length > 0
  );
}

type Step = 'closed' | 'choose' | 'plan' | 'details';

const RUNNING = new Set(['queued', 'running']);

function notifyChanged(databaseId: string) {
  window.dispatchEvent(new CustomEvent('notebarn:database-changed', { detail: { databaseId } }));
}

interface Options {
  databaseId: string;
  workspaceId: string;
  properties: Property[];
  /** How many rows the table has. */
  totalCount: number;
  /** How many rows are selected right now. */
  selectedCount: number;
  /** The ids of the selected rows. */
  resolveSelected: () => Promise<string[]>;
  /** Opens a paper at a page, with the quoted words marked. */
  onOpenPassage?: (passage: ChatPassage) => void;
}

export interface MatrixFillApi {
  /** Whether this table is a matrix, so the buttons are offered. */
  enabled: boolean;
  /** Opens the dialog, with a column chosen, or with the selected rows chosen. */
  open: (choice?: { propertyId?: string; selected?: boolean }) => void;
  cells: MatrixCellApi | null;
  /** The dialog, the preview and the progress line. Render it once. */
  surfaces: React.ReactNode;
}

export function useMatrixFill(options: Options): MatrixFillApi {
  const {
    databaseId,
    workspaceId,
    properties,
    totalCount,
    selectedCount,
    resolveSelected,
    onOpenPassage,
  } = options;
  const enabled = isMatrix(properties);
  const columns = React.useMemo(() => fillableColumns(properties), [properties]);

  const [step, setStep] = React.useState<Step>('closed');
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [useSelected, setUseSelected] = React.useState(false);
  const [rowIds, setRowIds] = React.useState<string[] | null>(null);
  const [replace, setReplace] = React.useState<CellRef[]>([]);
  const [plan, setPlan] = React.useState<FillPlan | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [aiOff, setAiOff] = React.useState<string | null>(null);
  const [jobId, setJobId] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<FillStatus | null>(null);
  const [asked, setAsked] = React.useState<string[]>([]);
  const [records, setRecords] = React.useState<CellProvenance[]>([]);

  const reload = React.useCallback(async () => {
    try {
      setRecords(await ipc.listCellProvenance(databaseId));
    } catch {
      setRecords([]);
    }
  }, [databaseId]);

  React.useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  // A fill that was running when the app closed carries on by itself. Pick it up again.
  React.useEffect(() => {
    if (!enabled) return;
    let active = true;
    ipc
      .listBackgroundJobs(workspaceId, null, 50)
      .then((jobs) => {
        if (!active) return;
        const running = jobs.find(
          (j) => j.jobType === 'matrix_fill' && j.entityId === databaseId && RUNNING.has(j.status),
        );
        if (running) setJobId(running.id);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, workspaceId, databaseId]);

  // Follow the job while it runs, and refresh the table as papers finish.
  React.useEffect(() => {
    if (!jobId) return;
    let active = true;
    let last = -1;
    const tick = async () => {
      try {
        const next = await ipc.getMatrixFillStatus(jobId);
        if (!active) return;
        setStatus(next);
        const done = next.rows.filter((r) => r.state !== 'waiting').length;
        if (done !== last || !RUNNING.has(next.state)) {
          last = done;
          notifyChanged(databaseId);
          void reload();
        }
        if (RUNNING.has(next.state)) timer = window.setTimeout(tick, 500);
      } catch {
        if (active) setStatus(null);
      }
    };
    let timer = window.setTimeout(tick, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [jobId, databaseId, reload]);

  const close = React.useCallback(() => {
    setStep('closed');
    setError(null);
  }, []);

  const loadAiState = React.useCallback(async () => {
    try {
      const settings = await ipc.getAiSettings(workspaceId);
      if (!settings.appEnabled)
        setAiOff(t('matrix.ai_off', { reason: t('matrixFill.ai_is_switched_off_in_settings') }));
      else if (!settings.workspace.aiEnabled)
        setAiOff(t('matrix.ai_off', { reason: t('matrixFill.ai_is_switched_off_for_this') }));
      else setAiOff(null);
    } catch {
      setAiOff(null);
    }
  }, [workspaceId]);

  const open = React.useCallback(
    (choice?: { propertyId?: string; selected?: boolean }) => {
      const preset = choice?.propertyId;
      setChosen(preset ? [preset] : columns.map((c) => c.id));
      setUseSelected(Boolean(choice?.selected) && selectedCount > 0);
      setReplace([]);
      setPlan(null);
      setPreview(null);
      setError(null);
      setStep('choose');
      void loadAiState();
    },
    [columns, selectedCount, loadAiState],
  );

  const rowsFor = async (selected: boolean): Promise<string[] | null> =>
    selected ? await resolveSelected() : null;

  const check = async (nextReplace: CellRef[] = replace) => {
    setBusy(true);
    setError(null);
    try {
      const ids = await rowsFor(useSelected);
      setRowIds(ids);
      setPlan(await ipc.previewMatrixPlan(workspaceId, databaseId, chosen, ids, nextReplace));
      setStep('plan');
    } catch (e) {
      setError(aiMessage(e, t('matrixFill.could_not_work_out_what_would')));
    } finally {
      setBusy(false);
    }
  };

  const toggleReplace = (cell: CellRef, on: boolean) => {
    const next = on
      ? [...replace, cell]
      : replace.filter((r) => !(r.rowId === cell.rowId && r.propertyId === cell.propertyId));
    setReplace(next);
    void check(next);
  };

  const begin = (outcome: FillOutcome) => {
    setAsked(chosen);
    if (outcome.status === 'needs_consent') {
      setPlan(outcome.plan);
      setPreview(outcome.preview);
    } else if (outcome.status === 'started') {
      setPreview(null);
      setStatus(null);
      setJobId(outcome.jobId);
      close();
    } else {
      setPlan(outcome.plan);
    }
  };

  const fill = async () => {
    setBusy(true);
    setError(null);
    try {
      begin(await ipc.planMatrixFill(workspaceId, databaseId, chosen, rowIds, replace));
    } catch (e) {
      setError(aiMessage(e, t('matrixFill.the_fill_could_not_start')));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (dontAskAgain: boolean) => {
    if (!preview) return;
    setBusy(true);
    try {
      const id = await ipc.confirmMatrixFill(preview.id, dontAskAgain);
      setPreview(null);
      setStatus(null);
      setJobId(id);
      close();
    } catch (e) {
      setPreview(null);
      setError(aiMessage(e, t('matrixFill.the_fill_could_not_start')));
    } finally {
      setBusy(false);
    }
  };

  const decline = () => {
    if (preview) void ipc.cancelAiPreview(preview.id).catch(() => undefined);
    setPreview(null);
  };

  const cancelJob = async () => {
    if (jobId) await ipc.cancelBackgroundJob(jobId).catch(() => undefined);
  };

  const dismiss = () => {
    setJobId(null);
    setStatus(null);
  };

  const cells = React.useMemo<MatrixCellApi | null>(() => {
    if (!enabled) return null;
    const byCell = new Map(records.map((r) => [cellKey(r.rowId, r.propertyId), r]));
    const failures = new Map<string, string>();
    for (const row of status?.rows ?? []) {
      if (row.state === 'failed' || row.state === 'skipped') {
        for (const propertyId of asked) {
          failures.set(cellKey(row.rowId, propertyId), row.message ?? t('matrix.progress_failed'));
        }
      }
      for (const cell of row.cells) {
        if (cell.outcome === 'failed') {
          failures.set(
            cellKey(row.rowId, cell.propertyId),
            cell.message ?? row.message ?? t('matrix.progress_failed'),
          );
        }
      }
    }
    return {
      records: byCell,
      failures,
      fillableIds: new Set(columns.map((c) => c.id)),
      fillColumn: (propertyId) => open({ propertyId }),
      rowHasUnchecked: (rowId) =>
        records.some((r) => r.rowId === rowId && r.state === 'unconfirmed' && r.value !== null),
      showSource: (record: CellProvenance, passage: CellPassage) => {
        void (async () => {
          let item = t('matrixFill.paper');
          if (passage.referenceId) {
            try {
              item = (await ipc.getItem(passage.referenceId)).reference.title;
            } catch {
              item = t('matrixFill.paper');
            }
          }
          onOpenPassage?.({
            id: record.id,
            sourceType: 'pdf_pages',
            sourceId: passage.attachmentId,
            referenceId: passage.referenceId,
            attachmentId: passage.attachmentId,
            pageNumber: passage.page,
            charStart: passage.charStart,
            charEnd: passage.charEnd,
            quote: passage.anchor?.exact ?? '',
            score: 1,
            sent: true,
            item,
            highlight: null,
          });
        })();
      },
      setConfirmed: async (record, confirmed) => {
        await ipc.setCellProvenanceState(record.id, confirmed ? 'confirmed' : 'unconfirmed');
        await reload();
      },
      confirmRow: async (rowId) => {
        await ipc.confirmRowProvenance(databaseId, rowId);
        await reload();
      },
      undoFill: async (record) => {
        await ipc.undoAiFill(databaseId, record.id);
        await reload();
      },
    };
  }, [enabled, records, status, asked, columns, open, databaseId, reload, onOpenPassage]);

  const running = status ? RUNNING.has(status.state) : false;
  const surfaces = (
    <>
      <PlanDialog
        step={preview ? 'closed' : step}
        columns={columns}
        chosen={chosen}
        onChosen={setChosen}
        totalCount={totalCount}
        selectedCount={selectedCount}
        useSelected={useSelected}
        onUseSelected={setUseSelected}
        plan={plan}
        busy={busy}
        error={error}
        aiOff={aiOff}
        replace={replace}
        onToggleReplace={toggleReplace}
        onCheck={() => void check()}
        onBack={() => setStep('choose')}
        onFill={() => void fill()}
        onClose={close}
        status={status}
      />
      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAsk) => void approve(dontAsk)}
        onCancel={decline}
      />
      {status ? (
        <ProgressLine
          status={status}
          running={running}
          onCancel={() => void cancelJob()}
          onDetails={() => setStep('details')}
          onDismiss={dismiss}
        />
      ) : null}
    </>
  );

  return { enabled, open, cells, surfaces };
}

function chipText(state: string): string {
  switch (state) {
    case 'fill':
      return t('matrix.state_fill');
    case 'replace':
      return t('matrix.state_replace');
    case 'keeps_value':
      return t('matrix.state_keeps');
    case 'no_pdf':
      return t('matrix.state_no_pdf');
    case 'marked_no_ai':
      return t('matrix.state_no_ai');
    default:
      return t('matrix.state_no_paper');
  }
}

interface PlanDialogProps {
  step: Step;
  columns: Property[];
  chosen: string[];
  onChosen: (ids: string[]) => void;
  totalCount: number;
  selectedCount: number;
  useSelected: boolean;
  onUseSelected: (value: boolean) => void;
  plan: FillPlan | null;
  busy: boolean;
  error: string | null;
  aiOff: string | null;
  replace: CellRef[];
  onToggleReplace: (cell: CellRef, on: boolean) => void;
  onCheck: () => void;
  onBack: () => void;
  onFill: () => void;
  onClose: () => void;
  status: FillStatus | null;
}

function PlanDialog(props: PlanDialogProps) {
  const { step, plan, status } = props;
  const open = step !== 'closed';
  return (
    <Dialog open={open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent className="max-w-xl" data-testid="matrix-fill-dialog">
        <DialogHeader>
          <DialogTitle>{t('matrix.fill_title')}</DialogTitle>
          <DialogDescription>{t('matrix.fill_description')}</DialogDescription>
        </DialogHeader>
        {props.aiOff ? (
          <p
            className="text-sm text-[var(--text-primary)]"
            role="status"
            data-testid="matrix-ai-off"
          >
            {props.aiOff}
          </p>
        ) : null}
        {props.error ? (
          <p className="text-sm text-[var(--danger)]" role="alert" data-testid="matrix-error">
            {props.error}
          </p>
        ) : null}
        {step === 'choose' ? <ChooseStep {...props} /> : null}
        {step === 'plan' && plan ? <PlanStep {...props} plan={plan} /> : null}
        {step === 'details' && status ? <DetailsStep status={status} /> : null}
        <DialogFooter>
          {step === 'choose' ? (
            <>
              <Button variant="ghost" onClick={props.onClose}>
                {t('matrix.close')}
              </Button>
              <Button
                variant="primary"
                disabled={props.busy || props.chosen.length === 0}
                onClick={props.onCheck}
              >
                {t('matrix.check_plan')}
              </Button>
            </>
          ) : null}
          {step === 'plan' && plan ? (
            <>
              <Button variant="ghost" onClick={props.onBack}>
                {t('matrix.back')}
              </Button>
              <Button
                variant="primary"
                disabled={props.busy || plan.requests === 0 || props.aiOff !== null}
                onClick={props.onFill}
              >
                {t('matrix.continue')}
              </Button>
            </>
          ) : null}
          {step === 'details' ? (
            <Button variant="ghost" onClick={props.onClose}>
              {t('matrix.close')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChooseStep(props: PlanDialogProps) {
  const toggle = (id: string, on: boolean) =>
    props.onChosen(on ? [...props.chosen, id] : props.chosen.filter((c) => c !== id));
  return (
    <div className="space-y-4 text-sm">
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">{t('matrix.columns')}</legend>
        {props.columns.length === 0 ? <p>{t('matrix.no_columns')}</p> : null}
        {props.columns.map((column) => (
          <label key={column.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={props.chosen.includes(column.id)}
              onChange={(e) => toggle(column.id, e.target.checked)}
            />
            {column.name}
          </label>
        ))}
        <p className="pt-1 text-xs text-[var(--text-secondary)]">{t('matrix.never_filled')}</p>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">{t('matrix.scope')}</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="matrix-scope"
            checked={!props.useSelected}
            onChange={() => props.onUseSelected(false)}
          />
          {t('matrix.scope_all', { count: props.totalCount })}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="matrix-scope"
            checked={props.useSelected}
            disabled={props.selectedCount === 0}
            onChange={() => props.onUseSelected(true)}
          />
          {t('matrix.scope_selected', { count: props.selectedCount })}
        </label>
      </fieldset>
    </div>
  );
}

function PlanStep(props: PlanDialogProps & { plan: FillPlan }) {
  const { plan } = props;
  const hasKept = plan.rows.some((r) =>
    r.cells.some((c) => c.state === 'keeps_value' || c.state === 'replace'),
  );
  return (
    <div className="space-y-3 text-sm">
      <p data-testid="matrix-plan-summary">
        {plan.requests === 0
          ? t('matrix.plan_nothing')
          : t('matrix.plan_summary', { papers: plan.requests, cells: plan.cellsToFill })}
        {plan.cellsKept > 0 ? ` ${t('matrix.plan_kept', { count: plan.cellsKept })}` : ''}
      </p>
      {hasKept ? (
        <p className="text-xs text-[var(--text-secondary)]">{t('matrix.replace_hint')}</p>
      ) : null}
      <ul
        className="max-h-64 space-y-2 overflow-auto rounded-[var(--r-md)] border border-[var(--border)] p-2"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling list must be reachable by keyboard
        tabIndex={0}
        aria-label={t('matrix.scope')}
        data-testid="matrix-plan-list"
      >
        {plan.rows.map((row) => (
          <li key={row.rowId} data-testid="matrix-plan-row">
            <p className="font-medium">{row.title}</p>
            {row.pages ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {t('matrix.pages', { pages: row.pages })}
              </p>
            ) : null}
            <ul className="mt-0.5 space-y-0.5">
              {row.cells.map((cell) => {
                const cellRef = { rowId: row.rowId, propertyId: cell.propertyId };
                const canReplace = cell.state === 'keeps_value' || cell.state === 'replace';
                return (
                  <li key={cell.propertyId} className="flex flex-wrap items-center gap-2 text-xs">
                    <span>
                      {cell.name}: {chipText(cell.state)}
                    </span>
                    {canReplace ? (
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={cell.state === 'replace'}
                          onChange={(e) => props.onToggleReplace(cellRef, e.target.checked)}
                        />
                        {t('matrix.replace_label', { column: cell.name })}
                      </label>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function stateText(state: string): string {
  if (state === 'done') return t('matrix.progress_done');
  if (state === 'failed') return t('matrix.progress_failed');
  if (state === 'skipped') return t('matrix.progress_skipped');
  return t('matrix.progress_waiting');
}

function DetailsStep({ status }: { status: FillStatus }) {
  return (
    <ul
      className="max-h-72 space-y-1 overflow-auto text-sm"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling list must be reachable by keyboard
      tabIndex={0}
      aria-label={t('matrix.progress_title')}
      data-testid="matrix-details"
    >
      {status.rows.map((row) => (
        <li key={row.rowId} data-testid="matrix-details-row">
          <span className="font-medium">{row.title}</span>: {stateText(row.state)}
          {row.message ? ` (${row.message})` : ''}
        </li>
      ))}
    </ul>
  );
}

function ProgressLine({
  status,
  running,
  onCancel,
  onDetails,
  onDismiss,
}: {
  status: FillStatus;
  running: boolean;
  onCancel: () => void;
  onDetails: () => void;
  onDismiss: () => void;
}) {
  const total = status.rows.length;
  const done = status.rows.filter((r) => r.state !== 'waiting').length;
  const failed = status.rows.filter((r) => r.state === 'failed').length;
  let summary = t('matrix.progress_row', { done, total });
  if (!running) {
    if (status.state === 'cancelled') summary = t('matrix.cancelled');
    else if (status.state === 'failed')
      summary = t('matrix.failed', { reason: status.message ?? '' });
    else summary = t('matrix.finished');
  }
  return (
    <div
      className="mb-1 flex items-center gap-3 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-6 py-1.5 text-[13px]"
      role="status"
      data-testid="matrix-progress"
    >
      <span className="font-medium">{t('matrix.progress_title')}</span>
      <span data-testid="matrix-progress-text">{summary}</span>
      {running ? (
        <progress
          className="h-2 w-40"
          value={done}
          max={Math.max(total, 1)}
          aria-label={t('matrix.progress_title')}
        />
      ) : null}
      {failed > 0 ? (
        <span className="text-[var(--danger)]">
          {failed} {t('matrix.progress_failed').toLowerCase()}
        </span>
      ) : null}
      <span className="ml-auto flex gap-2">
        <Button size="sm" variant="ghost" onClick={onDetails}>
          {t('matrix.details')}
        </Button>
        {running ? (
          <Button size="sm" variant="secondary" onClick={onCancel}>
            {t('matrix.cancel')}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            {t('matrix.close')}
          </Button>
        )}
      </span>
    </div>
  );
}

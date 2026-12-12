// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CellPassage, CellProvenance, Property } from '@notebarn/core';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@notebarn/ui';
import { Check, Sparkles } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { cellKey, sameValue } from '../../lib/matrixProvenance';

/** What a table needs to show where AI-filled cells came from, and to act on them. */
export interface MatrixCellApi {
  /** The AI's record for each cell, by `cellKey`. */
  records: ReadonlyMap<string, CellProvenance>;
  /** Cells the last fill could not fill, by `cellKey`, with why. */
  failures: ReadonlyMap<string, string>;
  showSource: (record: CellProvenance, passage: CellPassage) => void;
  setConfirmed: (record: CellProvenance, confirmed: boolean) => Promise<void>;
  confirmRow: (rowId: string) => Promise<void>;
  undoFill: (record: CellProvenance) => Promise<void>;
  /** The columns a fill can write, which get a "Fill with AI" button in their header. */
  fillableIds: ReadonlySet<string>;
  fillColumn: (propertyId: string) => void;
  /** Whether a row still has AI values nobody has checked. */
  rowHasUnchecked: (rowId: string) => boolean;
}

export const MatrixCellContext = React.createContext<MatrixCellApi | null>(null);

function quoteOf(record: CellProvenance): string {
  const passage = record.passages[0];
  return passage?.anchor?.exact ?? '';
}

/**
 * The mark beside an AI-filled cell: "Check source" while the value is still the AI's and nobody
 * has confirmed it, "Checked" after. A value the person typed carries no mark, and the words
 * "Not reported in the paper" stand in for a cell the paper has no answer for.
 */
export function AiCellMark({
  rowId,
  property,
  value,
}: {
  rowId: string;
  property: Property;
  value: unknown;
}) {
  const api = React.useContext(MatrixCellContext);
  if (!api) return null;
  const key = cellKey(rowId, property.id);
  const record = api.records.get(key);
  const empty = value === null || value === undefined || value === '';

  if (record && sameValue(record.value, value)) {
    if (empty) {
      return (
        <span
          className="truncate text-[12px] italic text-[var(--text-secondary)]"
          data-testid="matrix-not-reported"
        >
          {record.note ?? t('matrix.not_reported')}
        </span>
      );
    }
    return <Mark api={api} record={record} property={property} rowId={rowId} />;
  }
  const failure = api.failures.get(key);
  if (failure && empty) {
    return (
      <span
        className="truncate text-[12px] text-[var(--danger)]"
        title={failure}
        data-testid="matrix-cell-failed"
      >
        {t('matrix.cell_failed')}: {failure}
      </span>
    );
  }
  return null;
}

function Mark({
  api,
  record,
  property,
  rowId,
}: {
  api: MatrixCellApi;
  record: CellProvenance;
  property: Property;
  rowId: string;
}) {
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const confirmed = record.state === 'confirmed';
  const passage = record.passages[0];
  const quote = quoteOf(record);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={confirmed ? 'matrix-checked' : 'matrix-mark'}
          aria-label={t(confirmed ? 'matrix.checked_aria' : 'matrix.mark_aria', {
            column: property.name,
          })}
          title={confirmed ? t('matrix.checked') : t('matrix.mark_title')}
          className={`ml-1 inline-flex shrink-0 items-center gap-1 rounded-[var(--r-sm)] border px-1.5 py-0.5 text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
            confirmed
              ? 'border-[var(--border)] text-[var(--text-secondary)]'
              : 'border-[var(--accent)] bg-[var(--bg-selected)] text-[var(--text-primary)]'
          }`}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {confirmed ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3 w-3" aria-hidden="true" />
          )}
          {confirmed ? t('matrix.checked') : t('matrix.mark')}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2 text-[13px]" data-testid="matrix-popover">
        <p className="font-medium">{t('matrix.popover_title')}</p>
        {quote ? (
          <blockquote className="border-l-2 border-[var(--border-strong)] pl-2 text-[var(--text-secondary)]">
            {quote}
          </blockquote>
        ) : null}
        {passage ? (
          <p className="text-[12px] text-[var(--text-secondary)]">
            {t('matrix.source_page', { page: passage.page })}
          </p>
        ) : null}
        <p className="text-[12px] text-[var(--text-secondary)]">
          {t('matrix.popover_model', { model: record.model })}
        </p>
        {record.replaced ? (
          <p className="text-[12px] text-[var(--text-secondary)]">{t('matrix.popover_replaced')}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {passage ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                api.showSource(record, passage);
                setOpen(false);
              }}
            >
              {t('matrix.show_source')}
            </Button>
          ) : null}
          {confirmed ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => api.setConfirmed(record, false))}
            >
              {t('matrix.unconfirm')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void run(() => api.setConfirmed(record, true))}
            >
              {t('matrix.confirm_cell')}
            </Button>
          )}
          {api.rowHasUnchecked(rowId) ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => api.confirmRow(rowId))}
            >
              {t('matrix.confirm_row')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => api.undoFill(record))}
          >
            {t('matrix.undo_fill')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

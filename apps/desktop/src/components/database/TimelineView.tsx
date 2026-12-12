// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DatabaseRow, Property } from '@notebarn/core';
import * as React from 'react';
import {
  addDays,
  dayLabel,
  dayOfWeek,
  diffDays,
  shiftDateValue,
  spanOf,
  todayDay,
  withEndDay,
} from '../../lib/database/dates';
import { isComputed, parseValues, rowTitle, type ViewLayout } from '../../lib/database/model';
import { t } from '../../lib/i18n';
import type { CellChange } from './TableView';
import type { AllRows } from './useDatabase';

const PX_PER_DAY = { days: 40, weeks: 14, months: 5 } as const;
const LABEL_WIDTH = 200;
const ROW_HEIGHT = 36;
const HEADER_HEIGHT = 32;

interface Draft {
  rowId: string;
  /** Days the bar start moved. */
  moveDays: number;
  /** Days the bar end moved (equal to `moveDays` when the whole bar moves). */
  endDays: number;
}

interface TimelineRow {
  row: DatabaseRow;
  start: string;
  end: string;
}

function ticks(
  from: string,
  to: string,
  zoom: ViewLayout['timelineZoom'],
): { day: string; label: string; major: boolean }[] {
  const out: { day: string; label: string; major: boolean }[] = [];
  const total = diffDays(to, from);
  for (let i = 0; i <= total; i++) {
    const day = addDays(from, i);
    if (zoom === 'days') {
      out.push({ day, label: String(Number(day.slice(8))), major: day.slice(8) === '01' });
    } else if (zoom === 'weeks' && dayOfWeek(day) === 1) {
      out.push({ day, label: dayLabel(day, { month: 'short', day: 'numeric' }), major: false });
    } else if (zoom === 'months' && day.slice(8) === '01') {
      out.push({ day, label: dayLabel(day, { month: 'short', year: 'numeric' }), major: false });
    }
  }
  return out;
}

export function TimelineView({
  properties,
  layout,
  data,
  onOpenRow,
  onEdit,
  onLayoutChange,
}: {
  properties: Property[];
  layout: ViewLayout;
  data: AllRows;
  onOpenRow: (row: DatabaseRow) => void;
  onEdit: (changes: CellChange[]) => Promise<void>;
  onLayoutChange: (patch: Partial<ViewLayout>) => void;
}) {
  const startProperty = properties.find((p) => p.id === layout.dateProperty);
  const endProperty = layout.endDateProperty
    ? properties.find((p) => p.id === layout.endDateProperty)
    : undefined;
  const px = PX_PER_DAY[layout.timelineZoom];
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [pending, setPending] = React.useState<Map<string, Draft>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: fresh rows replace the local moves.
  React.useEffect(() => setPending(new Map()), [data.rows]);

  const editable = startProperty
    ? !isComputed(startProperty.propertyType) &&
      (!endProperty || !isComputed(endProperty.propertyType))
    : false;

  const { items, undated } = React.useMemo(() => {
    const list: TimelineRow[] = [];
    let none = 0;
    if (!startProperty) return { items: list, undated: none };
    for (const row of data.rows) {
      const values = parseValues(row);
      const span = spanOf(
        values[startProperty.id],
        endProperty ? values[endProperty.id] : undefined,
      );
      if (span) list.push({ row, start: span.start, end: span.end });
      else none += 1;
    }
    return { items: list, undated: none };
  }, [data.rows, startProperty, endProperty]);

  if (!startProperty) {
    const dates = properties.filter((p) =>
      ['date', 'created_time', 'last_edited_time'].includes(p.propertyType),
    );
    return (
      <div className="p-6" data-testid="timeline-setup">
        <p className="mb-2 text-[14px]">{t('timelineView.a_timeline_draws_each_row_as')}</p>
        {dates.length === 0 ? (
          <p className="text-[13px] text-[var(--text-secondary)]">
            {t('timelineView.add_a_date_property_in_the')}
          </p>
        ) : (
          <label className="text-[13px] text-[var(--text-secondary)]">
            {t('timelineView.start_date')}
            <select
              aria-label={t('timelineView.timeline_start_property')}
              className="ml-2 h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px] text-[var(--text-primary)]"
              value=""
              onChange={(e) => e.target.value && onLayoutChange({ dateProperty: e.target.value })}
            >
              <option value="">{t('timelineView.choose_a_date_property')}</option>
              {dates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }

  const today = todayDay();
  const lows = items.map((i) => i.start).concat([today]);
  const highs = items.map((i) => i.end).concat([today]);
  const rangeStart = addDays([...lows].sort()[0] ?? today, -7);
  const rangeEnd = addDays([...highs].sort().at(-1) ?? today, 21);
  const totalDays = diffDays(rangeEnd, rangeStart) + 1;
  const width = totalDays * px;
  const scale = ticks(rangeStart, rangeEnd, layout.timelineZoom);

  const effective = (item: TimelineRow): { start: string; end: string } => {
    const d = draft?.rowId === item.row.id ? draft : pending.get(item.row.id);
    return d
      ? { start: addDays(item.start, d.moveDays), end: addDays(item.end, d.endDays) }
      : { start: item.start, end: item.end };
  };

  const commit = (item: TimelineRow, moveDays: number, endDays: number) => {
    if (moveDays === 0 && endDays === 0) return;
    const values = parseValues(item.row);
    const changes: CellChange[] = [];
    if (endProperty) {
      if (moveDays !== 0) {
        const next = shiftDateValue(values[startProperty.id], moveDays);
        if (next) changes.push({ row: item.row, property: startProperty, value: next });
      }
      if (endDays !== 0) {
        const next = shiftDateValue(values[endProperty.id] ?? values[startProperty.id], endDays);
        if (next) changes.push({ row: item.row, property: endProperty, value: next });
      }
    } else {
      const base = values[startProperty.id];
      const moved = moveDays !== 0 ? shiftDateValue(base, moveDays) : null;
      // Move the whole bar, or only its end.
      const next =
        moveDays === endDays ? moved : withEndDay(moved ?? base, addDays(item.end, endDays));
      if (next) changes.push({ row: item.row, property: startProperty, value: next });
    }
    if (changes.length === 0) return;
    setPending((p) => new Map(p).set(item.row.id, { rowId: item.row.id, moveDays, endDays }));
    onEdit(changes).catch(() =>
      setPending((p) => {
        const copy = new Map(p);
        copy.delete(item.row.id);
        return copy;
      }),
    );
  };

  const startDrag = (e: React.PointerEvent, item: TimelineRow, mode: 'move' | 'resize') => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    let days = 0;
    const move = (ev: PointerEvent) => {
      days = Math.round((ev.clientX - startX) / px);
      setDraft({ rowId: item.row.id, moveDays: mode === 'move' ? days : 0, endDays: days });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDraft(null);
      commit(item, mode === 'move' ? days : 0, days);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onBarKey = (e: React.KeyboardEvent, item: TimelineRow) => {
    if (!editable || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    if (e.shiftKey) commit(item, 0, step);
    else commit(item, step, step);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="timeline-view">
      <div className="flex items-center gap-3 px-6 py-2 text-[12px] text-[var(--text-secondary)]">
        {(['days', 'weeks', 'months'] as const).map((z) => (
          <button
            key={z}
            type="button"
            aria-pressed={layout.timelineZoom === z}
            className={`rounded-[var(--r-sm)] px-2 py-1 ${layout.timelineZoom === z ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : 'hover:bg-[var(--bg-hover)]'}`}
            onClick={() => onLayoutChange({ timelineZoom: z })}
          >
            {z[0]?.toUpperCase()}
            {z.slice(1)}
          </button>
        ))}
        <span className="flex-1" />
        {undated > 0 && (
          <span data-testid="timeline-undated">
            {t('timelineView.without_a_date', { undated })}
          </span>
        )}
        {!editable && <span>{t('timelineView.calculated_dates_cannot_be_moved')}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto" data-testid="timeline-scroll">
        <div style={{ width: LABEL_WIDTH + width, minHeight: '100%' }} className="relative">
          <div
            className="sticky top-0 z-10 flex border-b border-[var(--border-strong)] bg-[var(--bg-page)]"
            style={{ height: HEADER_HEIGHT }}
          >
            <div
              className="sticky left-0 z-20 shrink-0 border-r border-[var(--border)] bg-[var(--bg-page)]"
              style={{ width: LABEL_WIDTH }}
            />
            <div className="relative" style={{ width }}>
              {scale.map((t) => (
                <span
                  key={t.day}
                  className={`absolute top-0 flex h-full items-center border-l border-[var(--border)] pl-1 text-[11px] ${t.major ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}
                  style={{ left: diffDays(t.day, rangeStart) * px }}
                >
                  {t.label}
                </span>
              ))}
            </div>
          </div>
          <div className="relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 z-[1] w-px bg-[var(--accent)]"
              style={{
                left: LABEL_WIDTH + diffDays(today, rangeStart) * px + px / 2,
                height: items.length * ROW_HEIGHT,
              }}
            />
            {items.map((item) => {
              const span = effective(item);
              const left = diffDays(span.start, rangeStart) * px;
              const barWidth = Math.max(px, (diffDays(span.end, span.start) + 1) * px);
              const title = rowTitle(item.row, properties);
              return (
                <div
                  key={item.row.id}
                  className="flex border-b border-[var(--border)]"
                  style={{ height: ROW_HEIGHT }}
                  data-testid="timeline-row"
                >
                  <button
                    type="button"
                    className="sticky left-0 z-[2] shrink-0 truncate border-r border-[var(--border)] bg-[var(--bg-page)] px-3 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                    style={{ width: LABEL_WIDTH }}
                    aria-label={t('timelineView.open', { title })}
                    onClick={() => onOpenRow(item.row)}
                  >
                    {title}
                  </button>
                  <div className="relative" style={{ width }}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={t('timelineView.to', {
                        title,
                        start: span.start,
                        end: span.end,
                        value: editable ? t('timelineView.arrow_keys_move_it_shift_with') : '',
                      })}
                      data-testid="timeline-bar"
                      data-row-id={item.row.id}
                      data-start={span.start}
                      data-end={span.end}
                      className={`absolute top-1.5 flex h-6 items-center rounded-[var(--r-sm)] bg-[var(--hl-blue-bg)] px-2 text-[12px] text-[var(--hl-blue-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${editable ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      style={{ left, width: barWidth, touchAction: 'none' }}
                      onPointerDown={(e) => startDrag(e, item, 'move')}
                      onKeyDown={(e) => onBarKey(e, item)}
                      onDoubleClick={() => onOpenRow(item.row)}
                    >
                      <span className="truncate">{title}</span>
                      {editable && (
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={t('timelineView.resize', { title })}
                          data-testid="timeline-resize"
                          className="absolute right-0 top-0 h-full w-2 cursor-ew-resize rounded-r-[var(--r-sm)] hover:bg-[var(--hl-blue-text)] hover:opacity-40"
                          onPointerDown={(e) => startDrag(e, item, 'resize')}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

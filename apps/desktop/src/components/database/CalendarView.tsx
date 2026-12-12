// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DatabaseRow, Property } from '@notebarn/core';
import { Button, IconButton } from '@notebarn/ui';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import * as React from 'react';
import {
  addDays,
  addMonths,
  dayLabel,
  dayOfWeek,
  diffDays,
  monthLabel,
  shiftDateValue,
  spanOf,
  startOfMonth,
  todayDay,
} from '../../lib/database/dates';
import {
  type DateValue,
  isComputed,
  parseValues,
  rowTitle,
  type ViewLayout,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import type { CellChange } from './TableView';
import type { AllRows } from './useDatabase';

interface Entry {
  row: DatabaseRow;
  day: string;
  isStart: boolean;
}

function weekStart(day: string): string {
  return addDays(day, -dayOfWeek(day));
}

function Chip({
  entry,
  title,
  draggable,
  onOpen,
}: {
  entry: Entry;
  title: string;
  draggable: boolean;
  onOpen: () => void;
}) {
  const drag = useDraggable({ id: `${entry.row.id}|${entry.day}`, disabled: !draggable });
  return (
    <button
      type="button"
      ref={drag.setNodeRef}
      {...drag.attributes}
      {...drag.listeners}
      data-testid="calendar-event"
      data-row-id={entry.row.id}
      aria-label={`${title}, ${entry.day}${draggable ? t('calendarView.press_space_to_pick_up_and') : ''}`}
      className={`block w-full truncate rounded-[var(--r-sm)] px-1.5 py-0.5 text-left text-[12px] ${entry.isStart ? 'bg-[var(--hl-blue-bg)] text-[var(--hl-blue-text)]' : 'bg-[var(--hl-blue-bg)] text-[var(--hl-blue-text)] opacity-70'} ${drag.isDragging ? 'opacity-30' : ''} ${draggable ? 'cursor-grab touch-none' : ''}`}
      onClick={onOpen}
    >
      {entry.isStart ? title : `… ${title}`}
    </button>
  );
}

function DayCell({
  day,
  inMonth,
  isToday,
  entries,
  titleOf,
  draggable,
  onOpen,
  onAdd,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  entries: Entry[];
  titleOf: (row: DatabaseRow) => string;
  draggable: boolean;
  onOpen: (row: DatabaseRow) => void;
  onAdd: (day: string) => void;
}) {
  const drop = useDroppable({ id: day });
  return (
    <div
      ref={drop.setNodeRef}
      role="gridcell"
      tabIndex={-1}
      aria-label={dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}
      data-testid="calendar-day"
      data-day={day}
      className={`group flex min-h-[96px] flex-col gap-1 border-b border-r border-[var(--border)] p-1 ${inMonth ? '' : 'bg-[var(--bg-sidebar)]'} ${drop.isOver ? 'bg-[var(--bg-selected)]' : ''}`}
    >
      <div className="flex items-center justify-between">
        <span
          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] ${isToday ? 'bg-[var(--accent)] text-[var(--text-on-accent)]' : 'text-[var(--text-secondary)]'}`}
        >
          {Number(day.slice(8))}
        </span>
        <button
          type="button"
          aria-label={t('calendarView.add_on', { day })}
          className="hidden rounded-sm p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] group-hover:block focus-visible:block"
          onClick={() => onAdd(day)}
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
      {entries.map((entry) => (
        <Chip
          key={`${entry.row.id}|${entry.day}`}
          entry={entry}
          title={titleOf(entry.row)}
          draggable={draggable}
          onOpen={() => onOpen(entry.row)}
        />
      ))}
    </div>
  );
}

export function CalendarView({
  properties,
  layout,
  data,
  onOpenRow,
  onEdit,
  onLayoutChange,
  onAddRow,
}: {
  properties: Property[];
  layout: ViewLayout;
  data: AllRows;
  onOpenRow: (row: DatabaseRow) => void;
  onEdit: (changes: CellChange[]) => Promise<void>;
  onLayoutChange: (patch: Partial<ViewLayout>) => void;
  onAddRow: (initial: Record<string, unknown>) => void;
}) {
  const dateProperty = properties.find((p) => p.id === layout.dateProperty);
  const [anchor, setAnchor] = React.useState(todayDay());
  const [moved, setMoved] = React.useState<Map<string, DateValue>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: fresh rows replace the local moves.
  React.useEffect(() => setMoved(new Map()), [data.rows]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  const month = layout.calendarMode === 'month';
  const first = month ? weekStart(startOfMonth(anchor)) : weekStart(anchor);
  const days = Array.from({ length: month ? 42 : 7 }, (_, i) => addDays(first, i));
  const today = todayDay();

  if (!dateProperty) {
    const dates = properties.filter((p) =>
      ['date', 'created_time', 'last_edited_time'].includes(p.propertyType),
    );
    return (
      <div className="p-6" data-testid="calendar-setup">
        <p className="mb-2 text-[14px]">{t('calendarView.a_calendar_places_each_row_on')}</p>
        {dates.length === 0 ? (
          <p className="text-[13px] text-[var(--text-secondary)]">
            {t('calendarView.add_a_date_property_in_the')}
          </p>
        ) : (
          <label className="text-[13px] text-[var(--text-secondary)]">
            {t('calendarView.show_rows_by')}
            <select
              aria-label={t('calendarView.calendar_date_property')}
              className="ml-2 h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px] text-[var(--text-primary)]"
              value=""
              onChange={(e) => e.target.value && onLayoutChange({ dateProperty: e.target.value })}
            >
              <option value="">{t('calendarView.choose_a_date_property')}</option>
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

  const draggable = !isComputed(dateProperty.propertyType);
  const byDay = new Map<string, Entry[]>();
  let undated = 0;
  for (const row of data.rows) {
    const raw = moved.get(row.id) ?? parseValues(row)[dateProperty.id];
    const span = spanOf(raw);
    if (!span) {
      undated += 1;
      continue;
    }
    for (const day of days) {
      if (day >= span.start && day <= span.end) {
        const list = byDay.get(day) ?? [];
        list.push({ row, day, isStart: day === span.start || day === days[0] });
        byDay.set(day, list);
      }
    }
  }

  const onDragEnd = (event: DragEndEvent) => {
    const [rowId, fromDay] = String(event.active.id).split('|');
    const toDay = event.over ? String(event.over.id) : null;
    const row = data.rows.find((r) => r.id === rowId);
    if (!row || !fromDay || !toDay || fromDay === toDay) return;
    const next = shiftDateValue(
      moved.get(row.id) ?? parseValues(row)[dateProperty.id],
      diffDays(toDay, fromDay),
    );
    if (!next) return;
    setMoved((m) => new Map(m).set(row.id, next));
    onEdit([{ row, property: dateProperty, value: next }]).catch(() =>
      setMoved((m) => {
        const copy = new Map(m);
        copy.delete(row.id);
        return copy;
      }),
    );
  };

  const step = (dir: -1 | 1) =>
    setAnchor(month ? addMonths(anchor, dir) : addDays(anchor, dir * 7));
  const label = month
    ? monthLabel(anchor)
    : `${dayLabel(days[0] ?? anchor, { month: 'short', day: 'numeric' })} – ${dayLabel(days[6] ?? anchor, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <div className="flex h-full min-h-0 flex-col px-6 pb-4" data-testid="calendar-view">
      <div className="flex items-center gap-2 py-2">
        <h2
          className="min-w-[180px] text-[15px] font-semibold"
          aria-live="polite"
          data-testid="calendar-title"
        >
          {label}
        </h2>
        <IconButton
          aria-label={month ? t('calendarView.previous_month') : t('calendarView.previous_week')}
          icon={<ChevronLeft className="h-4 w-4" />}
          onClick={() => step(-1)}
        />
        <IconButton
          aria-label={month ? t('calendarView.next_month') : t('calendarView.next_week')}
          icon={<ChevronRight className="h-4 w-4" />}
          onClick={() => step(1)}
        />
        <Button size="sm" variant="ghost" onClick={() => setAnchor(todayDay())}>
          {t('calendarView.today')}
        </Button>
        <div className="flex-1" />
        {undated > 0 && (
          <span className="text-[12px] text-[var(--text-secondary)]" data-testid="calendar-undated">
            {t('calendarView.without_a_date', { undated })}
          </span>
        )}
      </div>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div
          role="grid"
          aria-label={t('calendarView.calendar')}
          className="min-h-0 flex-1 overflow-auto rounded-[var(--r-md)] border-l border-t border-[var(--border)]"
        >
          <div className="grid grid-cols-7" role="row" tabIndex={-1}>
            {days.slice(0, 7).map((d) => (
              <div
                key={d}
                role="columnheader"
                tabIndex={-1}
                className="border-b border-r border-[var(--border)] px-2 py-1 text-[12px] text-[var(--text-secondary)]"
              >
                {dayLabel(d, { weekday: 'short' })}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => (
              <DayCell
                key={day}
                day={day}
                inMonth={!month || day.slice(0, 7) === anchor.slice(0, 7)}
                isToday={day === today}
                entries={byDay.get(day) ?? []}
                titleOf={(row) => rowTitle(row, properties)}
                draggable={draggable}
                onOpen={onOpenRow}
                onAdd={(d) => onAddRow({ [dateProperty.id]: d })}
              />
            ))}
          </div>
        </div>
      </DndContext>
    </div>
  );
}

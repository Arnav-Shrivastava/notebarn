// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DailyNoteDay } from '@notebarn/core';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@notebarn/ui';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import {
  addDays,
  addMonths,
  dayLabel,
  dayOfWeek,
  monthLabel,
  startOfMonth,
  todayDay,
} from '../../lib/database/dates';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

interface DailyNotesCalendarProps {
  workspaceId: string;
  onOpenDay: (day: string) => void;
}

/** The days of the month grid, Monday first, padded to whole weeks. */
function monthGrid(month: string): string[] {
  const first = startOfMonth(month);
  const lead = (dayOfWeek(first) + 6) % 7; // Monday = 0
  const next = addMonths(first, 1);
  const length = Math.round(
    (Date.parse(`${next}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000,
  );
  const cells = lead + length;
  const total = Math.ceil(cells / 7) * 7;
  return Array.from({ length: total }, (_, i) => addDays(first, i - lead));
}

const WEEKDAYS = [
  t('dailyNotesCalendar.mon'),
  t('dailyNotesCalendar.tue'),
  t('dailyNotesCalendar.wed'),
  t('dailyNotesCalendar.thu'),
  t('dailyNotesCalendar.fri'),
  t('dailyNotesCalendar.sat'),
  t('dailyNotesCalendar.sun'),
];

/** A small month calendar that opens the daily note of the day you choose. */
export function DailyNotesCalendar({ workspaceId, onOpenDay }: DailyNotesCalendarProps) {
  const [open, setOpen] = React.useState(false);
  const [month, setMonth] = React.useState(() => startOfMonth(todayDay()));
  const [withNotes, setWithNotes] = React.useState<Set<string>>(new Set());
  const today = todayDay();
  const grid = React.useMemo(() => monthGrid(month), [month]);

  React.useEffect(() => {
    if (!open) return;
    const from = grid[0];
    const to = grid[grid.length - 1];
    if (!from || !to) return;
    ipc
      .listDailyNoteDays(workspaceId, from, to)
      .then((days: DailyNoteDay[]) => setWithNotes(new Set(days.map((d) => d.date))))
      .catch(() => setWithNotes(new Set()));
  }, [open, grid, workspaceId]);

  const choose = (day: string) => {
    setOpen(false);
    onOpenDay(day);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(startOfMonth(todayDay()));
      }}
    >
      <PopoverTrigger asChild>
        <IconButton
          aria-label={t('dailyNotesCalendar.choose_a_day')}
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          data-testid="daily-calendar-button"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3" data-testid="daily-calendar">
        <div className="mb-2 flex items-center justify-between">
          <IconButton
            aria-label={t('dailyNotesCalendar.previous_month')}
            icon={<ChevronLeft className="h-3.5 w-3.5" />}
            onClick={() => setMonth(addMonths(month, -1))}
          />
          <span className="text-sm font-medium" aria-live="polite">
            {monthLabel(month)}
          </span>
          <IconButton
            aria-label={t('dailyNotesCalendar.next_month')}
            icon={<ChevronRight className="h-3.5 w-3.5" />}
            onClick={() => setMonth(addMonths(month, 1))}
          />
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] text-text-tertiary">
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-0.5">
          {grid.map((day) => {
            const inMonth = day.slice(0, 7) === month.slice(0, 7);
            const has = withNotes.has(day);
            const label = dayLabel(day, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            });
            return (
              <button
                key={day}
                type="button"
                data-day={day}
                aria-label={has ? t('dailyNotesCalendar.has_a_note', { label }) : label}
                aria-current={day === today ? 'date' : undefined}
                onClick={() => choose(day)}
                className={`relative h-8 rounded text-xs hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                  inMonth ? 'text-text-primary' : 'text-text-tertiary'
                } ${day === today ? 'bg-selected font-semibold' : ''}`}
              >
                {Number(day.slice(8, 10))}
                {has ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

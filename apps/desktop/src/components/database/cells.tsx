// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DatabaseRow, Property, VerificationStatus } from '@notebarn/core';
import { Popover, PopoverAnchor, PopoverContent } from '@notebarn/ui';
import { Check, Info, Star } from 'lucide-react';
import * as React from 'react';
import {
  asDateValue,
  cellError,
  type DateValue,
  editorKindFor,
  formatDate,
  isComputed,
  isReadOnlyProperty,
  parseOptions,
  parseValues as parseValuesOf,
  type SelectOption,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { VerificationChip } from '../integrity/VerificationChip';

export function OptionPill({ option }: { option: SelectOption }) {
  const color = option.color === 'default' ? 'gray' : option.color;
  return (
    <span
      className="inline-flex max-w-full items-center truncate rounded-[var(--r-sm)] px-1.5 py-0.5 text-[12px] leading-4"
      style={{ background: `var(--hl-${color}-bg)`, color: `var(--hl-${color}-text)` }}
    >
      {option.name}
    </span>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <Star
      className={`h-3.5 w-3.5 ${filled ? 'fill-[var(--hl-yellow-text)] text-[var(--hl-yellow-text)]' : 'text-[var(--text-tertiary)]'}`}
      aria-hidden="true"
    />
  );
}

const STAR_NUMBERS = [1, 2, 3, 4, 5];

export function Stars({
  value,
  onPick,
}: {
  value: number;
  onPick?: (value: number | null) => void;
}) {
  if (!onPick) {
    return (
      <span
        className="inline-flex items-center gap-0.5"
        role="img"
        aria-label={t('cells.rating_of_5', { value })}
      >
        {STAR_NUMBERS.map((n) => (
          <StarIcon key={n} filled={n <= value} />
        ))}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-0.5"
      role="radiogroup"
      aria-label={t('cells.rating')}
    >
      {STAR_NUMBERS.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === value}
          aria-label={t('count.stars', { count: n })}
          className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          onClick={(e) => {
            e.stopPropagation();
            onPick(n === value ? null : n);
          }}
        >
          <StarIcon filled={n <= value} />
        </button>
      ))}
    </span>
  );
}

// A citation cell holds the id of a reference. Its label is looked up once and kept, and looked
// up again when references change, so a renamed or deleted paper shows its current state.
const citationLabels = new Map<string, Promise<string | null>>();

if (typeof window !== 'undefined') {
  window.addEventListener('notebarn:references-changed', () => citationLabels.clear());
}

function citationLabel(referenceId: string): Promise<string | null> {
  let known = citationLabels.get(referenceId);
  if (!known) {
    known = ipc
      .getItem(referenceId)
      .then((item) => {
        const first = item.creators[0];
        const author = first?.literalName || first?.lastName || '';
        const year = item.reference.date?.match(/\b(1\d{3}|20\d{2})\b/)?.[1] ?? '';
        const short = [author, year].filter(Boolean).join(' ');
        return short || item.reference.title;
      })
      .catch(() => null);
    citationLabels.set(referenceId, known);
  }
  return known;
}

/** The author and year of the reference a citation cell points to. */
function CitationCell({ referenceId }: { referenceId: string }) {
  const [label, setLabel] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    let cancelled = false;
    setLabel(undefined);
    citationLabel(referenceId).then((text) => {
      if (!cancelled) setLabel(text);
    });
    return () => {
      cancelled = true;
    };
  }, [referenceId]);
  if (label === undefined) {
    return (
      <span className="h-3 w-16 animate-pulse rounded bg-[var(--bg-active)]" aria-hidden="true" />
    );
  }
  if (label === null) {
    return (
      <span
        className="truncate text-[var(--text-tertiary)]"
        title={t('cells.this_reference_was_deleted')}
      >
        {t('cells.reference_deleted')}
      </span>
    );
  }
  return (
    <span
      className="truncate rounded-[var(--r-sm)] bg-[var(--bg-active)] px-1.5 py-0.5 text-[12px]"
      title={label}
    >
      {label}
    </span>
  );
}

/** Read-only display of a cell. */
export function CellView({ property, value }: { property: Property; value: unknown }) {
  const error = cellError(value);
  if (error) {
    return (
      <span className="truncate text-[var(--danger)]" title={error}>
        {error}
      </span>
    );
  }
  if (value === null || value === undefined || value === '') return null;
  const options = parseOptions(property);
  switch (property.propertyType) {
    case 'checkbox':
      return (
        <span
          className={`inline-flex h-4 w-4 items-center justify-center rounded-[3px] border ${value === true ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]' : 'border-[var(--border-strong)]'}`}
          role="img"
          aria-label={value === true ? t('cells.checked') : t('cells.unchecked')}
        >
          {value === true && <Check className="h-3 w-3" aria-hidden="true" />}
        </span>
      );
    case 'select':
    case 'status': {
      const option = options.find((o) => o.id === value);
      if (!option) return null;
      // The References database's check result is shown as its chip: an icon and words.
      if (property.id.endsWith(':verification')) {
        return <VerificationChip status={option.id as VerificationStatus} />;
      }
      // Source notes are information, not a warning: a neutral icon and words.
      if (property.id.endsWith(':source_notes')) {
        return (
          <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
            <Info className="h-3 w-3" aria-hidden="true" />
            {option.name}
          </span>
        );
      }
      return <OptionPill option={option} />;
    }
    case 'multi_select':
      return (
        <span className="flex min-w-0 flex-wrap gap-1">
          {(Array.isArray(value) ? value : []).map((id) => {
            const option = options.find((o) => o.id === id);
            return option ? <OptionPill key={option.id} option={option} /> : null;
          })}
        </span>
      );
    case 'rating':
      return typeof value === 'number' ? <Stars value={value} /> : null;
    case 'citation':
      return typeof value === 'string' ? <CitationCell referenceId={value} /> : null;
    case 'date':
    case 'created_time':
    case 'last_edited_time': {
      const date = asDateValue(value);
      return <span className="truncate">{date ? formatDate(date) : ''}</span>;
    }
    case 'files':
      return (
        <span className="truncate">
          {Array.isArray(value) ? value.map((f) => (f as { name?: string }).name).join(', ') : ''}
        </span>
      );
    case 'relation':
      return (
        <span className="truncate">
          {Array.isArray(value) ? t('cells.linked', { count: value.length }) : ''}
        </span>
      );
    case 'url':
      return (
        <span className="truncate text-[var(--accent)] underline-offset-2">{String(value)}</span>
      );
    case 'number':
    case 'id':
    case 'rollup':
    case 'formula':
      return (
        <span className="truncate tabular-nums">
          {Array.isArray(value) ? value.join(', ') : String(value)}
        </span>
      );
    default:
      return (
        <span className="truncate">{Array.isArray(value) ? value.join(', ') : String(value)}</span>
      );
  }
}

/** Parses what a user typed into the value a property stores. Throws a readable message. */
export function parseTyped(property: Property, text: string): unknown {
  const trimmed = text.trim();
  if (property.propertyType === 'number') {
    if (trimmed === '') return null;
    const n = Number(trimmed.replace(/,/g, ''));
    if (!Number.isFinite(n)) throw new Error(`'${trimmed}' is not a number.`);
    return n;
  }
  if (property.propertyType === 'rating') {
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 1 || n > 5)
      throw new Error(t('cells.a_rating_is_a_whole_number'));
    return n;
  }
  return trimmed === '' ? null : text;
}

/** The text shown in an input when editing starts. */
export function typedText(property: Property, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (property.propertyType === 'number' || property.propertyType === 'rating')
    return String(value);
  return typeof value === 'string' ? value : '';
}

interface CellEditorProps {
  property: Property;
  value: unknown;
  /** Text typed to start editing (a typed character replaces the old value). */
  initialText?: string;
  onCommit: (value: unknown) => void | Promise<void>;
  onCancel: () => void;
}

/** Inline editor for one cell. Enter or leaving the cell saves, Escape cancels. */
export function CellEditor({ property, value, initialText, onCommit, onCancel }: CellEditorProps) {
  const kind = editorKindFor(property.propertyType);
  switch (kind) {
    case 'text':
    case 'number':
      return (
        <TextEditor
          property={property}
          value={value}
          initialText={initialText}
          onCommit={onCommit}
          onCancel={onCancel}
        />
      );
    case 'option':
      return (
        <OptionEditor property={property} value={value} onCommit={onCommit} onCancel={onCancel} />
      );
    case 'multi-option':
      return (
        <MultiOptionEditor
          property={property}
          value={value}
          onCommit={onCommit}
          onCancel={onCancel}
        />
      );
    case 'date':
      return <DateEditor value={value} onCommit={onCommit} onCancel={onCancel} />;
    case 'rating':
      return (
        <div className="flex h-full items-center px-2">
          <Stars
            value={typeof value === 'number' ? value : 0}
            onPick={(n) => {
              void onCommit(n);
            }}
          />
        </div>
      );
    case 'relation':
      return (
        <RelationEditor property={property} value={value} onCommit={onCommit} onCancel={onCancel} />
      );
    case 'checkbox':
      return null;
    default:
      return null;
  }
}

function targetDatabaseOf(property: Property): string | null {
  try {
    const parsed = JSON.parse(property.config ?? '{}') as { targetDatabaseId?: string };
    return parsed.targetDatabaseId ?? null;
  } catch {
    return null;
  }
}

/** Picks the rows a relation links to, searching the titles of the other database's rows. */
function RelationEditor({
  property,
  value,
  onCommit,
  onCancel,
}: Omit<CellEditorProps, 'initialText'>) {
  const target = targetDatabaseOf(property);
  const [selected, setSelected] = React.useState<string[]>(
    Array.isArray(value) ? (value as string[]) : [],
  );
  const [search, setSearch] = React.useState('');
  const [rows, setRows] = React.useState<DatabaseRow[]>([]);
  const [titleId, setTitleId] = React.useState<string | null>(null);
  const [titles, setTitles] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!target) return;
    ipc
      .listProperties(target)
      .then((props) => setTitleId(props.find((p) => p.propertyType === 'title')?.id ?? null))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [target]);

  React.useEffect(() => {
    if (!target || !titleId) return;
    ipc
      .queryDatabaseRows(target, {
        filter: search
          ? { kind: 'condition', propertyId: titleId, operator: 'contains', value: search }
          : null,
        sorts: [],
        aggregates: [],
        limit: 50,
      })
      .then((result) => {
        setRows(result.rows);
        setTitles((known) => {
          const next = { ...known };
          for (const row of result.rows) {
            const title = parseValuesOf(row)[titleId];
            next[row.id] = typeof title === 'string' && title ? title : t('cells.untitled_2');
          }
          return next;
        });
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [target, titleId, search]);

  const finish = () => {
    void onCommit(selected);
  };

  return (
    <Popover open onOpenChange={(open) => !open && finish()}>
      <PopoverAnchor asChild>
        <div className="h-full w-full" />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[280px] p-2" onEscapeKeyDown={onCancel}>
        <input
          aria-label={t('cells.search_rows_for', { name: property.name })}
          className="mb-2 h-8 w-full rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
          placeholder={t('cells.search_by_title')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ul aria-label={property.name} className="max-h-[240px] overflow-auto">
          {rows.map((row) => {
            const on = selected.includes(row.id);
            return (
              <li key={row.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-[var(--r-sm)] px-2 py-1.5 text-[13px] hover:bg-[var(--bg-hover)]">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setSelected((s) => (on ? s.filter((id) => id !== row.id) : [...s, row.id]))
                    }
                  />
                  {titles[row.id] ?? t('cells.untitled')}
                </label>
              </li>
            );
          })}
          {rows.length === 0 && !error && (
            <li className="px-2 py-1.5 text-[13px] text-[var(--text-secondary)]">
              {t('cells.no_rows_found')}
            </li>
          )}
        </ul>
        {error && (
          <p role="alert" className="px-2 py-1 text-[12px] text-[var(--danger)]">
            {error}
          </p>
        )}
        <button
          type="button"
          className="mt-2 w-full rounded-[var(--r-sm)] bg-[var(--accent)] px-2 py-1.5 text-[13px] text-[var(--text-on-accent)]"
          onClick={finish}
        >
          {t('cells.done')}
        </button>
      </PopoverContent>
    </Popover>
  );
}

function TextEditor({
  property,
  value,
  initialText,
  onCommit,
  onCancel,
}: Omit<CellEditorProps, 'initialText'> & { initialText?: string }) {
  const [text, setText] = React.useState(initialText ?? typedText(property, value));
  const [error, setError] = React.useState<string | null>(null);
  const done = React.useRef(false);

  const commit = async () => {
    if (done.current) return;
    try {
      const parsed = parseTyped(property, text);
      done.current = true;
      await onCommit(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('cells.that_value_is_not_allowed'));
    }
  };

  return (
    <>
      <input
        // biome-ignore lint/a11y/noAutofocus: the editor opens because the user started editing this cell.
        autoFocus
        className="h-full w-full border-0 bg-[var(--bg-elevated)] px-2 text-[14px] text-[var(--text-primary)] outline-none ring-2 ring-inset ring-[var(--focus-ring)]"
        aria-label={t('cells.edit', { name: property.name })}
        aria-invalid={error ? true : undefined}
        value={text}
        inputMode={property.propertyType === 'number' ? 'decimal' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onFocus={(e) => {
          const end = e.target.value.length;
          e.target.setSelectionRange(end, end);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            void commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            done.current = true;
            onCancel();
          }
        }}
        onBlur={() => {
          if (!error) void commit();
        }}
      />
      {error && (
        <div
          role="alert"
          className="absolute left-0 top-full z-20 mt-1 max-w-[260px] rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-2 text-[12px] text-[var(--danger)] shadow-[var(--shadow-popover)]"
        >
          {error}
        </div>
      )}
    </>
  );
}

function OptionEditor({
  property,
  value,
  onCommit,
  onCancel,
}: Omit<CellEditorProps, 'initialText'>) {
  const options = parseOptions(property);
  const choose = (id: string | null) => {
    void onCommit(id);
  };
  return (
    <Popover open onOpenChange={(open) => !open && onCancel()}>
      <PopoverAnchor asChild>
        <div className="h-full w-full" />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[220px] p-1" onEscapeKeyDown={onCancel}>
        <div role="listbox" aria-label={property.name} className="max-h-[260px] overflow-auto">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={o.id === value}
              className="flex w-full items-center justify-between rounded-[var(--r-sm)] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-none"
              onClick={() => choose(o.id)}
            >
              <OptionPill option={o} />
              {o.id === value && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {options.length === 0 && (
          <p className="px-2 py-1.5 text-[13px] text-[var(--text-secondary)]">
            {t('cells.this_property_has_no_options_yet')}
          </p>
        )}
        {value !== null && value !== undefined && (
          <button
            type="button"
            className="mt-1 w-full rounded-[var(--r-sm)] px-2 py-1.5 text-left text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            onClick={() => choose(null)}
          >
            {t('cells.clear')}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function MultiOptionEditor({
  property,
  value,
  onCommit,
  onCancel,
}: Omit<CellEditorProps, 'initialText'>) {
  const options = parseOptions(property);
  const [selected, setSelected] = React.useState<string[]>(
    Array.isArray(value) ? (value as string[]) : [],
  );
  const finish = () => {
    void onCommit(selected.length ? selected : null);
  };
  return (
    <Popover open onOpenChange={(open) => !open && finish()}>
      <PopoverAnchor asChild>
        <div className="h-full w-full" />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[220px] p-1" onEscapeKeyDown={onCancel}>
        <ul aria-label={property.name} className="max-h-[260px] overflow-auto">
          {options.map((o) => {
            const on = selected.includes(o.id);
            return (
              <li key={o.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-[var(--r-sm)] px-2 py-1.5 hover:bg-[var(--bg-hover)]">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setSelected((s) => (on ? s.filter((id) => id !== o.id) : [...s, o.id]))
                    }
                  />
                  <OptionPill option={o} />
                </label>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="mt-1 w-full rounded-[var(--r-sm)] bg-[var(--accent)] px-2 py-1.5 text-[13px] text-[var(--text-on-accent)]"
          onClick={finish}
        >
          {t('cells.done')}
        </button>
      </PopoverContent>
    </Popover>
  );
}

function DateEditor({
  value,
  onCommit,
  onCancel,
}: Omit<CellEditorProps, 'initialText' | 'property'>) {
  const existing = asDateValue(value);
  const [start, setStart] = React.useState(existing?.start ?? '');
  const [end, setEnd] = React.useState(existing?.end ?? '');
  const [withTime, setWithTime] = React.useState(existing?.includeTime ?? false);
  const [reminder, setReminder] = React.useState<string>(
    existing?.reminderMinutes === null || existing?.reminderMinutes === undefined
      ? ''
      : String(existing.reminderMinutes),
  );
  const toInput = (iso: string) => (withTime ? iso.slice(0, 16) : iso.slice(0, 10));
  const inputType = withTime ? 'datetime-local' : 'date';

  const save = () => {
    if (!start) {
      void onCommit(null);
      return;
    }
    const next: DateValue = {
      start: withTime ? toInput(start) : start.slice(0, 10),
      end: end ? (withTime ? toInput(end) : end.slice(0, 10)) : null,
      includeTime: withTime,
      reminderMinutes: reminder === '' ? null : Number(reminder),
    };
    void onCommit(next);
  };

  return (
    <Popover open onOpenChange={(open) => !open && onCancel()}>
      <PopoverAnchor asChild>
        <div className="h-full w-full" />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[260px] space-y-2 p-3" onEscapeKeyDown={onCancel}>
        <label className="block text-[12px] text-[var(--text-secondary)]">
          {t('cells.date')}
          <input
            type={inputType}
            aria-label={t('cells.start_date')}
            className="mt-1 h-8 w-full rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
            value={start ? toInput(start) : ''}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="block text-[12px] text-[var(--text-secondary)]">
          {t('cells.end_date_optional')}
          <input
            type={inputType}
            aria-label={t('cells.end_date')}
            className="mt-1 h-8 w-full rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
            value={end ? toInput(end) : ''}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={withTime}
            onChange={(e) => setWithTime(e.target.checked)}
          />
          {t('cells.include_time')}
        </label>
        <label className="block text-[12px] text-[var(--text-secondary)]">
          {t('cells.reminder')}
          <select
            aria-label={t('cells.reminder')}
            className="mt-1 h-8 w-full rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
            value={reminder}
            onChange={(e) => setReminder(e.target.value)}
          >
            <option value="">{t('cells.none')}</option>
            <option value="0">{t('cells.at_the_time')}</option>
            <option value="30">{t('cells.30_minutes_before')}</option>
            <option value="60">{t('cells.1_hour_before')}</option>
            <option value="1440">{t('cells.1_day_before')}</option>
          </select>
        </label>
        <div className="flex justify-between pt-1">
          <button
            type="button"
            className="text-[13px] text-[var(--text-secondary)] hover:underline"
            onClick={() => void onCommit(null)}
          >
            {t('cells.clear')}
          </button>
          <button
            type="button"
            className="rounded-[var(--r-sm)] bg-[var(--accent)] px-3 py-1 text-[13px] text-[var(--text-on-accent)]"
            onClick={save}
          >
            {t('cells.save')}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Whether a property's cells can be edited by hand. Relations are edited by choosing rows. */
export function isEditableProperty(property: Property): boolean {
  if (isReadOnlyProperty(property)) return false;
  if (property.propertyType === 'relation') return true;
  return !isComputed(property.propertyType) && editorKindFor(property.propertyType) !== 'none';
}

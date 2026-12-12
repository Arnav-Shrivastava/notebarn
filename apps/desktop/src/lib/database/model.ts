// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AggregateOp,
  DatabaseRow,
  DatabaseView,
  FilterNode,
  FilterOperator,
  GroupSpec,
  Property,
  SortSpec,
} from '@notebarn/core';
import { t } from '../i18n';

export type ViewType = 'table' | 'board' | 'list' | 'gallery' | 'calendar' | 'timeline';

export const VIEW_TYPES: { type: ViewType; label: string }[] = [
  { type: 'table', label: t('model.table') },
  { type: 'board', label: t('model.board') },
  { type: 'list', label: t('model.list') },
  { type: 'gallery', label: t('model.gallery') },
  { type: 'calendar', label: t('model.calendar') },
  { type: 'timeline', label: t('model.timeline') },
];

/** Option colours; each maps to the `--hl-<name>-bg` and `--hl-<name>-text` design tokens. */
export const OPTION_COLORS = [
  'default',
  'gray',
  'brown',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'red',
] as const;

export interface SelectOption {
  id: string;
  name: string;
  color: string;
  group?: 'todo' | 'in_progress' | 'done';
}

export const PROPERTY_TYPES: { type: string; label: string }[] = [
  { type: 'text', label: t('model.text') },
  { type: 'number', label: t('model.number') },
  { type: 'select', label: t('model.select') },
  { type: 'multi_select', label: t('model.multi_select') },
  { type: 'status', label: t('model.status') },
  { type: 'date', label: t('model.date') },
  { type: 'checkbox', label: t('model.checkbox') },
  { type: 'url', label: 'URL' },
  { type: 'email', label: t('model.email') },
  { type: 'phone', label: t('model.phone') },
  { type: 'rating', label: t('model.rating') },
  { type: 'doi', label: 'DOI' },
  { type: 'page_range', label: t('model.page_range') },
  { type: 'files', label: t('model.files') },
  { type: 'id', label: 'ID' },
  { type: 'created_time', label: t('model.created_time') },
  { type: 'last_edited_time', label: t('model.last_edited_time') },
  { type: 'formula', label: t('model.formula') },
  { type: 'relation', label: t('model.relation') },
  { type: 'rollup', label: t('model.rollup') },
];

export type CellEditorKind =
  | 'text'
  | 'number'
  | 'option'
  | 'multi-option'
  | 'checkbox'
  | 'date'
  | 'rating'
  | 'relation'
  | 'none';

const COMPUTED_TYPES = new Set([
  'created_time',
  'last_edited_time',
  'id',
  'relation',
  'rollup',
  'formula',
]);

const TEXT_LIKE = new Set([
  'title',
  'text',
  'url',
  'email',
  'phone',
  'citation',
  'page_range',
  'doi',
]);

export function isComputed(type: string): boolean {
  return COMPUTED_TYPES.has(type);
}

const readOnlyCache = new Map<string, boolean>();

/**
 * Whether a property's cells cannot be edited in a table because it is calculated from other data
 * (the authors, year, tags and attachments of a reference). Its settings say so with `readOnly`.
 */
export function isReadOnlyProperty(property: Pick<Property, 'config'>): boolean {
  const config = property.config;
  if (!config) return false;
  const known = readOnlyCache.get(config);
  if (known !== undefined) return known;
  let readOnly = false;
  try {
    readOnly = (JSON.parse(config) as { readOnly?: unknown }).readOnly === true;
  } catch {
    readOnly = false;
  }
  if (readOnlyCache.size > 500) readOnlyCache.clear();
  readOnlyCache.set(config, readOnly);
  return readOnly;
}

export function editorKindFor(type: string): CellEditorKind {
  if (TEXT_LIKE.has(type)) return 'text';
  switch (type) {
    case 'number':
      return 'number';
    case 'select':
    case 'status':
      return 'option';
    case 'multi_select':
      return 'multi-option';
    case 'checkbox':
      return 'checkbox';
    case 'date':
      return 'date';
    case 'rating':
      return 'rating';
    case 'relation':
      return 'relation';
    default:
      return 'none';
  }
}

type FilterKind = 'text' | 'number' | 'bool' | 'choice' | 'multi' | 'date' | 'relation' | 'files';

export function filterKindFor(type: string): FilterKind {
  if (TEXT_LIKE.has(type)) return 'text';
  switch (type) {
    case 'number':
    case 'rating':
    case 'id':
      return 'number';
    case 'checkbox':
      return 'bool';
    case 'select':
    case 'status':
      return 'choice';
    case 'multi_select':
      return 'multi';
    case 'date':
    case 'created_time':
    case 'last_edited_time':
      return 'date';
    case 'relation':
      return 'relation';
    default:
      return 'files';
  }
}

export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  equals: 'is',
  not_equals: t('model.is_not'),
  contains: 'contains',
  not_contains: t('model.does_not_contain'),
  starts_with: t('model.starts_with'),
  ends_with: t('model.ends_with'),
  is_empty: t('model.is_empty'),
  is_not_empty: t('model.is_not_empty'),
  greater_than: t('model.is_greater_than'),
  greater_than_or_equal: t('model.is_at_least'),
  less_than: t('model.is_less_than'),
  less_than_or_equal: t('model.is_at_most'),
  is_between: t('model.is_between'),
};

/** The operators the query engine accepts for a property type (see docs/database-engine.md). */
export function operatorsFor(type: string): FilterOperator[] {
  switch (filterKindFor(type)) {
    case 'text':
      return [
        'contains',
        'not_contains',
        'equals',
        'not_equals',
        'starts_with',
        'ends_with',
        'is_empty',
        'is_not_empty',
      ];
    case 'number':
      return [
        'equals',
        'not_equals',
        'greater_than',
        'greater_than_or_equal',
        'less_than',
        'less_than_or_equal',
        'is_between',
        'is_empty',
        'is_not_empty',
      ];
    case 'bool':
      return ['equals', 'not_equals'];
    case 'choice':
      return ['equals', 'not_equals', 'is_empty', 'is_not_empty'];
    case 'multi':
      return ['contains', 'not_contains', 'is_empty', 'is_not_empty'];
    case 'date':
      return [
        'equals',
        'not_equals',
        'greater_than',
        'greater_than_or_equal',
        'less_than',
        'less_than_or_equal',
        'is_between',
        'is_empty',
        'is_not_empty',
      ];
    case 'relation':
      return ['contains', 'not_contains', 'is_empty', 'is_not_empty'];
    default:
      return ['is_empty', 'is_not_empty'];
  }
}

export function operatorNeedsValue(operator: FilterOperator): boolean {
  return operator !== 'is_empty' && operator !== 'is_not_empty';
}

/** Whether a property can be used to sort or group (multi-value properties cannot). */
export function canSortOrGroup(type: string): boolean {
  const kind = filterKindFor(type);
  return kind !== 'multi' && kind !== 'relation' && kind !== 'files';
}

export function canBoardGroup(type: string): boolean {
  return type === 'select' || type === 'status' || type === 'checkbox';
}

const optionCache = new Map<string, SelectOption[]>();

export function parseOptions(property: Property | undefined): SelectOption[] {
  const config = property?.config;
  if (!config) return NO_OPTIONS;
  const known = optionCache.get(config);
  if (known) return known;
  let options: SelectOption[] = NO_OPTIONS;
  try {
    const parsed = JSON.parse(config) as { options?: SelectOption[] };
    if (Array.isArray(parsed.options)) options = parsed.options;
  } catch {
    options = NO_OPTIONS;
  }
  if (optionCache.size > 500) optionCache.clear();
  optionCache.set(config, options);
  return options;
}

const NO_OPTIONS: SelectOption[] = [];

export function parseValues(row: Pick<DatabaseRow, 'valuesJson'>): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(row.valuesJson);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export interface DateValue {
  start: string;
  end: string | null;
  includeTime: boolean;
  reminderMinutes: number | null;
}

export function asDateValue(value: unknown): DateValue | null {
  if (typeof value === 'string' && value) {
    return { start: value, end: null, includeTime: value.length > 10, reminderMinutes: null };
  }
  if (value && typeof value === 'object' && typeof (value as DateValue).start === 'string') {
    const v = value as Partial<DateValue>;
    return {
      start: v.start as string,
      end: v.end ?? null,
      includeTime: v.includeTime ?? (v.start as string).length > 10,
      reminderMinutes: v.reminderMinutes ?? null,
    };
  }
  return null;
}

/** An error the engine stored in a calculated cell. */
export function cellError(value: unknown): string | null {
  if (value && typeof value === 'object' && 'error' in value) {
    const message = (value as { error: unknown }).error;
    return typeof message === 'string' ? message : t('model.this_value_could_not_be_calculated');
  }
  return null;
}

// Building an Intl formatter is slow, and a table formats a date in every visible row on every
// frame while scrolling, so the formatters and the results are kept.
const DAY_FORMAT = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});
const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const formatted = new Map<string, string>();

function formatOne(iso: string, time: boolean): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = DAY_FORMAT.format(d);
  return time && iso.length > 10 ? `${day} ${TIME_FORMAT.format(d)}` : day;
}

export function formatDate(value: DateValue): string {
  const key = `${value.start}|${value.end ?? ''}|${value.includeTime}`;
  const known = formatted.get(key);
  if (known !== undefined) return known;
  const start = formatOne(value.start, value.includeTime);
  const text = value.end ? `${start} \u2192 ${formatOne(value.end, value.includeTime)}` : start;
  if (formatted.size > 5000) formatted.clear();
  formatted.set(key, text);
  return text;
}

/** Plain text of a cell, for display, search, copy and sorting in the browser mock. */
export function cellText(property: Property, value: unknown): string {
  if (value === null || value === undefined) return '';
  const error = cellError(value);
  if (error) return t('model.error', { error });
  switch (property.propertyType) {
    case 'checkbox':
      return value === true ? t('model.checked') : t('model.unchecked');
    case 'select':
    case 'status': {
      const option = parseOptions(property).find((o) => o.id === value);
      return option ? option.name : '';
    }
    case 'multi_select': {
      const options = parseOptions(property);
      return Array.isArray(value)
        ? value
            .map((id) => options.find((o) => o.id === id)?.name)
            .filter(Boolean)
            .join(', ')
        : '';
    }
    case 'date':
    case 'created_time':
    case 'last_edited_time': {
      const date = asDateValue(value);
      return date ? formatDate(date) : '';
    }
    case 'files':
      return Array.isArray(value)
        ? value.map((f) => (f as { name?: string }).name ?? '').join(', ')
        : '';
    case 'rating':
      return typeof value === 'number' ? '★'.repeat(value) : '';
    case 'relation':
      return Array.isArray(value) ? t('model.linked', { count: value.length }) : '';
    default:
      if (Array.isArray(value)) return value.join(', ');
      return String(value);
  }
}

// View settings stored on a view

export interface ViewLayout {
  /** Property ids that are hidden in this view. */
  hidden: string[];
  /** Property ids in display order; properties not listed follow in their natural order. */
  order: string[];
  widths: Record<string, number>;
  rowHeight: 'compact' | 'normal' | 'tall';
  cardSize: 'small' | 'medium' | 'large';
  /** Property whose image or text is shown as a gallery cover. */
  coverPropertyId: string | null;
  collapsedGroups: string[];
  /** Date property used by calendar and timeline views (the start). */
  dateProperty: string | null;
  /** Optional end date property for timeline views. */
  endDateProperty: string | null;
  calendarMode: 'month' | 'week';
  timelineZoom: 'days' | 'weeks' | 'months';
  /** Footer calculation of each property in a table view. */
  aggregates: Record<string, AggregateOp>;
  openMode: 'peek' | 'modal' | 'page';
}

export const DEFAULT_LAYOUT: ViewLayout = {
  hidden: [],
  order: [],
  widths: {},
  rowHeight: 'normal',
  cardSize: 'medium',
  coverPropertyId: null,
  collapsedGroups: [],
  dateProperty: null,
  endDateProperty: null,
  calendarMode: 'month',
  timelineZoom: 'weeks',
  aggregates: {},
  openMode: 'peek',
};

export function parseLayout(
  view: Pick<DatabaseView, 'layoutConfig'> | null | undefined,
): ViewLayout {
  if (!view?.layoutConfig) return { ...DEFAULT_LAYOUT };
  try {
    const parsed = JSON.parse(view.layoutConfig) as Partial<ViewLayout>;
    return { ...DEFAULT_LAYOUT, ...parsed };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function parseFilter(
  view: Pick<DatabaseView, 'filterQuery'> | null | undefined,
): FilterNode | null {
  if (!view?.filterQuery) return null;
  try {
    return JSON.parse(view.filterQuery) as FilterNode;
  } catch {
    return null;
  }
}

export function parseSorts(view: Pick<DatabaseView, 'sortQuery'> | null | undefined): SortSpec[] {
  if (!view?.sortQuery) return [];
  try {
    const parsed: unknown = JSON.parse(view.sortQuery);
    return Array.isArray(parsed) ? (parsed as SortSpec[]) : [];
  } catch {
    return [];
  }
}

export function parseGroup(
  view: Pick<DatabaseView, 'groupBy'> | null | undefined,
): GroupSpec | null {
  if (!view?.groupBy) return null;
  try {
    return JSON.parse(view.groupBy) as GroupSpec;
  } catch {
    return null;
  }
}

/** Properties in the order a view shows them, without the hidden ones. */
export function visibleProperties(properties: Property[], layout: ViewLayout): Property[] {
  const order = new Map(layout.order.map((id, index) => [id, index]));
  const sorted = [...properties].sort((a, b) => {
    const ia = order.get(a.id);
    const ib = order.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return a.position - b.position;
  });
  return sorted.filter((p) => p.propertyType === 'title' || !layout.hidden.includes(p.id));
}

export function titleProperty(properties: Property[]): Property | undefined {
  return properties.find((p) => p.propertyType === 'title');
}

export function rowTitle(row: DatabaseRow, properties: Property[]): string {
  const title = titleProperty(properties);
  const value = title ? parseValues(row)[title.id] : null;
  return typeof value === 'string' && value.trim() ? value : t('model.untitled');
}

/** Whether a filter tree has at least one condition. */
export function filterIsEmpty(filter: FilterNode | null): boolean {
  if (!filter) return true;
  if (filter.kind === 'condition') return false;
  return filter.filters.every(filterIsEmpty);
}

export function newId(): string {
  return crypto.randomUUID();
}

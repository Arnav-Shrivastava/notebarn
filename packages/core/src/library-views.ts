// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Translates the saved views of the Phase 2 library table (kept in the browser's `localStorage`)
 * into views of the References database.
 *
 * The old views filtered by a handful of named fields; the database filters by property id. A
 * view keeps its name, filters, search, sorts, column order, visibility and widths. What the
 * database cannot express is reported in `notes` so nothing is dropped silently.
 */

export type LegacyFilterField =
  | 'title'
  | 'creators'
  | 'container'
  | 'year'
  | 'status'
  | 'tag'
  | 'itemType'
  | 'hasAttachment';

export type LegacyFilterOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'not_equals'
  | 'starts_with'
  | 'is_empty'
  | 'is_not_empty'
  | 'before'
  | 'after';

export interface LegacyFilter {
  id: string;
  field: LegacyFilterField;
  operator: LegacyFilterOperator;
  value: string;
}

export interface LegacyFilterGroup {
  id: string;
  conjunction: 'and' | 'or';
  filters: LegacyFilter[];
}

export interface LegacySavedView {
  id: string;
  name: string;
  filterGroups: LegacyFilterGroup[];
  searchQuery: string;
  sort: { id: string; desc: boolean }[];
  groupBy: 'status' | 'year' | 'tag' | 'collection' | null;
  columnVisibility: Record<string, boolean>;
  columnOrder: string[];
  columnSizing: Record<string, number>;
}

export type TranslatedFilter =
  | { kind: 'group'; logic: 'and' | 'or'; filters: TranslatedFilter[] }
  | { kind: 'condition'; propertyId: string; operator: string; value?: unknown };

export interface TranslatedView {
  name: string;
  filter: TranslatedFilter | null;
  sorts: { propertyId: string; direction: 'asc' | 'desc' }[];
  group: { propertyId: string; direction: 'asc' | 'desc' } | null;
  layout: { hidden: string[]; order: string[]; widths: Record<string, number> };
  /** Things the new view could not keep, in words a person can act on. */
  notes: string[];
}

export interface TranslationContext {
  /** The property id of a reference field such as `status` or `date_added`. */
  propertyId: (field: string) => string;
  /** Tags of the workspace, to turn the tag names old filters used into ids. */
  tags: { id: string; name: string }[];
  /** Item types as `{id, name}` so a filter typed as "Journal article" still finds its option. */
  itemTypes: { id: string; name: string }[];
}

/** The ids the old table used for its columns, and the reference field each one shows. */
const COLUMN_FIELDS: Record<string, string> = {
  title: 'title',
  type: 'item_type',
  creators: 'creators',
  year: 'year',
  container: 'publication_title',
  tags: 'tags',
  status: 'status',
  dateAdded: 'date_added',
  attachments: 'attachments',
};

const STATUS_NAMES: Record<string, string> = {
  to_read: 'to_read',
  'to read': 'to_read',
  reading: 'reading',
  done: 'done',
};

/** Matches nothing: a tag or option that no longer exists. */
const NEVER = '\u0000';

function condition(propertyId: string, operator: string, value?: unknown): TranslatedFilter {
  return value === undefined
    ? { kind: 'condition', propertyId, operator }
    : { kind: 'condition', propertyId, operator, value };
}

function negative(operator: LegacyFilterOperator): boolean {
  return operator === 'not_contains' || operator === 'not_equals';
}

function translateFilter(
  filter: LegacyFilter,
  ctx: TranslationContext,
  notes: string[],
): TranslatedFilter | null {
  const value = filter.value.trim();
  const lower = value.toLowerCase();
  const op = filter.operator;
  const emptiness = op === 'is_empty' || op === 'is_not_empty';

  switch (filter.field) {
    case 'title':
    case 'creators':
    case 'container': {
      const field =
        filter.field === 'title'
          ? 'title'
          : filter.field === 'creators'
            ? 'creators'
            : 'publication_title';
      if (op === 'before' || op === 'after') return unsupported(filter, notes);
      return emptiness
        ? condition(ctx.propertyId(field), op)
        : condition(ctx.propertyId(field), op, value);
    }
    case 'year': {
      const id = ctx.propertyId('year');
      if (emptiness) return condition(id, op);
      const year = Number.parseInt(value, 10);
      if (Number.isNaN(year)) return unsupported(filter, notes);
      const mapped: Record<string, string> = {
        before: 'less_than',
        after: 'greater_than',
        equals: 'equals',
        contains: 'equals',
        starts_with: 'equals',
        not_equals: 'not_equals',
        not_contains: 'not_equals',
      };
      const operator = mapped[op];
      return operator ? condition(id, operator, year) : unsupported(filter, notes);
    }
    case 'status':
    case 'itemType': {
      const id = ctx.propertyId(filter.field === 'status' ? 'status' : 'item_type');
      if (emptiness) return condition(id, op);
      const resolved =
        filter.field === 'status'
          ? (STATUS_NAMES[lower] ?? STATUS_NAMES[lower.replace(/\s+/g, '_')])
          : ctx.itemTypes.find(
              (t) => t.id.toLowerCase() === lower || t.name.toLowerCase() === lower,
            )?.id;
      if (op === 'before' || op === 'after') return unsupported(filter, notes);
      return condition(id, negative(op) ? 'not_equals' : 'equals', resolved ?? NEVER);
    }
    case 'tag': {
      const id = ctx.propertyId('tags');
      if (emptiness) return condition(id, op);
      if (op === 'before' || op === 'after') return unsupported(filter, notes);
      // The old filter compared against the tag names joined into one text, so "contains" matched
      // part of a name; "is" matched a whole tag name.
      const exact = op === 'equals' || op === 'not_equals';
      const matches = ctx.tags.filter((t) =>
        exact ? t.name.toLowerCase() === lower : t.name.toLowerCase().includes(lower),
      );
      const ids = matches.length > 0 ? matches.map((t) => t.id) : [NEVER];
      const any: TranslatedFilter =
        ids.length === 1
          ? condition(id, 'contains', ids[0])
          : {
              kind: 'group',
              logic: 'or',
              filters: ids.map((tagId) => condition(id, 'contains', tagId)),
            };
      if (!negative(op)) return any;
      return ids.length === 1
        ? condition(id, 'not_contains', ids[0])
        : {
            kind: 'group',
            logic: 'and',
            filters: ids.map((tagId) => condition(id, 'not_contains', tagId)),
          };
    }
    case 'hasAttachment': {
      const id = ctx.propertyId('attachments');
      if (emptiness) return condition(id, op === 'is_empty' ? 'equals' : 'greater_than', 0);
      const wantsAttachment = lower === 'true' || lower === 'yes' || lower === '1';
      const positive = negative(op) ? !wantsAttachment : wantsAttachment;
      return positive ? condition(id, 'greater_than', 0) : condition(id, 'equals', 0);
    }
    default:
      return unsupported(filter, notes);
  }
}

function unsupported(filter: LegacyFilter, notes: string[]): null {
  notes.push(
    `A filter on ${filter.field} "${filter.operator.replace('_', ' ')} ${filter.value}" has no equivalent and was left out.`,
  );
  return null;
}

/** The old text search: title, authors, publication, tags and citation key. */
export function searchFilter(
  query: string,
  ctx: Pick<TranslationContext, 'propertyId' | 'tags'>,
): TranslatedFilter | null {
  const text = query.trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  const filters: TranslatedFilter[] = [
    'title',
    'creators',
    'publication_title',
    'citation_key',
  ].map((field) => condition(ctx.propertyId(field), 'contains', text));
  for (const tag of ctx.tags) {
    if (tag.name.toLowerCase().includes(lower)) {
      filters.push(condition(ctx.propertyId('tags'), 'contains', tag.id));
    }
  }
  return { kind: 'group', logic: 'or', filters };
}

export function translateSavedView(view: LegacySavedView, ctx: TranslationContext): TranslatedView {
  const notes: string[] = [];

  const groups: TranslatedFilter[] = [];
  for (const group of view.filterGroups) {
    const parts = group.filters
      .map((f) => translateFilter(f, ctx, notes))
      .filter((f): f is TranslatedFilter => f !== null);
    if (parts.length > 0) groups.push({ kind: 'group', logic: group.conjunction, filters: parts });
  }
  const search = searchFilter(view.searchQuery ?? '', ctx);
  if (search) groups.push(search);
  const filter: TranslatedFilter | null =
    groups.length === 0 ? null : { kind: 'group', logic: 'and', filters: groups };

  const sorts: TranslatedView['sorts'] = [];
  for (const rule of view.sort) {
    const field = rule.id === 'createdAt' ? 'date_added' : COLUMN_FIELDS[rule.id];
    if (!field) continue;
    if (field === 'tags') {
      notes.push('Sorting by tags is not available for databases and was left out.');
      continue;
    }
    sorts.push({ propertyId: ctx.propertyId(field), direction: rule.desc ? 'desc' : 'asc' });
  }

  let group: TranslatedView['group'] = null;
  if (view.groupBy === 'status') group = { propertyId: ctx.propertyId('status'), direction: 'asc' };
  else if (view.groupBy === 'year')
    group = { propertyId: ctx.propertyId('year'), direction: 'asc' };
  else if (view.groupBy === 'tag' || view.groupBy === 'collection') {
    notes.push(
      `Grouping by ${view.groupBy} is not available for databases yet, so this view shows its items ungrouped.`,
    );
  }

  const hidden: string[] = [];
  for (const [column, visible] of Object.entries(view.columnVisibility)) {
    const field = COLUMN_FIELDS[column];
    if (field && visible === false) hidden.push(ctx.propertyId(field));
  }
  // Columns the old table never had stay hidden, so a migrated view looks the way it did.
  const known = new Set(Object.values(COLUMN_FIELDS));
  for (const extra of ['date', 'doi', 'citation_key', 'collections', 'last_edited']) {
    if (!known.has(extra)) hidden.push(ctx.propertyId(extra));
  }
  const order = view.columnOrder
    .map((column) => COLUMN_FIELDS[column])
    .filter((field): field is string => Boolean(field))
    .map((field) => ctx.propertyId(field));
  const widths: Record<string, number> = {};
  for (const [column, width] of Object.entries(view.columnSizing)) {
    const field = COLUMN_FIELDS[column];
    if (field && Number.isFinite(width) && width > 0) widths[ctx.propertyId(field)] = width;
  }

  return {
    name: view.name.trim() || 'Untitled view',
    filter,
    sorts,
    group,
    layout: { hidden, order, widths },
    notes,
  };
}

/** Whether a stored value looks like a list of saved views of the old library. */
export function parseLegacyViews(raw: string | null): LegacySavedView[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is LegacySavedView =>
        !!v &&
        typeof v === 'object' &&
        typeof (v as LegacySavedView).id === 'string' &&
        typeof (v as LegacySavedView).name === 'string' &&
        Array.isArray((v as LegacySavedView).filterGroups) &&
        Array.isArray((v as LegacySavedView).sort),
    );
  } catch {
    return [];
  }
}

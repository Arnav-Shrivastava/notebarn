// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AggregateResult,
  AggregateSpec,
  CreateDatabaseInput,
  CreatePropertyInput,
  CreateRowInput,
  CreateViewInput,
  Database,
  DatabaseRow,
  DatabaseView,
  FilterNode,
  FilterOperator,
  GroupSummary,
  Page,
  Property,
  QueryResult,
  QuerySpec,
  TrashedDatabase,
  UpdateDatabaseInput,
  UpdatePropertyInput,
  UpdateRowInput,
  UpdateViewInput,
  WorkflowDatabases,
} from '@notebarn/core';
import { resolveDateValue } from '@notebarn/core';
import type { MockSelectionCells } from '../canvas/mockCanvas';
import {
  asDateValue,
  filterKindFor,
  isComputed,
  newId,
  OPTION_COLORS,
  parseOptions,
  type SelectOption,
} from './model';
import {
  DEFAULT_LIBRARY_VIEWS,
  isReferencesDatabaseId,
  REFERENCE_FIELDS,
  type ReferenceField,
  referenceFieldOf,
  referencePropertyId,
  referencesDatabaseId,
  referenceViewId,
  resolveFieldMarkers,
  yearOfDate,
} from './referenceFields';
import {
  PROJECT_FIELDS,
  PROJECT_VIEWS,
  projectsDatabaseId,
  TASK_FIELDS,
  TASK_VIEWS,
  tasksDatabaseId,
  type WorkflowFieldDef,
  type WorkflowViewDef,
  workflowFieldId,
} from './workflowFields';

/** A reference as the References database sees it. */
export interface MockReferenceRecord {
  id: string;
  workspaceId: string;
  itemType: string;
  title: string;
  creatorsSummary: string;
  date: string | null;
  publicationTitle: string | null;
  doi: string | null;
  citationKey: string | null;
  status: string;
  tagIds: string[];
  collectionIds: string[];
  attachmentsCount: number;
  /** The status of the last check, or `null` when it was never checked. */
  verification: string | null;
  /** The most serious open retraction notice, or `null` when there is none. */
  retraction: string | null;
  /** `has_notes` when a source note is open, otherwise `null`. */
  sourceNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The fields of a reference a table cell can change. `null` clears a field. */
export interface MockReferenceUpdate {
  title?: string;
  itemType?: string;
  date?: string | null;
  publicationTitle?: string | null;
  doi?: string | null;
  citationKey?: string | null;
  status?: string;
}

/** The reference library of the browser mock, which the References database reads. */
export interface MockReferenceHost {
  listReferences(workspaceId: string): MockReferenceRecord[];
  findReference(id: string): MockReferenceRecord | null;
  updateReference(id: string, update: MockReferenceUpdate): void;
  createReference(workspaceId: string): string;
  deleteReference(id: string): void;
  tagOptions(workspaceId: string): { id: string; name: string }[];
  collectionOptions(workspaceId: string): { id: string; name: string }[];
}

/** What the mock needs from the rest of the browser mock store. */
export interface MockDatabaseHost {
  createPage(workspaceId: string, title: string): Page;
  renamePage(pageId: string, title: string): void;
  getPage(pageId: string): Page | null;
  /** Removes a page for good (the page of a purged row). */
  removePage(pageId: string): void;
  references: MockReferenceHost;
  /** What a table of canvas items reads (prompt 4.6). */
  canvasSelection: {
    cells(canvasId: string, itemIds: string[]): Map<string, MockSelectionCells>;
    canvasName(canvasId: string): string;
  };
}

/** Ids of the hidden databases behind "Open selection as table". */
export const CANVAS_SELECTION_PREFIX = 'db-canvas-selection-';

/** The properties of a selection table, in order (Rust: `FIELDS` in `canvas_selection.rs`). */
const SELECTION_FIELDS: {
  key: keyof MockSelectionCells;
  name: string;
  kind: 'title' | 'text' | 'number';
}[] = [
  { key: 'type', name: 'Type', kind: 'text' },
  { key: 'title', name: 'Title or text', kind: 'title' },
  { key: 'source', name: 'Source', kind: 'text' },
  { key: 'status', name: 'Source status', kind: 'text' },
  { key: 'section', name: 'Section', kind: 'text' },
  { key: 'colour', name: 'Colour', kind: 'text' },
  { key: 'page', name: 'Page', kind: 'number' },
  { key: 'updated', name: 'Updated', kind: 'text' },
];

const REFERENCE_BLOCKED_TYPES = new Set([
  'formula',
  'relation',
  'rollup',
  'files',
  'id',
  'created_time',
  'last_edited_time',
]);

type Values = Record<string, unknown>;

interface StoredRow {
  row: DatabaseRow;
  values: Values;
  /** The row's `valuesJson` is filled in only for rows that are returned. */
  lazy?: boolean;
}

const VIEW_TYPES = ['table', 'board', 'list', 'gallery', 'calendar', 'timeline'];
const DESKTOP_ONLY = new Set(['formula', 'relation', 'rollup']);
const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 20_000;

function fail(message: string): never {
  throw new Error(message);
}

function now(): string {
  return new Date().toISOString();
}

function sameCaseInsensitive(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function normalizeOptions(raw: unknown, status: boolean): SelectOption[] {
  if (!Array.isArray(raw)) fail('Options must be a list.');
  const ids = new Set<string>();
  const names = new Set<string>();
  return raw.map((option) => {
    const o = (option ?? {}) as Partial<SelectOption>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    if (!name) fail('Every option needs a name.');
    const color = o.color ?? 'default';
    if (!(OPTION_COLORS as readonly string[]).includes(color)) {
      fail(`Unknown option color '${color}'. Choose one of: ${OPTION_COLORS.join(', ')}.`);
    }
    const id = o.id ?? newId();
    if (ids.has(id)) fail('Two options share the same id.');
    if (names.has(name.toLowerCase())) fail(`The option name '${name}' is used twice.`);
    ids.add(id);
    names.add(name.toLowerCase());
    const normalized: SelectOption = { id, name, color };
    if (status) normalized.group = o.group ?? 'todo';
    return normalized;
  });
}

function normalizeConfig(type: string, config: string | null | undefined): string | null {
  let map: Record<string, unknown> = {};
  if (config?.trim()) {
    try {
      const parsed: unknown = JSON.parse(config);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      map = parsed as Record<string, unknown>;
    } catch {
      fail('Property settings must be a JSON object. Check the settings and try again.');
    }
  }
  if (type === 'select' || type === 'multi_select' || type === 'status') {
    const defaults: SelectOption[] = [
      { id: 'not-started', name: 'Not started', color: 'gray', group: 'todo' },
      { id: 'in-progress', name: 'In progress', color: 'blue', group: 'in_progress' },
      { id: 'done', name: 'Done', color: 'green', group: 'done' },
    ];
    map.options =
      map.options !== undefined
        ? normalizeOptions(map.options, type === 'status')
        : type === 'status'
          ? defaults
          : [];
  }
  return Object.keys(map).length ? JSON.stringify(map) : null;
}

function normalizeDate(value: unknown): unknown {
  const asObject = typeof value === 'string' ? { start: value } : value;
  if (!asObject || typeof asObject !== 'object')
    fail('A date must be text or an object with a start date.');
  const d = asObject as {
    start?: unknown;
    end?: unknown;
    includeTime?: unknown;
    reminderMinutes?: unknown;
  };
  const valid = (s: unknown): s is string =>
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(s);
  if (!valid(d.start))
    fail(
      `'${String(d.start)}' is not a valid date. Use a format like 2026-11-18 or 2026-11-18T09:30.`,
    );
  const end = d.end === undefined || d.end === null ? null : d.end;
  if (end !== null) {
    if (!valid(end))
      fail(
        `'${String(end)}' is not a valid date. Use a format like 2026-11-18 or 2026-11-18T09:30.`,
      );
    if (end.length === d.start.length && end < d.start)
      fail('The end date cannot be before the start date.');
  }
  return {
    start: d.start,
    end,
    includeTime: typeof d.includeTime === 'boolean' ? d.includeTime : d.start.length > 10,
    reminderMinutes: typeof d.reminderMinutes === 'number' ? d.reminderMinutes : null,
  };
}

function normalizeCell(property: Property, value: unknown): unknown {
  const type = property.propertyType;
  if (isComputed(type))
    fail(`'${property.name}' is calculated automatically and cannot be edited.`);
  if (value === null || value === undefined) return null;
  const name = property.name;
  switch (type) {
    case 'title':
    case 'text':
    case 'citation':
      if (typeof value !== 'string') fail(`${name} must be text.`);
      return value;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(`'${name}' must be a number.`);
      return value;
    case 'checkbox':
      if (typeof value !== 'boolean') fail(`'${name}' must be checked or unchecked.`);
      return value;
    case 'select':
    case 'status': {
      const ids = parseOptions(property).map((o) => o.id);
      if (typeof value !== 'string' || !ids.includes(value)) {
        fail(`'${String(value)}' is not an option of '${name}'. Add the option first.`);
      }
      return value;
    }
    case 'multi_select': {
      const ids = parseOptions(property).map((o) => o.id);
      if (!Array.isArray(value)) fail(`'${name}' must be a list of options.`);
      for (const id of value) {
        if (typeof id !== 'string' || !ids.includes(id)) {
          fail(`'${String(id)}' is not an option of '${name}'. Add the option first.`);
        }
      }
      if (new Set(value).size !== value.length) fail(`'${name}' lists the same option twice.`);
      return value;
    }
    case 'date':
      return normalizeDate(value);
    case 'url':
      if (typeof value !== 'string' || !/^https?:\/\/[^\s/]+/i.test(value.trim())) {
        fail('That is not a valid web address. Start it with http:// or https://.');
      }
      return value.trim();
    case 'email':
      if (typeof value !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(value.trim())) {
        fail('That is not a valid email address. Use a format like name@example.com.');
      }
      return value.trim();
    case 'phone':
      if (typeof value !== 'string' || !/^[\d\s+\-().]{3,}$/.test(value.trim())) {
        fail(
          'That is not a valid phone number. Use digits with optional +, spaces, dashes or brackets.',
        );
      }
      return value.trim();
    case 'rating':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
        fail(`'${name}' must be a rating from 1 to 5.`);
      }
      return value;
    case 'doi': {
      if (typeof value !== 'string') fail(`${name} must be text.`);
      const m = value.trim().match(/10\.\d{4,9}\/\S+/);
      if (!m) fail('That is not a valid DOI. A DOI looks like 10.1000/xyz123.');
      return m[0].toLowerCase();
    }
    case 'page_range': {
      if (typeof value !== 'string') fail(`${name} must be text.`);
      const cleaned = value.trim().replace(/[–—]/g, '-');
      if (!/^[A-Za-z]?\d+(-[A-Za-z]?\d+)?$/.test(cleaned))
        fail('That is not a valid page range. Use a format like 12 or 12-15.');
      return cleaned;
    }
    case 'files':
      if (!Array.isArray(value)) fail('Files must be a list.');
      return value;
    default:
      return value;
  }
}

// Query engine

function cellOf(stored: StoredRow, property: Property): unknown {
  switch (property.propertyType) {
    case 'created_time':
      return stored.row.createdAt;
    case 'last_edited_time':
      return stored.row.updatedAt;
    case 'id':
      return stored.values[property.id] ?? null;
    case 'date': {
      const date = asDateValue(stored.values[property.id]);
      return date ? date.start : null;
    }
    default:
      return stored.values[property.id] ?? null;
  }
}

function isEmptyCell(kind: ReturnType<typeof filterKindFor>, value: unknown): boolean {
  switch (kind) {
    case 'bool':
      return value !== true;
    case 'multi':
    case 'files':
    case 'relation':
      return !Array.isArray(value) || value.length === 0;
    case 'number':
      return value === null || value === undefined;
    default:
      return value === null || value === undefined || value === '';
  }
}

function compareValues(
  kind: ReturnType<typeof filterKindFor>,
  a: unknown,
  b: unknown,
  operator: FilterOperator,
): boolean {
  let order: number;
  if (kind === 'number') {
    if (typeof a !== 'number' || typeof b !== 'number') return false;
    order = a - b;
  } else if (kind === 'date') {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const wanted = resolveDateValue(b);
    const left = a.slice(0, wanted.length);
    order = left < wanted ? -1 : left > wanted ? 1 : 0;
  } else {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    order = a.toLowerCase().localeCompare(b.toLowerCase());
  }
  switch (operator) {
    case 'greater_than':
      return order > 0;
    case 'greater_than_or_equal':
      return order >= 0;
    case 'less_than':
      return order < 0;
    default:
      return order <= 0;
  }
}

function matchesCondition(
  stored: StoredRow,
  property: Property,
  operator: FilterOperator,
  value: unknown,
): boolean {
  const kind = filterKindFor(property.propertyType);
  const cell = cellOf(stored, property);
  if (operator === 'is_empty') return isEmptyCell(kind, cell);
  if (operator === 'is_not_empty') return !isEmptyCell(kind, cell);
  if (value === null || value === undefined)
    fail(`The filter on '${property.name}' needs a value.`);
  const unsupported = () =>
    fail(
      `'${property.name}' does not support that filter. Choose a different filter for this property.`,
    );

  switch (operator) {
    case 'equals':
    case 'not_equals': {
      let positive: boolean;
      if (kind === 'text')
        positive = typeof cell === 'string' && cell.toLowerCase() === String(value).toLowerCase();
      else if (kind === 'number') positive = cell === value;
      else if (kind === 'bool') positive = (cell === true) === (value === true);
      else if (kind === 'choice') positive = cell === value;
      else if (kind === 'date')
        positive = typeof cell === 'string' && cell.startsWith(resolveDateValue(String(value)));
      else return unsupported();
      return operator === 'equals' ? positive : cell === null || !positive;
    }
    case 'contains':
    case 'not_contains': {
      let positive: boolean;
      if (kind === 'text')
        positive =
          typeof cell === 'string' && cell.toLowerCase().includes(String(value).toLowerCase());
      else if (kind === 'multi') positive = Array.isArray(cell) && cell.includes(value);
      else return unsupported();
      return operator === 'contains' ? positive : !positive;
    }
    case 'starts_with':
    case 'ends_with': {
      if (kind !== 'text') return unsupported();
      const needle = String(value).toLowerCase();
      if (!needle) fail(`The filter on '${property.name}' needs some text.`);
      const text = typeof cell === 'string' ? cell.toLowerCase() : '';
      return operator === 'starts_with' ? text.startsWith(needle) : text.endsWith(needle);
    }
    case 'is_between': {
      if (!Array.isArray(value) || value.length !== 2)
        fail(`The range filter on '${property.name}' needs a start and an end.`);
      if (kind !== 'number' && kind !== 'date' && kind !== 'text') return unsupported();
      return (
        compareValues(kind, cell, value[0], 'greater_than_or_equal') &&
        compareValues(kind, cell, value[1], 'less_than_or_equal')
      );
    }
    default:
      if (kind !== 'number' && kind !== 'date' && kind !== 'text') return unsupported();
      return compareValues(kind, cell, value, operator);
  }
}

function matchesFilter(
  node: FilterNode,
  stored: StoredRow,
  byId: Map<string, Property>,
  depth = 0,
): boolean | null {
  if (depth > 8) fail('Filters can be nested at most 8 levels deep.');
  if (node.kind === 'condition') {
    const property = byId.get(node.propertyId);
    if (!property)
      fail('A property used here no longer exists. Remove it from the view and try again.');
    if (DESKTOP_ONLY.has(property.propertyType)) {
      fail(`'${property.name}' is only available in the desktop app.`);
    }
    return matchesCondition(stored, property, node.operator, node.value);
  }
  const results = node.filters
    .map((child) => matchesFilter(child, stored, byId, depth + 1))
    .filter((r): r is boolean => r !== null);
  if (results.length === 0) return null;
  return node.logic === 'and' ? results.every(Boolean) : results.some(Boolean);
}

function sortKey(property: Property, stored: StoredRow): number | string | boolean | null {
  const cell = cellOf(stored, property);
  if (cell === null || cell === undefined || cell === '') return null;
  const kind = filterKindFor(property.propertyType);
  if (kind === 'choice') {
    const rank = parseOptions(property).findIndex((o) => o.id === cell);
    return rank === -1 ? 9999 : rank;
  }
  if (kind === 'text') return String(cell).toLowerCase();
  if (kind === 'bool') return cell === true ? 1 : 0;
  return cell as number | string;
}

function groupKey(property: Property, stored: StoredRow): unknown {
  const kind = filterKindFor(property.propertyType);
  const cell = cellOf(stored, property);
  if (kind === 'bool') return cell === true;
  if (kind === 'date') return typeof cell === 'string' ? cell.slice(0, 10) : null;
  return cell === undefined || cell === '' ? null : cell;
}

function aggregate(spec: AggregateSpec, rows: StoredRow[], property: Property): unknown {
  if (spec.op === 'count') return rows.length;
  const kind = filterKindFor(property.propertyType);
  const cells = rows.map((r) => cellOf(r, property));
  const empty = (c: unknown) => isEmptyCell(kind, c);
  switch (spec.op) {
    case 'count_empty':
      return cells.filter(empty).length;
    case 'count_not_empty':
      return cells.filter((c) => !empty(c)).length;
    case 'count_unique':
      return new Set(
        cells.filter((c) => c !== null && c !== undefined).map((c) => JSON.stringify(c)),
      ).size;
    case 'sum':
    case 'average':
    case 'min':
    case 'max': {
      if (kind !== 'number' && !(kind === 'date' && (spec.op === 'min' || spec.op === 'max'))) {
        fail(
          `'${property.name}' does not support that calculation. Choose a different one for this property.`,
        );
      }
      const values = cells.filter(
        (c): c is number | string => typeof c === 'number' || typeof c === 'string',
      );
      if (spec.op === 'sum') return (values as number[]).reduce((a, b) => a + b, 0);
      if (values.length === 0) return null;
      if (spec.op === 'average')
        return (values as number[]).reduce((a, b) => a + b, 0) / values.length;
      const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return spec.op === 'min' ? sorted[0] : sorted[sorted.length - 1];
    }
    case 'percent_checked':
      if (kind !== 'bool')
        fail(
          `'${property.name}' does not support that calculation. Choose a different one for this property.`,
        );
      return rows.length === 0 ? 0 : (100 * cells.filter((c) => c === true).length) / rows.length;
    default:
      return null;
  }
}

const LIBRARY_HIDDEN = ['@date', '@doi', '@citation_key', '@collections', '@last_edited'];
const LIBRARY_LAYOUT = {
  hidden: LIBRARY_HIDDEN,
  order: [
    '@title',
    '@item_type',
    '@creators',
    '@year',
    '@publication_title',
    '@tags',
    '@status',
    '@verification',
    '@retraction',
    '@source_notes',
    '@date_added',
    '@attachments',
  ],
  widths: {
    '@title': 320,
    '@item_type': 110,
    '@creators': 180,
    '@year': 70,
    '@publication_title': 160,
    '@tags': 150,
    '@status': 110,
    '@verification': 180,
    '@retraction': 150,
    '@source_notes': 130,
    '@date_added': 110,
    '@attachments': 48,
  },
};

/** The layout of each default library view, with `@field` markers for property ids. */
const DEFAULT_LIBRARY_LAYOUT: Record<string, string> = {
  'view-all': JSON.stringify(LIBRARY_LAYOUT),
  'view-to-read': JSON.stringify(LIBRARY_LAYOUT),
  'view-reading': JSON.stringify(LIBRARY_LAYOUT),
  'view-by-status': JSON.stringify({
    ...LIBRARY_LAYOUT,
    hidden: [...LIBRARY_HIDDEN, '@date_added'],
  }),
};

export class MockDatabaseStore {
  private databases: Database[] = [];
  private properties: Property[] = [];
  private rows = new Map<string, StoredRow>();
  private views: DatabaseView[] = [];
  /** Values of properties added to references, by reference id then property id. */
  private customValues = new Map<string, Values>();
  /** Open selection tables: the canvas and the items they show. Session state, like Rust. */
  private selections = new Map<string, { canvasId: string; itemIds: string[] }>();

  constructor(private host: MockDatabaseHost) {}

  // The built-in References database

  /** The References database of a workspace, created with its system properties and views. */
  ensureReferencesDatabase(workspaceId: string): Database {
    const id = referencesDatabaseId(workspaceId);
    const existing = this.databases.find((d) => d.id === id && !d.deletedAt);
    if (existing) return { ...existing };
    const stamp = now();
    const database: Database = {
      id,
      workspaceId,
      pageId: null,
      name: 'References',
      description: 'Your reference library',
      isBuiltin: true,
      icon: 'book-open',
      coverUrl: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.databases.push(database);
    REFERENCE_FIELDS.forEach((field, index) => {
      this.properties.push({
        id: referencePropertyId(id, field.key),
        workspaceId,
        databaseId: id,
        name: field.name,
        propertyType: field.kind,
        config: field.config,
        isSystem: true,
        description: null,
        position: index + 1,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      });
    });
    DEFAULT_LIBRARY_VIEWS.forEach((view, index) => {
      this.views.push({
        id: referenceViewId(id, view.slug),
        workspaceId,
        databaseId: id,
        name: view.name,
        viewType: 'table',
        filterQuery: view.filter ? resolveFieldMarkers(view.filter, id) : null,
        sortQuery: resolveFieldMarkers(view.sort, id),
        groupBy: view.group ? resolveFieldMarkers(view.group, id) : null,
        layoutConfig: resolveFieldMarkers(DEFAULT_LIBRARY_LAYOUT[view.slug] ?? '{}', id),
        position: index + 1,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      });
    });
    return { ...database };
  }

  // Tables of canvas items (prompt 4.6)

  /** A hidden, read-only database whose rows are some canvas items, read again on every query. */
  openCanvasSelection(workspaceId: string, canvasId: string, itemIds: string[]): Database {
    if (itemIds.length === 0) fail('Select at least one item on the canvas first.');
    const id = `${CANVAS_SELECTION_PREFIX}${crypto.randomUUID()}`;
    const stamp = now();
    const database: Database = {
      id,
      workspaceId,
      pageId: null,
      name: `Selection from ${this.host.canvasSelection.canvasName(canvasId)}`,
      description: null,
      isBuiltin: true,
      icon: 'layout-grid',
      coverUrl: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.databases.push(database);
    SELECTION_FIELDS.forEach((field, index) => {
      this.properties.push({
        id: `${id}:${field.key}`,
        workspaceId,
        databaseId: id,
        name: field.name,
        propertyType: field.kind,
        config: '{"readOnly":true}',
        isSystem: true,
        description: null,
        position: index + 1,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      });
    });
    this.views.push({
      id: `${id}:view`,
      workspaceId,
      databaseId: id,
      name: 'Selection',
      viewType: 'table',
      filterQuery: null,
      sortQuery: null,
      groupBy: null,
      layoutConfig: null,
      position: 1,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    });
    this.selections.set(id, { canvasId, itemIds: [...itemIds] });
    return { ...database };
  }

  /** Forgets a selection table and removes its hidden database, properties and view. */
  closeCanvasSelection(databaseId: string): void {
    if (!databaseId.startsWith(CANVAS_SELECTION_PREFIX)) {
      fail('Only a selection table can be closed this way.');
    }
    this.selections.delete(databaseId);
    this.databases = this.databases.filter((d) => d.id !== databaseId);
    this.properties = this.properties.filter((p) => p.databaseId !== databaseId);
    this.views = this.views.filter((v) => v.databaseId !== databaseId);
  }

  private selectionRows(database: Database): StoredRow[] {
    const selection = this.selections.get(database.id);
    if (!selection) {
      fail('This selection was closed. Select the items on the canvas and open it again.');
    }
    const cells = this.host.canvasSelection.cells(selection.canvasId, selection.itemIds);
    return [...cells].map(([id, c]) => {
      const values: Values = {};
      for (const f of SELECTION_FIELDS) values[`${database.id}:${f.key}`] = c[f.key];
      return {
        row: {
          id,
          workspaceId: database.workspaceId,
          databaseId: database.id,
          pageId: null,
          valuesJson: JSON.stringify(values),
          createdAt: c.updated,
          updatedAt: c.updated,
          deletedAt: null,
          hlc: c.updated,
        },
        values,
      };
    });
  }

  // The built-in Projects and Tasks databases

  /** The Projects and Tasks databases of a workspace, created with their fields and views. */
  ensureWorkflowDatabases(workspaceId: string): WorkflowDatabases {
    const projects = this.ensureWorkflowDatabase(
      workspaceId,
      projectsDatabaseId(workspaceId),
      'Projects',
      'Research projects, papers and theses you are working on',
      'folder-kanban',
      PROJECT_FIELDS,
      PROJECT_VIEWS,
    );
    const tasks = this.ensureWorkflowDatabase(
      workspaceId,
      tasksDatabaseId(workspaceId),
      'Tasks',
      'Things to do, with due dates and reminders',
      'check-square',
      TASK_FIELDS,
      TASK_VIEWS,
    );
    return { projects, tasks };
  }

  private ensureWorkflowDatabase(
    workspaceId: string,
    id: string,
    name: string,
    description: string,
    icon: string,
    fields: WorkflowFieldDef[],
    views: WorkflowViewDef[],
  ): Database {
    const existing = this.databases.find((d) => d.id === id);
    if (existing) return { ...existing };
    const stamp = now();
    const database: Database = {
      id,
      workspaceId,
      pageId: null,
      name,
      description,
      isBuiltin: true,
      icon,
      coverUrl: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.databases.push(database);
    fields.forEach((field, index) => {
      this.properties.push({
        id: workflowFieldId(id, field.key),
        workspaceId,
        databaseId: id,
        name: field.name,
        propertyType: field.kind,
        config: field.config,
        isSystem: false,
        description: null,
        position: index + 1,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      });
    });
    views.forEach((view, index) => {
      const built = view.build(id);
      this.views.push({
        id: `${id}:${view.slug}`,
        workspaceId,
        databaseId: id,
        name: view.name,
        viewType: view.viewType,
        filterQuery: built.filter ? JSON.stringify(built.filter) : null,
        sortQuery: JSON.stringify(built.sort),
        groupBy: built.group ? JSON.stringify(built.group) : null,
        layoutConfig: JSON.stringify(built.layout),
        position: index + 1,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      });
    });
    return { ...database };
  }

  private isReferences(databaseId: string): boolean {
    return isReferencesDatabaseId(databaseId);
  }

  /** Lists the current tags and collections as the options of their properties. */
  private decorate(database: Database, properties: Property[]): Property[] {
    if (!this.isReferences(database.id)) return properties;
    return properties.map((property) => {
      const field = referenceFieldOf(database.id, property.id);
      if (field !== 'tags' && field !== 'collections') return property;
      const options = (
        field === 'tags'
          ? this.host.references.tagOptions(database.workspaceId)
          : this.host.references.collectionOptions(database.workspaceId)
      ).map((o) => ({ id: o.id, name: o.name, color: 'default' }));
      return { ...property, config: JSON.stringify({ readOnly: true, options }) };
    });
  }

  private referenceValues(database: Database, record: MockReferenceRecord): Values {
    const values: Values = {};
    const put = (field: ReferenceField, value: unknown) => {
      if (value === null || value === undefined || value === '') return;
      if (Array.isArray(value) && value.length === 0) return;
      values[referencePropertyId(database.id, field)] = value;
    };
    put('title', record.title);
    put('item_type', record.itemType);
    put('creators', record.creatorsSummary);
    put('year', yearOfDate(record.date));
    put('date', record.date);
    put('publication_title', record.publicationTitle);
    put('status', record.status);
    put('doi', record.doi);
    put('citation_key', record.citationKey);
    put('tags', record.tagIds);
    put('collections', record.collectionIds);
    put('verification', record.verification);
    put('retraction', record.retraction);
    put('source_notes', record.sourceNotes);
    values[referencePropertyId(database.id, 'attachments')] = record.attachmentsCount;
    const custom = this.customValues.get(record.id);
    if (custom) {
      const known = new Set(this.liveProperties(database.id).map((p) => p.id));
      for (const [propertyId, value] of Object.entries(custom)) {
        if (known.has(propertyId)) values[propertyId] = value;
      }
    }
    return values;
  }

  private referenceRow(database: Database, record: MockReferenceRecord, lazy: boolean): StoredRow {
    const values = this.referenceValues(database, record);
    return {
      row: {
        id: record.id,
        workspaceId: record.workspaceId,
        databaseId: database.id,
        pageId: null,
        valuesJson: lazy ? '{}' : JSON.stringify(values),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        deletedAt: null,
        hlc: record.updatedAt,
      },
      values,
      lazy,
    };
  }

  /** The References database a reference row belongs to, if the id is a reference. */
  private referenceDatabaseOf(
    rowId: string,
  ): { database: Database; record: MockReferenceRecord } | null {
    const record = this.host.references.findReference(rowId);
    if (!record) return null;
    return { database: this.ensureReferencesDatabase(record.workspaceId), record };
  }

  private updateReferenceRow(
    database: Database,
    record: MockReferenceRecord,
    input: UpdateRowInput,
  ): DatabaseRow {
    const properties = this.decorate(database, this.liveProperties(database.id));
    const byId = new Map(properties.map((p) => [p.id, p]));
    const update: MockReferenceUpdate = {};
    const custom: Values = {};
    for (const [propertyId, raw] of Object.entries(input.values as Values)) {
      const property = byId.get(propertyId);
      if (!property) fail(`Entity 'property' with ID '${propertyId}' was not found`);
      const field = referenceFieldOf(database.id, propertyId);
      const def = REFERENCE_FIELDS.find((f) => f.key === field);
      if (def && !def.writable) {
        fail(
          `'${property.name}' is calculated from the reference and cannot be edited in the table. Open the item to change it.`,
        );
      }
      const value = normalizeCell(property, raw);
      const text = typeof value === 'string' ? value.trim() : null;
      switch (field) {
        case 'title':
          if (!text) fail('A reference needs a title. Type one, or undo your change.');
          update.title = text;
          break;
        case 'item_type':
          if (!text) fail('A reference needs an item type. Choose one from the list.');
          update.itemType = text;
          break;
        case 'status':
          update.status = text || 'to_read';
          break;
        case 'date':
          update.date = text || null;
          break;
        case 'publication_title':
          update.publicationTitle = text || null;
          break;
        case 'doi':
          update.doi = text || null;
          break;
        case 'citation_key':
          update.citationKey = text || null;
          break;
        default:
          custom[propertyId] = value;
      }
    }
    if (Object.keys(update).length > 0) this.host.references.updateReference(record.id, update);
    if (Object.keys(custom).length > 0) {
      const next = { ...(this.customValues.get(record.id) ?? {}) };
      for (const [propertyId, value] of Object.entries(custom)) {
        if (value === null) delete next[propertyId];
        else next[propertyId] = value;
      }
      this.customValues.set(record.id, next);
    }
    const fresh = this.host.references.findReference(record.id) ?? record;
    return { ...this.referenceRow(database, fresh, false).row };
  }

  // Databases

  createDatabase(input: CreateDatabaseInput): Database {
    const name = input.name.trim();
    if (!name) fail('The database name cannot be empty.');
    const stamp = now();
    const database: Database = {
      id: newId(),
      workspaceId: input.workspaceId,
      pageId: input.pageId ?? null,
      name,
      description: input.description ?? null,
      isBuiltin: false,
      icon: input.icon ?? null,
      coverUrl: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.databases.push(database);
    this.addProperty(database, 'Name', 'title', null, null);
    this.addView(database, 'Table', 'table');
    return { ...database };
  }

  /** Name and deletion time of a database, including one in the Trash; `null` when gone. */
  databaseState(id: string): { deletedAt: string | null; name: string } | null {
    const found = this.databases.find((d) => d.id === id);
    return found ? { deletedAt: found.deletedAt, name: found.name } : null;
  }

  getDatabase(id: string): Database {
    const found = this.databases.find((d) => d.id === id && !d.deletedAt);
    if (!found) fail(`Entity 'database' with ID '${id}' was not found`);
    return { ...found };
  }

  listDatabases(workspaceId: string): Database[] {
    this.ensureWorkflowDatabases(workspaceId);
    return this.databases
      .filter(
        (d) =>
          d.workspaceId === workspaceId &&
          !d.deletedAt &&
          !d.id.startsWith(CANVAS_SELECTION_PREFIX),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({ ...d }));
  }

  updateDatabase(id: string, input: UpdateDatabaseInput): Database {
    const db = this.databases.find((d) => d.id === id && !d.deletedAt);
    if (!db) fail(`Entity 'database' with ID '${id}' was not found`);
    if (input.name !== undefined && input.name !== null) {
      if (!input.name.trim()) fail('The database name cannot be empty.');
      db.name = input.name.trim();
    }
    if (input.description !== undefined && input.description !== null)
      db.description = input.description;
    if (input.icon !== undefined && input.icon !== null) db.icon = input.icon;
    if (input.coverUrl !== undefined && input.coverUrl !== null) db.coverUrl = input.coverUrl;
    db.updatedAt = now();
    return { ...db };
  }

  deleteDatabase(id: string): void {
    const db = this.databases.find((d) => d.id === id && !d.deletedAt);
    if (!db) fail(`Entity 'database' with ID '${id}' was not found`);
    if (db.isBuiltin) fail('Built-in databases cannot be deleted.');
    db.deletedAt = now();
  }

  listTrashedDatabases(workspaceId: string): TrashedDatabase[] {
    return this.databases
      .filter((d) => d.workspaceId === workspaceId && d.deletedAt && !d.isBuiltin)
      .map((d) => ({
        id: d.id,
        name: d.name,
        rowCount: [...this.rows.values()].filter(
          ({ row }) => row.databaseId === d.id && !row.deletedAt,
        ).length,
        deletedAt: d.deletedAt ?? '',
      }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  restoreDatabase(id: string): void {
    const db = this.databases.find((d) => d.id === id && d.deletedAt);
    if (!db) fail(`Entity 'trashed database' with ID '${id}' was not found`);
    db.deletedAt = null;
  }

  /** Removes a deleted database, its rows and their pages, and the columns that link to it. */
  purgeDatabase(id: string): void {
    const db = this.databases.find((d) => d.id === id);
    if (!db) fail(`Entity 'database' with ID '${id}' was not found`);
    if (!db.deletedAt) fail('That database is not in the Trash, so it cannot be deleted for good.');
    for (const [rowId, { row }] of this.rows) {
      if (row.databaseId !== id) continue;
      if (row.pageId) this.host.removePage(row.pageId);
      this.rows.delete(rowId);
    }
    const setting = (property: Property, key: string): unknown =>
      (JSON.parse(property.config ?? '{}') as Record<string, unknown>)[key];
    const links = new Set(
      this.properties
        .filter((p) => p.propertyType === 'relation' && setting(p, 'targetDatabaseId') === id)
        .map((p) => p.id),
    );
    this.properties = this.properties.filter(
      (p) =>
        p.databaseId !== id &&
        !links.has(p.id) &&
        !(p.propertyType === 'rollup' && links.has(String(setting(p, 'relationPropertyId')))),
    );
    this.views = this.views.filter((v) => v.databaseId !== id);
    this.databases = this.databases.filter((d) => d.id !== id);
  }

  // Literature review

  /** A matrix of the papers in a collection, one row each, linked to the library by citation. */
  createLiteratureReview(
    workspaceId: string,
    collectionId: string | null,
  ): { database: Database; rowCount: bigint } {
    let collectionName: string | null = null;
    if (collectionId) {
      const found = this.host.references
        .collectionOptions(workspaceId)
        .find((c) => c.id === collectionId);
      if (!found) fail(`Entity 'collection' with ID '${collectionId}' was not found`);
      collectionName = found.name;
    }
    const database = this.createDatabase({
      workspaceId,
      name: collectionName ? `Literature review: ${collectionName}` : 'Literature review',
      description: 'Compare the papers of a review side by side.',
      icon: 'book-open',
      pageId: null,
    });
    const stored = this.databases.find((d) => d.id === database.id) as Database;
    const title = this.liveProperties(database.id)[0] as Property;
    title.name = 'Paper';
    const columns: [string, string][] = [
      ['Reference', 'citation'],
      ['Research question', 'text'],
      ['Methodology', 'text'],
      ['Sample size', 'number'],
      ['Key findings', 'text'],
      ['Limitations', 'text'],
      ['Relevance', 'rating'],
    ];
    const created = columns.map(([name, type]) => this.addProperty(stored, name, type, null, null));
    const citation = created[0] as Property;
    const view = this.views.find((v) => v.databaseId === database.id) as DatabaseView;
    view.name = 'Matrix';
    view.sortQuery = JSON.stringify([{ propertyId: title.id, direction: 'asc' }]);
    const papers = collectionId
      ? this.host.references
          .listReferences(workspaceId)
          .filter((r) => r.collectionIds.includes(collectionId))
          .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()))
      : [];
    this.seedRows(
      database.id,
      papers.map((paper) => ({ [title.id]: paper.title, [citation.id]: paper.id })),
    );
    return { database: { ...stored }, rowCount: papers.length as unknown as bigint };
  }

  // Properties

  private addProperty(
    database: Database,
    name: string,
    type: string,
    config: string | null,
    description: string | null,
  ): Property {
    const live = this.properties.filter((p) => p.databaseId === database.id && !p.deletedAt);
    const stamp = now();
    const property: Property = {
      id: newId(),
      workspaceId: database.workspaceId,
      databaseId: database.id,
      name,
      propertyType: type,
      config,
      isSystem: false,
      description,
      position: live.reduce((m, p) => Math.max(m, p.position), 0) + 1,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.properties.push(property);
    return property;
  }

  listProperties(databaseId: string): Property[] {
    const database = this.databases.find((d) => d.id === databaseId && !d.deletedAt);
    if (!database) fail(`Entity 'database' with ID '${databaseId}' was not found`);
    return this.decorate(database, this.liveProperties(databaseId)).map((p) => ({ ...p }));
  }

  private liveProperties(databaseId: string): Property[] {
    return this.properties
      .filter((p) => p.databaseId === databaseId && !p.deletedAt)
      .sort((a, b) => a.position - b.position);
  }

  createProperty(input: CreatePropertyInput): Property {
    const database = this.databases.find((d) => d.id === input.databaseId && !d.deletedAt);
    if (!database) fail(`Entity 'database' with ID '${input.databaseId}' was not found`);
    const name = input.name.trim();
    if (!name) fail('The property name cannot be empty.');
    if (input.propertyType === 'title')
      fail('A database has exactly one title property, and it already exists.');
    if (DESKTOP_ONLY.has(input.propertyType)) {
      fail(`${input.propertyType} properties are available in the desktop app.`);
    }
    if (this.isReferences(database.id) && REFERENCE_BLOCKED_TYPES.has(input.propertyType)) {
      fail(
        `A ${input.propertyType.replace(/_/g, ' ')} property cannot be added to References yet. Use text, number, select, date, checkbox, rating or another simple type.`,
      );
    }
    if (
      ![
        'text',
        'number',
        'select',
        'multi_select',
        'status',
        'date',
        'checkbox',
        'url',
        'email',
        'phone',
        'files',
        'created_time',
        'last_edited_time',
        'id',
        'citation',
        'page_range',
        'doi',
        'rating',
      ].includes(input.propertyType)
    ) {
      fail(`Unknown property type '${input.propertyType}'.`);
    }
    if (this.liveProperties(database.id).some((p) => sameCaseInsensitive(p.name, name))) {
      fail(`This database already has a property named '${name}'. Choose a different name.`);
    }
    return {
      ...this.addProperty(
        database,
        name,
        input.propertyType,
        normalizeConfig(input.propertyType, input.config),
        input.description ?? null,
      ),
    };
  }

  updateProperty(id: string, input: UpdatePropertyInput): Property {
    const property = this.properties.find((p) => p.id === id && !p.deletedAt);
    if (!property) fail(`Entity 'property' with ID '${id}' was not found`);
    if (property.isSystem && (input.name != null || input.config != null)) {
      fail('Built-in properties cannot be renamed or reconfigured.');
    }
    if (input.name !== undefined && input.name !== null) {
      const name = input.name.trim();
      if (!name) fail('The property name cannot be empty.');
      if (
        this.liveProperties(property.databaseId).some(
          (p) => p.id !== id && sameCaseInsensitive(p.name, name),
        )
      ) {
        fail(`This database already has a property named '${name}'. Choose a different name.`);
      }
      property.name = name;
    }
    if (input.config !== undefined && input.config !== null)
      property.config = normalizeConfig(property.propertyType, input.config);
    if (input.description !== undefined && input.description !== null)
      property.description = input.description;
    if (input.position !== undefined && input.position !== null) property.position = input.position;
    property.updatedAt = now();
    return { ...property };
  }

  deleteProperty(id: string): void {
    const property = this.properties.find((p) => p.id === id && !p.deletedAt);
    if (!property) fail(`Entity 'property' with ID '${id}' was not found`);
    if (property.isSystem) fail('Built-in properties cannot be deleted.');
    if (property.propertyType === 'title') fail('The title property cannot be deleted.');
    property.deletedAt = now();
  }

  // Rows

  private validateValues(databaseId: string, values: Values): Values {
    const byId = new Map(this.liveProperties(databaseId).map((p) => [p.id, p]));
    const out: Values = {};
    for (const [propertyId, value] of Object.entries(values)) {
      const property = byId.get(propertyId);
      if (!property) fail(`Entity 'property' with ID '${propertyId}' was not found`);
      out[propertyId] = normalizeCell(property, value);
    }
    return out;
  }

  createRow(input: CreateRowInput): DatabaseRow {
    const database = this.databases.find((d) => d.id === input.databaseId && !d.deletedAt);
    if (!database) fail(`Entity 'database' with ID '${input.databaseId}' was not found`);
    if (this.isReferences(database.id)) {
      const id = this.host.references.createReference(database.workspaceId);
      const created = this.host.references.findReference(id);
      if (!created) fail('The reference could not be created.');
      const values = (input.values ?? {}) as Values;
      if (Object.keys(values).length === 0)
        return { ...this.referenceRow(database, created, false).row };
      return this.updateReferenceRow(database, created, { values });
    }
    const values = this.validateValues(database.id, (input.values ?? {}) as Values);
    for (const property of this.liveProperties(database.id)) {
      if (property.propertyType === 'id') {
        const max = [...this.rows.values()]
          .filter((r) => r.row.databaseId === database.id)
          .reduce((m, r) => Math.max(m, Number(r.values[property.id] ?? 0)), 0);
        values[property.id] = max + 1;
      }
    }
    return this.storeRow(database, values);
  }

  private storeRow(database: Database, values: Values): DatabaseRow {
    const stamp = now();
    const row: DatabaseRow = {
      id: newId(),
      workspaceId: database.workspaceId,
      databaseId: database.id,
      pageId: null,
      valuesJson: '{}',
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    row.valuesJson = JSON.stringify(values);
    this.rows.set(row.id, { row, values });
    return { ...row };
  }

  /** Test helper: inserts many rows without validation or per-row timestamps. */
  seedRows(databaseId: string, rows: Values[]): void {
    const database = this.databases.find((d) => d.id === databaseId && !d.deletedAt);
    if (!database) fail(`Entity 'database' with ID '${databaseId}' was not found`);
    const base = Date.now();
    rows.forEach((values, index) => {
      const stamp = new Date(base + index).toISOString();
      const row: DatabaseRow = {
        id: newId(),
        workspaceId: database.workspaceId,
        databaseId,
        pageId: null,
        valuesJson: JSON.stringify(values),
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: stamp,
      };
      this.rows.set(row.id, { row, values });
    });
  }

  private liveRow(id: string): StoredRow {
    const stored = this.rows.get(id);
    if (!stored || stored.row.deletedAt) fail(`Entity 'row' with ID '${id}' was not found`);
    return stored;
  }

  getRow(id: string): DatabaseRow {
    const reference = this.referenceDatabaseOf(id);
    if (reference) return { ...this.referenceRow(reference.database, reference.record, false).row };
    return { ...this.liveRow(id).row };
  }

  updateRow(id: string, input: UpdateRowInput): DatabaseRow {
    const reference = this.referenceDatabaseOf(id);
    if (reference) return this.updateReferenceRow(reference.database, reference.record, input);
    const stored = this.liveRow(id);
    const changes = this.validateValues(stored.row.databaseId, input.values as Values);
    const next = { ...stored.values };
    for (const [propertyId, value] of Object.entries(changes)) {
      if (value === null) delete next[propertyId];
      else next[propertyId] = value;
    }
    stored.values = next;
    stored.row = { ...stored.row, valuesJson: JSON.stringify(next), updatedAt: now() };
    const title = this.liveProperties(stored.row.databaseId).find(
      (p) => p.propertyType === 'title',
    );
    if (title && title.id in changes && stored.row.pageId) {
      const text =
        typeof next[title.id] === 'string' && (next[title.id] as string).trim()
          ? (next[title.id] as string)
          : 'Untitled';
      this.host.renamePage(stored.row.pageId, text);
    }
    return { ...stored.row };
  }

  /** Deleted rows of the workspace's own databases (not references), for the Trash. */
  listTrashedRows(workspaceId: string): {
    id: string;
    databaseId: string;
    databaseName: string;
    title: string;
    deletedAt: string;
  }[] {
    const trashed: ReturnType<MockDatabaseStore['listTrashedRows']> = [];
    for (const stored of this.rows.values()) {
      const { row } = stored;
      if (row.workspaceId !== workspaceId || !row.deletedAt) continue;
      const database = this.databases.find((d) => d.id === row.databaseId);
      // The rows of a database that is itself in the Trash come back with it.
      if (database?.deletedAt) continue;
      const titleProperty = this.properties.find(
        (p) => p.databaseId === row.databaseId && p.propertyType === 'title' && !p.deletedAt,
      );
      const title = titleProperty ? stored.values[titleProperty.id] : '';
      trashed.push({
        id: row.id,
        databaseId: row.databaseId,
        databaseName: database?.name ?? '',
        title: typeof title === 'string' ? title : '',
        deletedAt: row.deletedAt,
      });
    }
    return trashed.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** The ids of the pages of all rows, deleted or not: the Trash lists them with their row. */
  allRowPageIds(): Set<string> {
    const ids = new Set<string>();
    for (const { row } of this.rows.values()) if (row.pageId) ids.add(row.pageId);
    return ids;
  }

  restoreRow(id: string): void {
    const stored = this.rows.get(id);
    if (!stored?.row.deletedAt) fail(`Entity 'trashed row' with ID '${id}' was not found`);
    stored.row = { ...stored.row, deletedAt: null };
  }

  /** Removes a deleted row, and its page, for good. */
  purgeRow(id: string): void {
    const stored = this.rows.get(id);
    if (!stored) fail(`Entity 'row' with ID '${id}' was not found`);
    if (!stored.row.deletedAt) {
      fail('That row is not in the Trash, so it cannot be deleted for good.');
    }
    if (stored.row.pageId) this.host.removePage(stored.row.pageId);
    this.rows.delete(id);
  }

  deleteRow(id: string): void {
    if (this.referenceDatabaseOf(id)) {
      this.host.references.deleteReference(id);
      return;
    }
    const stored = this.liveRow(id);
    stored.row = { ...stored.row, deletedAt: now() };
  }

  ensureRowPage(rowId: string): Page {
    const stored = this.liveRow(rowId);
    if (stored.row.pageId) {
      const existing = this.host.getPage(stored.row.pageId);
      if (existing) return existing;
    }
    const title = this.liveProperties(stored.row.databaseId).find(
      (p) => p.propertyType === 'title',
    );
    const raw = title ? stored.values[title.id] : null;
    const page = this.host.createPage(
      stored.row.workspaceId,
      typeof raw === 'string' && raw.trim() ? raw : 'Untitled',
    );
    stored.row = { ...stored.row, pageId: page.id };
    return page;
  }

  /** Renames the row a page belongs to, when the page is renamed. */
  renameRowForPage(pageId: string, title: string): void {
    for (const stored of this.rows.values()) {
      if (stored.row.pageId !== pageId || stored.row.deletedAt) continue;
      const titleProperty = this.liveProperties(stored.row.databaseId).find(
        (p) => p.propertyType === 'title',
      );
      if (!titleProperty) return;
      const next = { ...stored.values };
      if (title.trim()) next[titleProperty.id] = title.trim();
      else delete next[titleProperty.id];
      stored.values = next;
      stored.row = { ...stored.row, valuesJson: JSON.stringify(next), updatedAt: now() };
      return;
    }
  }

  /** Page ids that belong to rows, so the sidebar can leave them out. */
  rowPageIds(): Set<string> {
    const ids = new Set<string>();
    for (const { row } of this.rows.values()) if (row.pageId && !row.deletedAt) ids.add(row.pageId);
    return ids;
  }

  // Query

  queryRows(databaseId: string, spec: QuerySpec): QueryResult {
    const database = this.getDatabase(databaseId);
    const properties = this.liveProperties(databaseId);
    const byId = new Map(properties.map((p) => [p.id, p]));
    const limit = spec.limit ?? DEFAULT_PAGE_SIZE;
    const offset = spec.offset ?? 0;
    if (limit < 1 || limit > MAX_PAGE_SIZE)
      fail(`A page can hold between 1 and ${MAX_PAGE_SIZE} rows.`);
    if (offset < 0) fail('The page offset cannot be negative.');
    const property = (id: string): Property => {
      const found = byId.get(id);
      if (!found)
        fail('A property used here no longer exists. Remove it from the view and try again.');
      return found;
    };

    const candidates = this.isReferences(databaseId)
      ? this.host.references
          .listReferences(database.workspaceId)
          .map((record) => this.referenceRow(database, record, true))
      : databaseId.startsWith(CANVAS_SELECTION_PREFIX)
        ? this.selectionRows(database)
        : this.rows.values();
    let matched: StoredRow[] = [];
    for (const stored of candidates) {
      if (stored.row.databaseId !== databaseId || stored.row.deletedAt) continue;
      if (spec.filter && matchesFilter(spec.filter, stored, byId) === false) continue;
      matched.push(stored);
    }

    const compareRows = (a: StoredRow, b: StoredRow): number => {
      const keys: [Property, 'asc' | 'desc'][] = [];
      if (spec.groupBy) keys.push([property(spec.groupBy.propertyId), spec.groupBy.direction]);
      for (const s of spec.sorts) keys.push([property(s.propertyId), s.direction]);
      for (const [p, direction] of keys) {
        const ka = sortKey(p, a);
        const kb = sortKey(p, b);
        if (ka === null && kb === null) continue;
        if (ka === null) return 1;
        if (kb === null) return -1;
        if (ka < kb) return direction === 'asc' ? -1 : 1;
        if (ka > kb) return direction === 'asc' ? 1 : -1;
      }
      if (a.row.createdAt !== b.row.createdAt) return a.row.createdAt < b.row.createdAt ? -1 : 1;
      return a.row.id < b.row.id ? -1 : 1;
    };
    matched = matched.sort(compareRows);

    const groups: GroupSummary[] = [];
    if (spec.groupBy) {
      const p = property(spec.groupBy.propertyId);
      if (filterKindFor(p.propertyType) === 'multi' || filterKindFor(p.propertyType) === 'files') {
        fail(`'${p.name}' cannot be used to sort or group because it holds several values.`);
      }
      const counts = new Map<string, { key: unknown; count: number }>();
      for (const stored of matched) {
        const key = groupKey(p, stored);
        const id = JSON.stringify(key);
        const entry = counts.get(id);
        if (entry) entry.count += 1;
        else counts.set(id, { key, count: 1 });
      }
      for (const { key, count } of counts.values())
        groups.push({ key, count: count as unknown as bigint });
    }

    const aggregates: AggregateResult[] = spec.aggregates.map((a) => ({
      propertyId: a.propertyId,
      op: a.op,
      value: aggregate(a, matched, property(a.propertyId)),
    }));

    const page = matched
      .slice(offset, offset + limit)
      .map((s) => ({ ...s.row, ...(s.lazy ? { valuesJson: JSON.stringify(s.values) } : {}) }));
    return { rows: page, total: matched.length as unknown as bigint, groups, aggregates };
  }

  // Views

  private addView(database: Database, name: string, type: string): DatabaseView {
    const live = this.views.filter((v) => v.databaseId === database.id && !v.deletedAt);
    const stamp = now();
    const view: DatabaseView = {
      id: newId(),
      workspaceId: database.workspaceId,
      databaseId: database.id,
      name,
      viewType: type,
      filterQuery: null,
      sortQuery: null,
      groupBy: null,
      layoutConfig: null,
      position: live.reduce((m, v) => Math.max(m, v.position), 0) + 1,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    this.views.push(view);
    return view;
  }

  listViews(databaseId: string): DatabaseView[] {
    this.getDatabase(databaseId);
    return this.views
      .filter((v) => v.databaseId === databaseId && !v.deletedAt)
      .sort((a, b) => a.position - b.position)
      .map((v) => ({ ...v }));
  }

  private checkJson(
    raw: string | null | undefined,
    what: string,
    expect: 'object' | 'array' | 'any',
  ): string | null {
    if (!raw?.trim()) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      const ok =
        expect === 'any' ||
        (expect === 'array'
          ? Array.isArray(parsed)
          : !!parsed && typeof parsed === 'object' && !Array.isArray(parsed));
      if (!ok) throw new Error();
      return JSON.stringify(parsed);
    } catch {
      return fail(`The ${what} of this view could not be read. Reset it and try again.`);
    }
  }

  createView(input: CreateViewInput): DatabaseView {
    const name = input.name.trim();
    if (!name) fail('The view name cannot be empty.');
    if (!VIEW_TYPES.includes(input.viewType))
      fail(`Unknown view type '${input.viewType}'. Choose one of: ${VIEW_TYPES.join(', ')}.`);
    const database = this.databases.find((d) => d.id === input.databaseId && !d.deletedAt);
    if (!database) fail(`Entity 'database' with ID '${input.databaseId}' was not found`);
    const view = this.addView(database, name, input.viewType);
    view.filterQuery = this.checkJson(input.filterQuery, 'filter', 'object');
    view.sortQuery = this.checkJson(input.sortQuery, 'sorts', 'array');
    view.groupBy = this.checkJson(input.groupBy, 'grouping', 'object');
    view.layoutConfig = this.checkJson(input.layoutConfig, 'layout settings', 'object');
    return { ...view };
  }

  updateView(id: string, input: UpdateViewInput): DatabaseView {
    const view = this.views.find((v) => v.id === id && !v.deletedAt);
    if (!view) fail(`Entity 'view' with ID '${id}' was not found`);
    if (
      input.viewType !== undefined &&
      input.viewType !== null &&
      !VIEW_TYPES.includes(input.viewType)
    ) {
      fail(`Unknown view type '${input.viewType}'. Choose one of: ${VIEW_TYPES.join(', ')}.`);
    }
    if (input.name !== undefined && input.name !== null) {
      if (!input.name.trim()) fail('The view name cannot be empty.');
      view.name = input.name.trim();
    }
    if (input.viewType) view.viewType = input.viewType;
    if (input.filterQuery !== undefined && input.filterQuery !== null)
      view.filterQuery = this.checkJson(input.filterQuery, 'filter', 'object');
    if (input.sortQuery !== undefined && input.sortQuery !== null)
      view.sortQuery = this.checkJson(input.sortQuery, 'sorts', 'array');
    if (input.groupBy !== undefined && input.groupBy !== null)
      view.groupBy = this.checkJson(input.groupBy, 'grouping', 'object');
    if (input.layoutConfig !== undefined && input.layoutConfig !== null)
      view.layoutConfig = this.checkJson(input.layoutConfig, 'layout settings', 'object');
    if (input.position !== undefined && input.position !== null) view.position = input.position;
    view.updatedAt = now();
    return { ...view };
  }

  deleteView(id: string): void {
    const view = this.views.find((v) => v.id === id && !v.deletedAt);
    if (!view) fail(`Entity 'view' with ID '${id}' was not found`);
    const remaining = this.views.filter(
      (v) => v.databaseId === view.databaseId && !v.deletedAt,
    ).length;
    if (remaining <= 1) fail('A database needs at least one view, so this one cannot be deleted.');
    view.deletedAt = now();
  }

  duplicateView(id: string): DatabaseView {
    const source = this.views.find((v) => v.id === id && !v.deletedAt);
    if (!source) fail(`Entity 'view' with ID '${id}' was not found`);
    const database = this.databases.find((d) => d.id === source.databaseId);
    if (!database) fail(`Entity 'database' with ID '${source.databaseId}' was not found`);
    const copy = this.addView(database, `${source.name} copy`, source.viewType);
    copy.filterQuery = source.filterQuery;
    copy.sortQuery = source.sortQuery;
    copy.groupBy = source.groupBy;
    copy.layoutConfig = source.layoutConfig;
    return { ...copy };
  }
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from '../i18n';
/**
 * The built-in Projects and Tasks databases.
 *
 * The Rust side owns the real definitions (`src-tauri/src/db/workflow.rs`); a Rust test keeps this
 * copy in step with them. The browser preview uses it to build the same databases. The
 * relation between a task and its project is not here: the preview cannot create relation
 * properties, so it has the other fields only.
 */

export const projectsDatabaseId = (workspaceId: string): string =>
  `db-projects-builtin-${workspaceId}`;
export const tasksDatabaseId = (workspaceId: string): string => `db-tasks-builtin-${workspaceId}`;
export const workflowFieldId = (databaseId: string, key: string): string => `${databaseId}:${key}`;

export interface WorkflowFieldDef {
  key: string;
  name: string;
  kind: string;
  config: string | null;
}

interface Option {
  id: string;
  name: string;
  color: string;
  group?: string;
}

const options = (list: Option[]): string => JSON.stringify({ options: list });

const PRIORITY = options([
  { id: 'low', name: t('workflowFields.low'), color: 'gray' },
  { id: 'medium', name: t('workflowFields.medium'), color: 'yellow' },
  { id: 'high', name: t('workflowFields.high'), color: 'red' },
]);

export const PROJECT_FIELDS: WorkflowFieldDef[] = [
  { key: 'title', name: t('workflowFields.name'), kind: 'title', config: null },
  {
    key: 'status',
    name: t('workflowFields.status'),
    kind: 'status',
    config: options([
      { id: 'planning', name: t('workflowFields.planning'), color: 'gray', group: 'todo' },
      { id: 'active', name: t('workflowFields.active'), color: 'blue', group: 'in_progress' },
      { id: 'paused', name: t('workflowFields.paused'), color: 'yellow', group: 'in_progress' },
      { id: 'completed', name: t('workflowFields.completed'), color: 'green', group: 'done' },
    ]),
  },
  { key: 'priority', name: t('workflowFields.priority'), kind: 'select', config: PRIORITY },
  { key: 'target_date', name: t('workflowFields.target_date'), kind: 'date', config: null },
  { key: 'reference', name: t('workflowFields.related_reference'), kind: 'citation', config: null },
  { key: 'notes', name: t('workflowFields.notes'), kind: 'text', config: null },
];

export const TASK_FIELDS: WorkflowFieldDef[] = [
  { key: 'title', name: t('workflowFields.task_name'), kind: 'title', config: null },
  {
    key: 'status',
    name: t('workflowFields.status'),
    kind: 'status',
    config: options([
      { id: 'todo', name: t('workflowFields.to_do'), color: 'gray', group: 'todo' },
      { id: 'doing', name: t('workflowFields.doing'), color: 'blue', group: 'in_progress' },
      { id: 'done', name: t('workflowFields.done'), color: 'green', group: 'done' },
    ]),
  },
  { key: 'due', name: t('workflowFields.due_date'), kind: 'date', config: null },
  { key: 'priority', name: t('workflowFields.priority'), kind: 'select', config: PRIORITY },
  { key: 'reference', name: t('workflowFields.reference'), kind: 'citation', config: null },
];

export interface WorkflowViewDef {
  slug: string;
  name: string;
  viewType: 'table' | 'board' | 'timeline';
  /** Builds the view's filter, sort, group and layout for a database id. */
  build: (databaseId: string) => {
    filter: unknown | null;
    sort: unknown[];
    group: unknown | null;
    layout: Record<string, unknown>;
  };
}

const condition = (propertyId: string, operator: string, value: unknown) => ({
  kind: 'condition',
  propertyId,
  operator,
  value,
});
const and = (filters: unknown[]) => ({ kind: 'group', logic: 'and', filters });

export const TASK_VIEWS: WorkflowViewDef[] = [
  {
    slug: 'today',
    name: t('workflowFields.today'),
    viewType: 'table',
    build: (db) => {
      const due = workflowFieldId(db, 'due');
      const status = workflowFieldId(db, 'status');
      return {
        filter: and([
          condition(due, 'less_than_or_equal', '@today'),
          condition(status, 'not_equals', 'done'),
        ]),
        sort: [{ propertyId: due, direction: 'asc' }],
        group: null,
        layout: {},
      };
    },
  },
  {
    slug: 'this-week',
    name: t('workflowFields.this_week'),
    viewType: 'table',
    build: (db) => {
      const due = workflowFieldId(db, 'due');
      const status = workflowFieldId(db, 'status');
      return {
        filter: and([
          condition(due, 'is_between', ['@week_start', '@week_end']),
          condition(status, 'not_equals', 'done'),
        ]),
        sort: [{ propertyId: due, direction: 'asc' }],
        group: null,
        layout: {},
      };
    },
  },
  {
    slug: 'kanban',
    name: t('workflowFields.kanban_by_status'),
    viewType: 'board',
    build: (db) => ({
      filter: null,
      sort: [{ propertyId: workflowFieldId(db, 'due'), direction: 'asc' }],
      group: { propertyId: workflowFieldId(db, 'status'), direction: 'asc' },
      layout: {},
    }),
  },
  {
    slug: 'timeline',
    name: t('workflowFields.timeline'),
    viewType: 'timeline',
    build: (db) => {
      const due = workflowFieldId(db, 'due');
      return {
        filter: and([condition(due, 'is_not_empty', null)]),
        sort: [{ propertyId: due, direction: 'asc' }],
        group: null,
        layout: { dateProperty: due, timelineZoom: 'weeks' },
      };
    },
  },
];

export const PROJECT_VIEWS: WorkflowViewDef[] = [
  {
    slug: 'all',
    name: t('workflowFields.all_projects'),
    viewType: 'table',
    build: (db) => ({
      filter: null,
      sort: [{ propertyId: workflowFieldId(db, 'target_date'), direction: 'asc' }],
      group: null,
      layout: {},
    }),
  },
  {
    slug: 'by-status',
    name: t('workflowFields.by_status'),
    viewType: 'board',
    build: (db) => ({
      filter: null,
      sort: [],
      group: { propertyId: workflowFieldId(db, 'status'), direction: 'asc' },
      layout: {},
    }),
  },
];

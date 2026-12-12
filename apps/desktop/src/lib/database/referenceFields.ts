// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from '../i18n';
/**
 * The columns of the built-in References database.
 *
 * The Library is a database whose rows are the references themselves (see
 * `src-tauri/src/db/projections/references.rs`). Each reference field is a system property whose
 * id is the database id, a colon and the field key, so the field behind a column is known from
 * its id alone. The Rust side owns the real definitions; `referenceFields.test.ts` and a Rust test
 * keep this copy in step with them. The browser preview uses it to build the same database.
 */

export type ReferenceField =
  | 'title'
  | 'item_type'
  | 'creators'
  | 'year'
  | 'date'
  | 'publication_title'
  | 'status'
  | 'doi'
  | 'citation_key'
  | 'tags'
  | 'collections'
  | 'attachments'
  | 'date_added'
  | 'last_edited'
  | 'verification'
  | 'retraction'
  | 'source_notes';

export interface ReferenceFieldDef {
  key: ReferenceField;
  name: string;
  kind: string;
  /** Settings stored with the property, as JSON; `null` for none. */
  config: string | null;
  /** Whether editing a cell changes the reference. The others are edited in the item panel. */
  writable: boolean;
}

const ITEM_TYPES: [string, string][] = [
  ['journalArticle', t('referenceFields.journal_article')],
  ['preprint', t('referenceFields.preprint')],
  ['conferencePaper', t('referenceFields.conference_paper')],
  ['book', t('referenceFields.book')],
  ['bookChapter', t('referenceFields.book_chapter')],
  ['thesis', t('referenceFields.thesis')],
  ['report', t('referenceFields.report')],
  ['dataset', t('referenceFields.dataset')],
  ['patent', t('referenceFields.patent')],
  ['webpage', t('referenceFields.web_page')],
  ['video', t('referenceFields.video')],
  ['podcast', t('referenceFields.podcast')],
  ['software', t('referenceFields.software')],
  ['standard', t('referenceFields.standard')],
  ['other', t('referenceFields.other')],
];

const ITEM_TYPE_CONFIG = JSON.stringify({
  options: ITEM_TYPES.map(([id, name]) => ({ id, name, color: 'default' })),
});
const STATUS_CONFIG = JSON.stringify({
  options: [
    { id: 'to_read', name: t('referenceFields.to_read'), color: 'gray', group: 'todo' },
    { id: 'reading', name: t('referenceFields.reading'), color: 'blue', group: 'in_progress' },
    { id: 'done', name: t('referenceFields.done'), color: 'green', group: 'done' },
  ],
});
/** The most serious notice still open for a reference. Read-only: the check sets it. */
const RETRACTION_CONFIG = JSON.stringify({
  readOnly: true,
  options: [
    { id: 'retraction', name: t('referenceFields.retraction_notice'), color: 'red' },
    {
      id: 'expression_of_concern',
      name: t('referenceFields.expression_of_concern'),
      color: 'orange',
    },
    { id: 'correction', name: t('referenceFields.correction_notice'), color: 'yellow' },
  ],
});

const SOURCE_NOTES_CONFIG = JSON.stringify({
  readOnly: true,
  options: [{ id: 'has_notes', name: t('referenceFields.source_notes'), color: 'gray' }],
});
const VERIFICATION_CONFIG = JSON.stringify({
  readOnly: true,
  options: [
    { id: 'verified', name: t('referenceFields.verified'), color: 'green' },
    { id: 'details_differ', name: t('referenceFields.details_differ'), color: 'yellow' },
    { id: 'not_found', name: t('referenceFields.not_found'), color: 'orange' },
    { id: 'possibly_hallucinated', name: t('referenceFields.possibly_hallucinated'), color: 'red' },
    { id: 'could_not_check', name: t('referenceFields.could_not_check'), color: 'gray' },
  ],
});
const READ_ONLY_CONFIG = JSON.stringify({ readOnly: true });
const READ_ONLY_OPTIONS_CONFIG = JSON.stringify({ readOnly: true, options: [] });

/** In display order: the position of a field is its index plus one. */
export const REFERENCE_FIELDS: readonly ReferenceFieldDef[] = [
  { key: 'title', name: t('referenceFields.title'), kind: 'title', config: null, writable: true },
  {
    key: 'item_type',
    name: t('referenceFields.item_type'),
    kind: 'select',
    config: ITEM_TYPE_CONFIG,
    writable: true,
  },
  {
    key: 'creators',
    name: t('referenceFields.authors'),
    kind: 'text',
    config: READ_ONLY_CONFIG,
    writable: false,
  },
  {
    key: 'year',
    name: t('referenceFields.year'),
    kind: 'number',
    config: READ_ONLY_CONFIG,
    writable: false,
  },
  {
    key: 'date',
    name: t('referenceFields.publication_date'),
    kind: 'text',
    config: null,
    writable: true,
  },
  {
    key: 'publication_title',
    name: t('referenceFields.publication'),
    kind: 'text',
    config: null,
    writable: true,
  },
  {
    key: 'status',
    name: t('referenceFields.reading_status'),
    kind: 'status',
    config: STATUS_CONFIG,
    writable: true,
  },
  { key: 'doi', name: 'DOI', kind: 'doi', config: null, writable: true },
  {
    key: 'citation_key',
    name: t('referenceFields.citation_key'),
    kind: 'text',
    config: null,
    writable: true,
  },
  {
    key: 'tags',
    name: t('referenceFields.tags'),
    kind: 'multi_select',
    config: READ_ONLY_OPTIONS_CONFIG,
    writable: false,
  },
  {
    key: 'collections',
    name: t('referenceFields.collections'),
    kind: 'multi_select',
    config: READ_ONLY_OPTIONS_CONFIG,
    writable: false,
  },
  {
    key: 'attachments',
    name: t('referenceFields.attachments'),
    kind: 'number',
    config: READ_ONLY_CONFIG,
    writable: false,
  },
  {
    key: 'date_added',
    name: t('referenceFields.date_added'),
    kind: 'created_time',
    config: null,
    writable: false,
  },
  {
    key: 'last_edited',
    name: t('referenceFields.last_edited'),
    kind: 'last_edited_time',
    config: null,
    writable: false,
  },
  {
    key: 'verification',
    name: t('referenceFields.verification'),
    kind: 'select',
    config: VERIFICATION_CONFIG,
    writable: false,
  },
  {
    key: 'retraction',
    name: t('referenceFields.retraction_notice'),
    kind: 'select',
    config: RETRACTION_CONFIG,
    writable: false,
  },
  {
    key: 'source_notes',
    name: t('referenceFields.source_notes'),
    kind: 'select',
    config: SOURCE_NOTES_CONFIG,
    writable: false,
  },
];

export const REFERENCES_DATABASE_PREFIX = 'db-references-builtin-';

export function referencesDatabaseId(workspaceId: string): string {
  return `${REFERENCES_DATABASE_PREFIX}${workspaceId}`;
}

export function isReferencesDatabaseId(databaseId: string): boolean {
  return databaseId.startsWith(REFERENCES_DATABASE_PREFIX);
}

export function referencePropertyId(databaseId: string, field: ReferenceField): string {
  return `${databaseId}:${field}`;
}

/** The reference field a property shows, or `null` for a property the user added. */
export function referenceFieldOf(databaseId: string, propertyId: string): ReferenceField | null {
  const prefix = `${databaseId}:`;
  if (!propertyId.startsWith(prefix)) return null;
  const key = propertyId.slice(prefix.length);
  return REFERENCE_FIELDS.some((f) => f.key === key) ? (key as ReferenceField) : null;
}

export function referenceViewId(databaseId: string, slug: string): string {
  return `${databaseId}:${slug}`;
}

/**
 * The year of a publication date, the way the Library has always read it: a leading four-digit
 * year ("2020-05-01", "2020") or a trailing one ("May 2021", "12 March 2018").
 */
export function yearOfDate(date: string | null | undefined): number | null {
  if (!date) return null;
  const lead = date.slice(0, 4);
  if (/^\d{4}$/.test(lead)) return Number(lead);
  const trail = date.slice(-4);
  return /^\d{4}$/.test(trail) ? Number(trail) : null;
}

export interface DefaultLibraryView {
  slug: string;
  name: string;
  filter: string | null;
  sort: string;
  group: string | null;
}

/** The library views Phase 2 started with. `@field` stands for the id of that field's property. */
export const DEFAULT_LIBRARY_VIEWS: readonly DefaultLibraryView[] = [
  {
    slug: 'view-all',
    name: t('referenceFields.all_items'),
    filter: null,
    sort: '[{"propertyId":"@date_added","direction":"desc"}]',
    group: null,
  },
  {
    slug: 'view-to-read',
    name: t('referenceFields.to_read'),
    filter:
      '{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"to_read"}]}',
    sort: '[{"propertyId":"@date_added","direction":"desc"}]',
    group: null,
  },
  {
    slug: 'view-reading',
    name: t('referenceFields.reading'),
    filter:
      '{"kind":"group","logic":"and","filters":[{"kind":"condition","propertyId":"@status","operator":"equals","value":"reading"}]}',
    sort: '[{"propertyId":"@date_added","direction":"desc"}]',
    group: null,
  },
  {
    slug: 'view-by-status',
    name: t('referenceFields.by_status'),
    filter: null,
    sort: '[{"propertyId":"@title","direction":"asc"}]',
    group: '{"propertyId":"@status","direction":"asc"}',
  },
];

/** Replaces `"@field"` markers with the property ids of a References database. */
export function resolveFieldMarkers(text: string, databaseId: string): string {
  let out = text;
  for (const { key } of REFERENCE_FIELDS) {
    out = out.split(`"@${key}"`).join(`"${referencePropertyId(databaseId, key)}"`);
  }
  return out;
}

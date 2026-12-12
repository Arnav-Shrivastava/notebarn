// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type FilterNode, searchFilter } from '@notebarn/core';
import { referencePropertyId } from '../database/referenceFields';

/** What the collections tree has selected. */
export type LibrarySelection =
  | 'all'
  | 'unfiled'
  | 'trash'
  | 'smart:reading'
  | 'smart:recent'
  | 'smart:pdf'
  | string;

function condition(
  propertyId: string,
  operator: Extract<FilterNode, { kind: 'condition' }>['operator'],
  value?: unknown,
): FilterNode {
  return value === undefined
    ? { kind: 'condition', propertyId, operator }
    : { kind: 'condition', propertyId, operator, value };
}

export interface LibraryScope {
  databaseId: string;
  selection: LibrarySelection;
  tagId: string | null;
  /** The text of the search box, or of the saved search that is selected. */
  search: string;
  tags: { id: string; name: string }[];
  /** For "added this week": the moment to count from, overridable in tests. */
  now?: Date;
  /** Only references that have a source note that is not dismissed. */
  withSourceNotes?: boolean;
}

/**
 * The filter the collections tree, the tag list and the search box put on the library, on top of
 * the filter saved in the open view. `null` when nothing narrows the library.
 */
export function libraryScopeFilter(scope: LibraryScope): FilterNode | null {
  const id = (field: string) => referencePropertyId(scope.databaseId, field as never);
  const parts: FilterNode[] = [];

  const { selection } = scope;
  if (selection === 'unfiled') {
    parts.push(condition(id('collections'), 'is_empty'));
  } else if (selection === 'smart:reading') {
    parts.push({
      kind: 'group',
      logic: 'or',
      filters: [
        condition(id('status'), 'equals', 'reading'),
        condition(id('status'), 'equals', 'to_read'),
      ],
    });
  } else if (selection === 'smart:recent') {
    parts.push(condition(id('date_added'), 'greater_than_or_equal', weekAgo(scope.now)));
  } else if (selection === 'smart:pdf') {
    parts.push(condition(id('attachments'), 'greater_than', 0));
  } else if (
    selection !== 'all' &&
    selection !== 'trash' &&
    !selection.startsWith('saved:') &&
    selection !== ''
  ) {
    parts.push(condition(id('collections'), 'contains', selection));
  }

  if (scope.tagId) parts.push(condition(id('tags'), 'contains', scope.tagId));
  if (scope.withSourceNotes) parts.push(condition(id('source_notes'), 'is_not_empty'));

  const search = searchFilter(scope.search, {
    propertyId: id,
    tags: scope.tags,
  });
  if (search) parts.push(search as FilterNode);

  if (parts.length === 0) return null;
  return { kind: 'group', logic: 'and', filters: parts };
}

/** Seven days back, to the second, as the text the query engine compares dates with. */
export function weekAgo(now: Date = new Date()): string {
  return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
}

/** The counts shown next to the smart collections: each is a filter and a count of its matches. */
export function smartCountFilters(
  databaseId: string,
  now?: Date,
): Record<string, FilterNode | null> {
  const base = { databaseId, tagId: null, search: '', tags: [], now };
  return {
    totalAll: null,
    unfiled: libraryScopeFilter({ ...base, selection: 'unfiled' }),
    readingQueue: libraryScopeFilter({ ...base, selection: 'smart:reading' }),
    recent: libraryScopeFilter({ ...base, selection: 'smart:recent' }),
    pdf: libraryScopeFilter({ ...base, selection: 'smart:pdf' }),
  };
}

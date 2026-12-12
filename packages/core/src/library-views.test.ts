// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  type LegacySavedView,
  parseLegacyViews,
  searchFilter,
  type TranslationContext,
  translateSavedView,
} from './library-views';

const ctx: TranslationContext = {
  propertyId: (field) => `db:${field}`,
  tags: [
    { id: 't1', name: 'quantum' },
    { id: 't2', name: 'error-correction' },
    { id: 't3', name: 'quantum-gravity' },
  ],
  itemTypes: [
    { id: 'journalArticle', name: 'Journal article' },
    { id: 'book', name: 'Book' },
  ],
};

const COLUMNS = [
  'select',
  'type',
  'title',
  'creators',
  'year',
  'container',
  'tags',
  'status',
  'dateAdded',
  'attachments',
  'actions',
];

function view(overrides: Partial<LegacySavedView>): LegacySavedView {
  return {
    id: 'v',
    name: 'View',
    filterGroups: [],
    searchQuery: '',
    sort: [],
    groupBy: null,
    columnVisibility: Object.fromEntries(COLUMNS.map((c) => [c, true])),
    columnOrder: COLUMNS,
    columnSizing: {},
    ...overrides,
  };
}

describe('the four default Phase 2 views', () => {
  it('All items keeps its sort and columns', () => {
    const t = translateSavedView(
      view({ id: 'view-all', name: 'All items', sort: [{ id: 'dateAdded', desc: true }] }),
      ctx,
    );
    expect(t.name).toBe('All items');
    expect(t.filter).toBeNull();
    expect(t.sorts).toEqual([{ propertyId: 'db:date_added', direction: 'desc' }]);
    expect(t.group).toBeNull();
    expect(t.layout.order).toEqual([
      'db:item_type',
      'db:title',
      'db:creators',
      'db:year',
      'db:publication_title',
      'db:tags',
      'db:status',
      'db:date_added',
      'db:attachments',
    ]);
    expect(t.notes).toEqual([]);
  });

  it('To read filters on the status', () => {
    const t = translateSavedView(
      view({
        filterGroups: [
          {
            id: 'fg',
            conjunction: 'and',
            filters: [{ id: 'f', field: 'status', operator: 'equals', value: 'to_read' }],
          },
        ],
      }),
      ctx,
    );
    expect(t.filter).toEqual({
      kind: 'group',
      logic: 'and',
      filters: [
        {
          kind: 'group',
          logic: 'and',
          filters: [
            { kind: 'condition', propertyId: 'db:status', operator: 'equals', value: 'to_read' },
          ],
        },
      ],
    });
  });

  it('By status groups by status, sorts by title and hides the date added', () => {
    const t = translateSavedView(
      view({
        sort: [{ id: 'title', desc: false }],
        groupBy: 'status',
        columnVisibility: {
          ...Object.fromEntries(COLUMNS.map((c) => [c, true])),
          dateAdded: false,
        },
      }),
      ctx,
    );
    expect(t.group).toEqual({ propertyId: 'db:status', direction: 'asc' });
    expect(t.sorts).toEqual([{ propertyId: 'db:title', direction: 'asc' }]);
    expect(t.layout.hidden).toContain('db:date_added');
    expect(t.notes).toEqual([]);
  });
});

describe('filters', () => {
  const one = (filter: LegacySavedView['filterGroups'][0]['filters'][0]) => {
    const t = translateSavedView(
      view({ filterGroups: [{ id: 'g', conjunction: 'and', filters: [filter] }] }),
      ctx,
    );
    const outer = t.filter;
    if (outer?.kind !== 'group') return { filter: null, notes: t.notes };
    const inner = outer.filters[0];
    if (inner?.kind !== 'group') return { filter: null, notes: t.notes };
    return { filter: inner.filters[0] ?? null, notes: t.notes };
  };
  const f = (field: string, operator: string, value = '') =>
    ({ id: 'x', field, operator, value }) as LegacySavedView['filterGroups'][0]['filters'][0];

  it('maps text fields directly', () => {
    expect(one(f('title', 'contains', 'deep')).filter).toEqual({
      kind: 'condition',
      propertyId: 'db:title',
      operator: 'contains',
      value: 'deep',
    });
    expect(one(f('creators', 'is_empty')).filter).toEqual({
      kind: 'condition',
      propertyId: 'db:creators',
      operator: 'is_empty',
    });
    expect(one(f('container', 'starts_with', 'Nat')).filter).toMatchObject({
      propertyId: 'db:publication_title',
      operator: 'starts_with',
    });
  });

  it('turns year comparisons into numbers', () => {
    expect(one(f('year', 'before', '2020')).filter).toMatchObject({
      propertyId: 'db:year',
      operator: 'less_than',
      value: 2020,
    });
    expect(one(f('year', 'after', '2018')).filter).toMatchObject({
      operator: 'greater_than',
      value: 2018,
    });
    expect(one(f('year', 'equals', '2019')).filter).toMatchObject({
      operator: 'equals',
      value: 2019,
    });
    expect(one(f('year', 'contains', '20')).filter).toMatchObject({
      operator: 'equals',
      value: 20,
    });
  });

  it('reports a filter it cannot translate instead of dropping it silently', () => {
    const result = one(f('year', 'before', 'recent'));
    expect(result.filter).toBeNull();
    expect(result.notes[0]).toMatch(/year.*left out/);
    expect(one(f('title', 'before', '5')).notes).toHaveLength(1);
  });

  it('resolves status names and item type names to option ids', () => {
    expect(one(f('status', 'equals', 'To read')).filter).toMatchObject({
      operator: 'equals',
      value: 'to_read',
    });
    expect(one(f('status', 'not_equals', 'done')).filter).toMatchObject({
      operator: 'not_equals',
      value: 'done',
    });
    expect(one(f('itemType', 'equals', 'Journal article')).filter).toMatchObject({
      propertyId: 'db:item_type',
      value: 'journalArticle',
    });
    // An option that no longer exists matches nothing instead of everything.
    const never = one(f('itemType', 'equals', 'Spaceship')).filter;
    expect(never).toMatchObject({ operator: 'equals', value: '\u0000' });
  });

  it('turns tag names into tag ids', () => {
    expect(one(f('tag', 'equals', 'Quantum')).filter).toEqual({
      kind: 'condition',
      propertyId: 'db:tags',
      operator: 'contains',
      value: 't1',
    });
    // "contains" matched part of a name, so every tag whose name has it counts.
    expect(one(f('tag', 'contains', 'quantum')).filter).toEqual({
      kind: 'group',
      logic: 'or',
      filters: [
        { kind: 'condition', propertyId: 'db:tags', operator: 'contains', value: 't1' },
        { kind: 'condition', propertyId: 'db:tags', operator: 'contains', value: 't3' },
      ],
    });
    expect(one(f('tag', 'not_contains', 'error')).filter).toEqual({
      kind: 'condition',
      propertyId: 'db:tags',
      operator: 'not_contains',
      value: 't2',
    });
    expect(one(f('tag', 'equals', 'gone')).filter).toMatchObject({ value: '\u0000' });
    expect(one(f('tag', 'is_not_empty')).filter).toMatchObject({ operator: 'is_not_empty' });
  });

  it('maps the attachment flag to the attachment count', () => {
    expect(one(f('hasAttachment', 'equals', 'true')).filter).toEqual({
      kind: 'condition',
      propertyId: 'db:attachments',
      operator: 'greater_than',
      value: 0,
    });
    expect(one(f('hasAttachment', 'equals', 'false')).filter).toMatchObject({
      operator: 'equals',
      value: 0,
    });
    expect(one(f('hasAttachment', 'not_equals', 'true')).filter).toMatchObject({
      operator: 'equals',
      value: 0,
    });
  });

  it('keeps OR groups and combines several groups with AND', () => {
    const t = translateSavedView(
      view({
        filterGroups: [
          {
            id: 'a',
            conjunction: 'or',
            filters: [f('title', 'contains', 'a'), f('title', 'contains', 'b')],
          },
          { id: 'b', conjunction: 'and', filters: [f('status', 'equals', 'done')] },
        ],
      }),
      ctx,
    );
    expect(t.filter).toMatchObject({ kind: 'group', logic: 'and' });
    if (t.filter?.kind !== 'group') throw new Error('expected a group');
    expect(t.filter.filters).toHaveLength(2);
    expect(t.filter.filters[0]).toMatchObject({ logic: 'or' });
  });
});

describe('search, sorting, grouping and columns', () => {
  it('turns a saved search into a filter over the same fields as before', () => {
    const filter = searchFilter('quantum', ctx);
    expect(filter?.kind).toBe('group');
    if (filter?.kind !== 'group') throw new Error('expected a group');
    expect(filter.logic).toBe('or');
    const properties = filter.filters.map((c) => (c.kind === 'condition' ? c.propertyId : ''));
    expect(properties).toEqual([
      'db:title',
      'db:creators',
      'db:publication_title',
      'db:citation_key',
      'db:tags',
      'db:tags',
    ]);
    expect(searchFilter('   ', ctx)).toBeNull();
  });

  it('reports groupings and sorts the database cannot do', () => {
    const t = translateSavedView(
      view({
        groupBy: 'tag',
        sort: [
          { id: 'tags', desc: false },
          { id: 'year', desc: true },
        ],
      }),
      ctx,
    );
    expect(t.group).toBeNull();
    expect(t.sorts).toEqual([{ propertyId: 'db:year', direction: 'desc' }]);
    expect(t.notes).toHaveLength(2);
    expect(t.notes.join(' ')).toMatch(/tag/);
    expect(translateSavedView(view({ groupBy: 'year' }), ctx).group).toEqual({
      propertyId: 'db:year',
      direction: 'asc',
    });
  });

  it('keeps column widths and hides the columns the old table never had', () => {
    const t = translateSavedView(
      view({ columnSizing: { title: 400, year: 90, select: 40, bogus: -1 } }),
      ctx,
    );
    expect(t.layout.widths).toEqual({ 'db:title': 400, 'db:year': 90 });
    expect(t.layout.hidden).toEqual(
      expect.arrayContaining([
        'db:date',
        'db:doi',
        'db:citation_key',
        'db:collections',
        'db:last_edited',
      ]),
    );
  });

  it('gives a nameless view a name', () => {
    expect(translateSavedView(view({ name: '  ' }), ctx).name).toBe('Untitled view');
  });
});

describe('reading what the old library stored', () => {
  it('accepts a list of views and ignores anything else', () => {
    expect(parseLegacyViews(null)).toEqual([]);
    expect(parseLegacyViews('not json')).toEqual([]);
    expect(parseLegacyViews('{"a":1}')).toEqual([]);
    expect(parseLegacyViews('[1, null, {"id":"x"}]')).toEqual([]);
    const ok = view({ id: 'keep' });
    expect(parseLegacyViews(JSON.stringify([ok, { nope: true }]))).toEqual([ok]);
  });
});

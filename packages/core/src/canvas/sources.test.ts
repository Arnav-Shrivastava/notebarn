// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  type AnnotationLike,
  annotationOrder,
  freeSpot,
  gridColumns,
  gridPositions,
  HIGHLIGHT_DRAG_MIME,
  highlightPayloadOf,
  highlightSpec,
  PAGE_DRAG_MIME,
  pageSpec,
  parseHighlightPayload,
  parsePagePayload,
  parseReferencePayload,
  planAddAll,
  REFERENCE_DRAG_MIME,
  readSourceDrop,
  referenceSpec,
  sectionForGrid,
} from './sources';

describe('drag payloads', () => {
  it('reads a highlight from the reader, with the fields the sidebar sends today', () => {
    const p = parseHighlightPayload(
      JSON.stringify({
        annotationId: 'an-1',
        attachmentId: 'at-1',
        referenceId: 'ref-1',
        pageNumber: 14,
        text: 'A quoted sentence.',
        comment: '',
        color: 'yellow',
        citationKey: 'smith2024',
      }),
    );
    expect(p).toMatchObject({
      annotationId: 'an-1',
      pageNumber: 14,
      comment: null,
      color: 'yellow',
    });
  });

  it('refuses text that is not a payload, or one without the ids it needs', () => {
    expect(parseHighlightPayload('hello')).toBeNull();
    expect(parseHighlightPayload('[]')).toBeNull();
    expect(parseHighlightPayload('{"annotationId":"a"}')).toBeNull();
    expect(parseReferencePayload('{"title":"No id"}')).toBeNull();
    expect(parsePagePayload('{}')).toBeNull();
  });

  it('tells which of the three payloads a drag holds', () => {
    const data: Record<string, string> = {
      [REFERENCE_DRAG_MIME]: JSON.stringify({ id: 'r1', title: 'A paper', year: '2020' }),
    };
    const drop = readSourceDrop((mime) => data[mime] ?? '');
    expect(drop?.kind).toBe('reference');
    data[HIGHLIGHT_DRAG_MIME] = JSON.stringify({ annotationId: 'a', attachmentId: 'b' });
    expect(readSourceDrop((mime) => data[mime] ?? '')?.kind).toBe('highlight');
    expect(readSourceDrop(() => '')).toBeNull();
    expect(
      readSourceDrop((m) => (m === PAGE_DRAG_MIME ? '{"id":"p1","title":"A page"}' : ''))?.kind,
    ).toBe('page');
  });
});

describe('canvas items made from sources', () => {
  it('a highlight links to its annotation and keeps a snapshot that reads without it', () => {
    const spec = highlightSpec({
      annotationId: 'an-1',
      attachmentId: 'at-1',
      referenceId: 'ref-1',
      pageNumber: 14,
      text: 'The quote.',
      comment: null,
      color: 'blue',
      citationKey: 'smith2024',
    });
    expect(spec).toMatchObject({
      itemType: 'highlight',
      sourceType: 'annotation',
      sourceId: 'an-1',
      textPreview: 'The quote.',
    });
    expect(JSON.parse(spec.sourceSnapshot ?? '{}')).toEqual({
      quote: 'The quote.',
      pageNumber: 14,
      annotationType: 'highlight',
      color: 'blue',
      referenceId: 'ref-1',
      attachmentId: 'at-1',
      citationKey: 'smith2024',
    });
  });

  it('an area capture reads "Area on page N"', () => {
    const spec = highlightSpec({
      annotationId: 'an-2',
      attachmentId: 'at-1',
      referenceId: null,
      pageNumber: 3,
      text: null,
      comment: null,
      color: null,
      citationKey: null,
      annotationType: 'area',
    });
    expect(JSON.parse(spec.sourceSnapshot ?? '{}').quote).toBe('Area on page 3');
    expect(spec.height).toBeLessThan(100);
  });

  it('a reference becomes a reference item and a page becomes a note item', () => {
    const ref = referenceSpec({
      id: 'r1',
      title: 'Attention is all you need',
      authors: 'Vaswani et al.',
      year: '2017',
      citationKey: 'vaswani2017',
    });
    expect([ref.itemType, ref.sourceType, ref.sourceId]).toEqual(['reference', 'reference', 'r1']);
    expect(JSON.parse(ref.sourceSnapshot ?? '{}').year).toBe('2017');
    const page = pageSpec({ id: 'p1', title: 'Reading notes' });
    expect([page.itemType, page.sourceType]).toEqual(['note', 'page']);
  });
});

describe('where an added card goes', () => {
  const size = { width: 200, height: 100 };

  it('uses the starting spot when it is free', () => {
    expect(freeSpot([], { x: 50, y: 60 }, size)).toEqual({ x: 50, y: 60 });
  });

  it('moves to the nearest free spot when the starting one is taken, without overlapping', () => {
    const taken = [{ x: 0, y: 0, width: 200, height: 100 }];
    const p = freeSpot(taken, { x: 0, y: 0 }, size);
    expect(p).not.toEqual({ x: 0, y: 0 });
    const box = { x: p.x, y: p.y, width: size.width, height: size.height };
    const overlaps = !(
      box.x >= 200 ||
      box.y >= 100 ||
      box.x + box.width <= 0 ||
      box.y + box.height <= 0
    );
    expect(overlaps).toBe(false);
  });

  it('finds a spot even when the view is full', () => {
    const taken: { x: number; y: number; width: number; height: number }[] = [];
    for (let x = -1000; x < 1000; x += 224) {
      for (let y = -1000; y < 1000; y += 124) taken.push({ x, y, width: 200, height: 100 });
    }
    const p = freeSpot(taken, { x: 0, y: 0 }, size, 24, 3);
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
});

describe('add all highlights', () => {
  const a = (
    id: string,
    page: number,
    y: number | null,
    created = '2026-01-01',
  ): AnnotationLike => ({
    id,
    pageNumber: page,
    annotationType: 'highlight',
    text: id,
    comment: null,
    color: null,
    positionData: y === null ? null : JSON.stringify({ rects: [{ y }] }),
    createdAt: created,
  });

  it('orders by page, then position on the page, then age', () => {
    const list = [
      a('p2-low', 2, 500),
      a('p1-low', 1, 400),
      a('p1-high', 1, 40),
      a('p2-high', 2, 10),
    ];
    expect(annotationOrder(list).map((x) => x.id)).toEqual([
      'p1-high',
      'p1-low',
      'p2-high',
      'p2-low',
    ]);
    const tie = [a('b', 1, null, '2026-02-01'), a('a', 1, null, '2026-01-01')];
    expect(annotationOrder(tie).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('lays out a grid and sizes the section round it with room for the title', () => {
    expect(gridColumns(1)).toBe(1);
    expect(gridColumns(5)).toBe(3);
    expect(gridColumns(40)).toBe(4);
    const cell = { width: 280, height: 150 };
    const spots = gridPositions(5, { x: 100, y: 200 }, cell, 3);
    expect(spots[0]).toEqual({ x: 100, y: 200 });
    expect(spots[2]).toEqual({ x: 100 + 2 * 304, y: 200 });
    expect(spots[3]).toEqual({ x: 100, y: 200 + 174 });
    const box = sectionForGrid(5, cell, 3);
    expect([box.columns, box.rows]).toEqual([3, 2]);
    expect(box.width).toBe(3 * 280 + 2 * 24 + 48);
    expect(box.height).toBe(2 * 150 + 24 + 48 + 48);
  });

  it('builds the highlight payload from an annotation and its paper', () => {
    const p = highlightPayloadOf(a('x', 4, 10), {
      attachmentId: 'at',
      referenceId: 'ref',
      citationKey: 'key',
    });
    expect(p).toMatchObject({
      annotationId: 'x',
      pageNumber: 4,
      attachmentId: 'at',
      citationKey: 'key',
    });
  });
});

describe('planning "add all highlights"', () => {
  const payload = (id: string, page: number) =>
    highlightPayloadOf(
      {
        id,
        pageNumber: page,
        annotationType: 'highlight',
        text: `Quote ${id}`,
        comment: null,
        color: 'yellow',
        positionData: null,
        createdAt: '2026-01-01',
      },
      { attachmentId: 'at', referenceId: 'ref', citationKey: 'smith2024' },
    );
  const all = ['a', 'b', 'c', 'd', 'e'].map((id, i) => payload(id, i + 1));

  it('makes a titled section and one card per annotation, in a grid inside it', () => {
    const plan = planAddAll({
      title: 'Smith 2024',
      annotations: all,
      existing: new Set(),
      taken: [],
      from: { x: 0, y: 0 },
    });
    expect(plan?.section.title).toBe('Smith 2024');
    expect(plan?.cards.map((c) => c.annotationId)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(plan?.skipped).toBe(0);
    const s = plan?.section as { x: number; y: number; width: number; height: number };
    for (const c of plan?.cards ?? []) {
      expect(c.x).toBeGreaterThanOrEqual(s.x);
      expect(c.y).toBeGreaterThan(s.y);
      expect(c.x + c.spec.width).toBeLessThanOrEqual(s.x + s.width);
      expect(c.y + c.spec.height).toBeLessThanOrEqual(s.y + s.height);
    }
    // Reading order is left to right, then down.
    const [first, second, , fourth] = plan?.cards ?? [];
    expect(second?.x).toBeGreaterThan(first?.x ?? 0);
    expect(fourth?.y).toBeGreaterThan(first?.y ?? 0);
  });

  it('a second run adds only what is not on the canvas, and nothing when all are', () => {
    const second = planAddAll({
      title: 'Smith 2024',
      annotations: all,
      existing: new Set(['a', 'b', 'c']),
      taken: [],
      from: { x: 0, y: 0 },
    });
    expect(second?.cards.map((c) => c.annotationId)).toEqual(['d', 'e']);
    expect(second?.skipped).toBe(3);
    const third = planAddAll({
      title: 'Smith 2024',
      annotations: all,
      existing: new Set(['a', 'b', 'c', 'd', 'e']),
      taken: [],
      from: { x: 0, y: 0 },
    });
    expect(third).toBeNull();
  });

  it('puts the section where nothing else is', () => {
    const taken = [{ x: -100, y: -100, width: 2000, height: 600 }];
    const plan = planAddAll({
      title: 'T',
      annotations: all,
      existing: new Set(),
      taken,
      from: { x: 0, y: 0 },
    });
    const s = plan?.section as { x: number; y: number; width: number; height: number };
    const hits = s.x < 1900 && s.x + s.width > -100 && s.y < 500 && s.y + s.height > -100;
    expect(hits).toBe(false);
  });
});

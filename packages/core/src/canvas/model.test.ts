// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  CANVAS_ITEM_TYPES,
  CanvasValidationError,
  capPreview,
  compareZOrder,
  parseSettings,
  parseSnapshot,
  parseStyle,
  parseViewport,
  requiredSourceType,
  TEXT_PREVIEW_MAX_CHARS,
  validateConnector,
  validateGeometry,
  validateItemType,
  validateSource,
  validateStyle,
  validateViewport,
} from './model';

describe('canvas item types', () => {
  it('accepts the eleven types and refuses others with a clear message', () => {
    expect(CANVAS_ITEM_TYPES).toHaveLength(11);
    for (const t of CANVAS_ITEM_TYPES) expect(() => validateItemType(t)).not.toThrow();
    expect(() => validateItemType('connector')).toThrow(/Unknown canvas item type 'connector'/);
    expect(() => validateItemType('reference_card')).toThrow(CanvasValidationError);
  });

  it('links each linked type to exactly one source type', () => {
    expect(requiredSourceType('highlight')).toBe('annotation');
    expect(requiredSourceType('note')).toBe('page');
    expect(requiredSourceType('reference')).toBe('reference');
    expect(requiredSourceType('image')).toBe('blob');
    expect(requiredSourceType('database_view')).toBe('database');
    expect(requiredSourceType('canvas')).toBe('canvas');
    expect(requiredSourceType('sticky')).toBeNull();
  });
});

describe('validateSource', () => {
  it('requires the matching source for linked types', () => {
    expect(() => validateSource('highlight', 'annotation', 'a1')).not.toThrow();
    expect(() => validateSource('highlight', 'reference', 'r1')).toThrow(/must link to/);
    expect(() => validateSource('highlight', null, null)).toThrow(/must link to/);
  });
  it('refuses sources on native items, except an annotation on a card', () => {
    expect(() => validateSource('sticky', 'page', 'p1')).toThrow(/cannot link/);
    expect(() => validateSource('card', 'annotation', 'a1')).not.toThrow();
    expect(() => validateSource('card', 'page', 'p1')).toThrow(/cannot link/);
    expect(() => validateSource('card', null, null)).not.toThrow();
  });
  it('needs a type and an id together', () => {
    expect(() => validateSource('card', 'annotation', '')).toThrow(/both a type and an id/);
    expect(() => validateSource('card', null, 'x')).toThrow(/both a type and an id/);
    expect(() => validateSource('note', 'url', 'x')).toThrow(/Unknown source type/);
  });
});

describe('validateStyle', () => {
  it('accepts the keys each type has', () => {
    expect(() => validateStyle('card', '{"color":"blue"}')).not.toThrow();
    expect(() => validateStyle('shape', '{"shape":"diamond","color":"red"}')).not.toThrow();
    expect(() => validateStyle('section', '{"collapsed":true,"layout":"grid"}')).not.toThrow();
    expect(() => validateStyle('text', '{"textSize":"large"}')).not.toThrow();
    expect(() => validateStyle('card', null)).not.toThrow();
  });
  it('refuses unknown keys, bad values and bad JSON', () => {
    expect(() => validateStyle('card', '{"color":"teal"}')).toThrow(/not a valid colour/);
    expect(() => validateStyle('card', '{"shape":"ellipse"}')).toThrow(/no style setting/);
    expect(() => validateStyle('section', '{"collapsed":"yes"}')).toThrow(/true or false/);
    expect(() => validateStyle('text', 'nope')).toThrow(/not valid JSON/);
    expect(() => validateStyle('text', '[1]')).toThrow(/JSON object/);
  });
});

describe('geometry, connectors and viewport', () => {
  it('refuses empty or non-finite geometry', () => {
    expect(() => validateGeometry(0, 0, 10, 10)).not.toThrow();
    expect(() => validateGeometry(0, 0, 0, 10)).toThrow(/greater than zero/);
    expect(() => validateGeometry(Number.NaN, 0, 10, 10)).toThrow(/numbers/);
  });
  it('checks connector enums', () => {
    const ok = {
      fromSide: 'auto',
      toSide: 'left',
      route: 'elbow',
      arrowStart: 'none',
      arrowEnd: 'arrow',
      lineStyle: 'dashed',
      color: null,
    };
    expect(() => validateConnector(ok)).not.toThrow();
    expect(() => validateConnector({ ...ok, route: 'zigzag' })).toThrow(/connector route/);
    expect(() => validateConnector({ ...ok, color: 'teal' })).toThrow(/colour/);
  });
  it('parses viewports and falls back to null', () => {
    expect(validateViewport('{"x":1.5,"y":-2,"zoom":0.5}')).toEqual({ x: 1.5, y: -2, zoom: 0.5 });
    expect(() => validateViewport('{"x":1,"y":2,"zoom":0}')).toThrow(/zoom above zero/);
    expect(parseViewport(null)).toBeNull();
    expect(parseViewport('garbage')).toBeNull();
  });
});

describe('parsers and helpers', () => {
  it('returns empty objects for missing or broken JSON', () => {
    expect(parseSettings('{"grid":true}')).toEqual({ grid: true });
    expect(parseSettings('[')).toEqual({});
    expect(parseStyle(null)).toEqual({});
    expect(parseSnapshot('{"title":"T","pageNumber":14}')).toEqual({ title: 'T', pageNumber: 14 });
    expect(parseSnapshot('"text"')).toEqual({});
  });
  it('caps previews by character, not by byte', () => {
    expect(capPreview(null)).toBeNull();
    const long = '✓'.repeat(TEXT_PREVIEW_MAX_CHARS + 10);
    expect(Array.from(capPreview(long) ?? '')).toHaveLength(TEXT_PREVIEW_MAX_CHARS);
    expect(capPreview('short')).toBe('short');
  });
  it('orders by order key, then id', () => {
    const items = [
      { orderKey: 'a1', id: 'b' },
      { orderKey: 'a0', id: 'z' },
      { orderKey: 'a1', id: 'a' },
    ];
    expect(items.sort(compareZOrder).map((i) => i.id)).toEqual(['z', 'a', 'b']);
  });
});

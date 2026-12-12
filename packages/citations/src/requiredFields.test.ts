// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CITATION_STYLES, type CitationSource } from './formatter';
import { CHECKED_ITEM_TYPES, missingFields, requiredFields } from './requiredFields';

const full = (itemType: string): CitationSource => ({
  id: 'r',
  itemType,
  title: 'A title',
  authors: [{ family: 'Okafor', given: 'Ada' }],
  year: '2021',
  containerTitle: 'A container',
  volume: '4',
  issue: '2',
  pages: '10-19',
  publisher: 'A publisher',
  doi: '10.1000/x',
  url: 'https://example.org/x',
});

const empty = (itemType: string): CitationSource => ({
  id: 'r',
  itemType,
  title: '',
  authors: [],
  year: null,
});

describe('requiredFields', () => {
  it('has rules for every style and every checked item type', () => {
    for (const style of CITATION_STYLES) {
      for (const type of CHECKED_ITEM_TYPES) {
        const rules = requiredFields(style.id, type);
        expect(rules, `${style.id} ${type}`).not.toBeNull();
        expect(rules?.some((r) => r.level === 'required' && r.field === 'title')).toBe(true);
        const fields = rules?.map((r) => r.field) ?? [];
        expect(new Set(fields).size).toBe(fields.length);
      }
    }
  });

  it('has no rules for an item type the table does not cover', () => {
    expect(requiredFields('apa', 'podcast')).toBeNull();
    expect(missingFields(empty('podcast'), 'apa')).toEqual([]);
  });
});

describe('missingFields', () => {
  it('finds nothing in a complete reference of any type and style', () => {
    for (const style of CITATION_STYLES) {
      for (const type of CHECKED_ITEM_TYPES) {
        expect(missingFields(full(type), style.id), `${style.id} ${type}`).toEqual([]);
      }
    }
  });

  it('lists every required field of an empty reference, and no recommended one', () => {
    for (const style of CITATION_STYLES) {
      for (const type of CHECKED_ITEM_TYPES) {
        const required = requiredFields(style.id, type)
          ?.filter((r) => r.level === 'required')
          .map((r) => r.field);
        expect(missingFields(empty(type), style.id), `${style.id} ${type}`).toEqual(required);
      }
    }
  });

  it('differs between styles: a volume matters to IEEE and not to APA', () => {
    const noVolume = { ...full('journalArticle'), volume: null };
    expect(missingFields(noVolume, 'apa')).toEqual([]);
    expect(missingFields(noVolume, 'ieee')).toEqual(['volume']);
    expect(missingFields(noVolume, 'chicago')).toEqual(['volume']);
    expect(missingFields(noVolume, 'nature')).toEqual(['volume']);
  });

  it('names a missing year and journal name, and treats blank text as missing', () => {
    const source = { ...full('journalArticle'), year: null, containerTitle: '   ' };
    expect(missingFields(source, 'apa')).toEqual(['year', 'containerTitle']);
  });

  it('accepts an arXiv identifier as the repository of a preprint', () => {
    const preprint = { ...full('preprint'), containerTitle: null, publisher: null };
    expect(missingFields(preprint, 'apa')).toEqual(['repository']);
    expect(missingFields({ ...preprint, arxivId: '2101.00001' }, 'apa')).toEqual([]);
  });

  it('does not require an author or a year of a web page', () => {
    const page = { ...full('webpage'), authors: [], year: null };
    expect(missingFields(page, 'apa')).toEqual([]);
    expect(missingFields({ ...page, url: null }, 'apa')).toEqual(['url']);
  });
});

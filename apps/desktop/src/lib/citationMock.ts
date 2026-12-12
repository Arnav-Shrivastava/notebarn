// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Citation styles in the browser (no Tauri): a small stand-in so the screens can be tested. The app
 * itself formats with the CSL engine in Rust, and the Rust tests prove what it writes.
 */
import {
  type CitationSource,
  type CitationStyleId,
  type FormattedSegment,
  getCitationFormatter,
  orderForBibliography,
} from '@notebarn/citations';
import type {
  RenderCitationsRequest,
  RenderedCitations,
  Run,
  StyleInfo,
  StyleKind,
} from '@notebarn/core';

const BUNDLED: Array<StyleInfo & { formatter: CitationStyleId }> = [
  {
    id: 'apa',
    title: 'APA Style 7th edition',
    kind: 'author_date',
    custom: false,
    formatter: 'apa',
  },
  {
    id: 'chicago-author-date',
    title: 'Chicago Manual of Style 18th edition (author-date)',
    kind: 'author_date',
    custom: false,
    formatter: 'chicago',
  },
  {
    id: 'chicago-notes-bibliography',
    title: 'Chicago Manual of Style 18th edition (notes and bibliography)',
    kind: 'note',
    custom: false,
    formatter: 'chicago',
  },
  {
    id: 'ieee',
    title: 'IEEE Reference Guide',
    kind: 'numeric',
    custom: false,
    formatter: 'ieee',
  },
  { id: 'nature', title: 'Nature', kind: 'numeric', custom: false, formatter: 'nature' },
];

const SAMPLE: CitationSource[] = [
  {
    id: 'sample-article',
    title: 'How readers find their place in long documents',
    authors: [{ family: 'Rivera', given: 'Ana' }],
    year: '2021',
    containerTitle: 'Journal of Example Studies',
    volume: '12',
    pages: '145-162',
  },
];

const run = (segment: FormattedSegment, superscript = false): Run => ({
  text: segment.text,
  italic: segment.italic ?? false,
  bold: false,
  smallCaps: false,
  underline: false,
  superscript,
  subscript: false,
  url: null,
});

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const plainDigits = (text: string) =>
  [...text].map((c) => String(Math.max(SUPERSCRIPTS.indexOf(c), 0))).join('');

export function createCitationMock() {
  const added: Array<StyleInfo & { formatter: CitationStyleId }> = [];
  const all = () => [...BUNDLED, ...added];
  const info = ({ formatter: _, ...rest }: StyleInfo & { formatter: CitationStyleId }) => rest;
  const styleOf = (id: string) => {
    const style = all().find((s) => s.id === id);
    if (!style) throw new Error('That citation style does not exist.');
    return style;
  };

  function render(
    request: RenderCitationsRequest,
    sources: ReadonlyMap<string, CitationSource>,
  ): RenderedCitations {
    const style = styleOf(request.styleId);
    const formatter = getCitationFormatter(style.formatter);
    const numbers = new Map<string, number>();
    const missing = new Set<string>();
    const cited: CitationSource[] = [];
    const see = (source: CitationSource) => {
      if (numbers.has(source.id)) return;
      numbers.set(source.id, numbers.size + 1);
      cited.push(source);
    };
    const clusters = request.clusters.map((cluster) => {
      const parts: string[] = [];
      for (const item of cluster.items) {
        const source = sources.get(item.referenceId);
        if (!source) {
          missing.add(item.referenceId);
          continue;
        }
        see(source);
        parts.push(
          formatter.formatInline(source, {
            locator: item.locator,
            number: numbers.get(source.id),
          }),
        );
      }
      if (parts.length === 0) return [];
      if (style.formatter === 'nature') {
        return [run({ text: plainDigits(parts.join('')) }, true)];
      }
      const text = style.kind === 'author_date' ? `(${parts.join('; ')})` : parts.join(', ');
      return [run({ text })];
    });
    for (const id of request.uncited) {
      const source = sources.get(id);
      if (source) see(source);
      else missing.add(id);
    }
    const bibliography = orderForBibliography(cited, formatter).map((source, i) => ({
      referenceId: source.id,
      label: [],
      runs: formatter
        .formatBibliographyEntry(source, numbers.get(source.id) ?? i + 1)
        .map((s) => run(s)),
    }));
    return {
      styleId: style.id,
      styleTitle: style.title,
      kind: style.kind as StyleKind,
      clusters,
      bibliography,
      hangingIndent: style.kind === 'author_date',
      missing: [...missing],
      merged: {},
    };
  }

  return {
    list: (): StyleInfo[] =>
      all()
        .map(info)
        .sort((a, b) => a.title.localeCompare(b.title)),
    render,
    preview(styleId: string): RenderedCitations {
      return render(
        {
          workspaceId: '',
          styleId,
          locale: null,
          clusters: [{ items: [{ referenceId: 'sample-article', locator: null }] }],
          uncited: [],
        },
        new Map(SAMPLE.map((s) => [s.id, s])),
      );
    },
    import(xml: string): StyleInfo {
      const title = /<title>([^<]+)<\/title>/.exec(xml)?.[1];
      if (!xml.includes('<style') || !title) {
        throw new Error('This file is not a CSL citation style.');
      }
      const id = `custom:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const style = {
        id,
        title,
        kind: 'author_date' as const,
        custom: true,
        formatter: 'apa' as const,
      };
      const existing = added.findIndex((s) => s.id === id);
      if (existing >= 0) added.splice(existing, 1);
      added.push(style);
      return info(style);
    },
    remove(styleId: string): void {
      const at = added.findIndex((s) => s.id === styleId);
      if (at < 0) throw new Error('Only styles you added can be removed.');
      added.splice(at, 1);
    },
  };
}

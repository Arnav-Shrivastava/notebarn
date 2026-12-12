// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  type DocNode,
  docPlainText,
  extractLinks,
  linkSignature,
  replaceFirstTextMatch,
} from './links';

const text = (value: string): DocNode => ({ type: 'text', text: value });
const wikilink = (
  targetId: string,
  label: string,
  extra: Record<string, unknown> = {},
): DocNode => ({
  type: 'wikilink',
  attrs: { targetId, targetType: 'page', label, ...extra },
});
const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

describe('extractLinks', () => {
  it('finds wikilinks with their target type, label and surrounding text', () => {
    const links = extractLinks(
      doc(paragraph(text('Before '), wikilink('page-b', 'Page B'), text(' after.'))),
    );
    expect(links).toEqual([
      {
        targetId: 'page-b',
        targetType: 'page',
        linkType: 'wikilink',
        label: 'Page B',
        context: 'Before Page B after.',
      },
    ]);
  });

  it('marks @-mentions of pages as mentions', () => {
    const [link] = extractLinks(
      doc(paragraph(wikilink('page-b', 'Page B', { variant: 'mention' }))),
    );
    expect(link?.linkType).toBe('mention');
  });

  it('records citations of references and quotes of highlight cards', () => {
    const links = extractLinks(
      doc(
        paragraph(text('As shown '), {
          type: 'citation',
          attrs: { referenceId: 'ref-1', fallbackLabel: 'Shannon, 1948' },
        }),
        {
          type: 'quoteBlock',
          attrs: { cardId: 'card-1', quote: 'Information is the resolution of uncertainty.' },
        },
      ),
    );
    expect(links.map((l) => [l.linkType, l.targetType, l.targetId])).toEqual([
      ['citation', 'reference', 'ref-1'],
      ['quote', 'highlight_card', 'card-1'],
    ]);
    expect(links[0]?.context).toBe('As shown (Shannon, 1948)');
  });

  it('keeps one link per target and uses the first occurrence for context', () => {
    const links = extractLinks(
      doc(
        paragraph(text('First mention of '), wikilink('page-b', 'B')),
        paragraph(text('Second mention of '), wikilink('page-b', 'B')),
      ),
    );
    expect(links).toHaveLength(1);
    expect(links[0]?.context).toBe('First mention of B');
  });

  it('trims long context to about 100 characters with ellipses', () => {
    const long = 'word '.repeat(40);
    const [link] = extractLinks(
      doc(paragraph(text(long), wikilink('page-b', 'Target'), text(long))),
    );
    const context = link?.context ?? '';
    expect(context.startsWith('…')).toBe(true);
    expect(context.endsWith('…')).toBe(true);
    expect(context).toContain('Target');
    expect(context.length).toBeLessThanOrEqual(110);
  });

  it('finds links nested in lists, callouts and tables', () => {
    const links = extractLinks(
      doc({
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              paragraph(wikilink('page-b', 'B')),
              {
                type: 'callout',
                content: [paragraph(text('see '), wikilink('page-c', 'C'))],
              },
            ],
          },
        ],
      }),
    );
    expect(links.map((l) => l.targetId)).toEqual(['page-b', 'page-c']);
  });

  it('ignores links without a target id', () => {
    expect(extractLinks(doc(paragraph(wikilink('', 'Broken'))))).toEqual([]);
  });
});

describe('linkSignature', () => {
  it('is stable regardless of order and changes when context changes', () => {
    const a = extractLinks(doc(paragraph(wikilink('x', 'X')), paragraph(wikilink('y', 'Y'))));
    const reordered = [...a].reverse();
    expect(linkSignature(a)).toBe(linkSignature(reordered));
    const changed = extractLinks(doc(paragraph(text('new words '), wikilink('x', 'X'))));
    expect(linkSignature(changed)).not.toBe(linkSignature(a.slice(0, 1)));
  });
});

describe('replaceFirstTextMatch', () => {
  const makeLink = (matched: string): DocNode => wikilink('target', matched);

  it('turns the first mention into a link and keeps the surrounding text', () => {
    const source = doc(paragraph(text('We studied Surface Codes and surface codes again.')));
    const { doc: result, replaced } = replaceFirstTextMatch(source, 'surface codes', makeLink);
    expect(replaced).toBe(true);
    const content = result.content?.[0]?.content ?? [];
    expect(content.map((n) => n.type)).toEqual(['text', 'wikilink', 'text']);
    expect(content[0]?.text).toBe('We studied ');
    expect(content[1]?.attrs?.label).toBe('Surface Codes');
    expect(content[2]?.text).toBe(' and surface codes again.');
    expect(docPlainText(result)).toBe('We studied [[Surface Codes]] and surface codes again.');
  });

  it('skips code blocks and text that is already a link', () => {
    const source = doc(
      { type: 'codeBlock', content: [text('surface codes')] },
      paragraph(wikilink('other', 'surface codes'), text(' then plain surface codes')),
    );
    const { doc: result, replaced } = replaceFirstTextMatch(source, 'surface codes', makeLink);
    expect(replaced).toBe(true);
    expect(
      extractLinks(result)
        .map((l) => l.targetId)
        .sort(),
    ).toEqual(['other', 'target']);
  });

  it('reports when nothing matched', () => {
    const { replaced } = replaceFirstTextMatch(
      doc(paragraph(text('nothing here'))),
      'absent',
      makeLink,
    );
    expect(replaced).toBe(false);
  });
});

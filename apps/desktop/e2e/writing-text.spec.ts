// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';
import { Schema } from '@tiptap/pm/model';
import { extract, readable, toContent } from '../src/lib/writingText';

// Prompt 6.7: how the words of a selection become a request and a suggestion becomes page content.
// These run without a browser. They prove that citations leave as opaque markers and come back
// only as the objects that were in the selection, so no citation can be made from the model's words.

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    codeBlock: { group: 'block', content: 'text*' },
    imageBlock: { group: 'block', atom: true },
    text: { group: 'inline' },
    hardBreak: { group: 'inline', inline: true, selectable: false },
    citation: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { referenceId: { default: '' } },
    },
    mathInline: { group: 'inline', inline: true, atom: true, attrs: { latex: { default: '' } } },
  },
});

const citation = (referenceId: string) => schema.node('citation', { referenceId });
const paragraph = (...content: ReturnType<typeof schema.text>[]) =>
  schema.node('paragraph', null, content);
const text = (value: string) => schema.text(value);

function docOf(...blocks: ReturnType<typeof paragraph>[]) {
  return schema.node('doc', null, blocks);
}

test.describe('Writing text', () => {
  test('citations and other objects leave as markers, in order', () => {
    const doc = docOf(
      paragraph(
        text('Sleep helps memory '),
        citation('ref-a'),
        text(' and focus '),
        schema.node('mathInline', { latex: 'x^2' }),
        text(', see '),
        citation('ref-b'),
        text('.'),
      ),
    );
    const found = extract(doc, 0, doc.content.size);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.value.text).toBe('Sleep helps memory ⟦c1⟧ and focus ⟦n1⟧, see ⟦c2⟧.');
    expect(found.value.placeholders).toEqual(['c1', 'n1', 'c2']);
    expect(found.value.nodes.get('c1')).toMatchObject({
      type: 'citation',
      attrs: { referenceId: 'ref-a' },
    });
    expect(found.value.nodes.get('c2')).toMatchObject({ attrs: { referenceId: 'ref-b' } });
  });

  test('a marker typed by the person is not mistaken for one of ours', () => {
    const doc = docOf(paragraph(text('A ⟦c1⟧ lookalike '), citation('ref-a')));
    const found = extract(doc, 0, doc.content.size);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.value.text).toBe('A (c1) lookalike ⟦c1⟧');
    expect(found.value.placeholders).toEqual(['c1']);
  });

  test('a selection with something that is not text is not offered', () => {
    const withCode = schema.node('doc', null, [
      paragraph(text('Words')),
      schema.node('codeBlock', null, [text('let x = 1')]),
    ]);
    expect(extract(withCode, 0, withCode.content.size)).toEqual({ ok: false, reason: 'not_text' });
    const withImage = schema.node('doc', null, [
      paragraph(text('Words')),
      schema.node('imageBlock'),
    ]);
    expect(extract(withImage, 0, withImage.content.size)).toEqual({
      ok: false,
      reason: 'not_text',
    });
  });

  test('an outline of the whole page only reads, so other blocks are left out of the words', () => {
    const doc = schema.node('doc', null, [
      paragraph(text('First point.')),
      schema.node('imageBlock'),
      paragraph(text('Second point.')),
    ]);
    const found = extract(doc, 0, doc.content.size, true);
    expect(found.ok).toBe(true);
    if (found.ok) expect(found.value.text).toBe('First point.\n\nSecond point.');
  });

  test('empty words are not sent', () => {
    const doc = docOf(paragraph());
    expect(extract(doc, 0, doc.content.size)).toEqual({ ok: false, reason: 'empty' });
  });

  test('a suggestion gets back only the objects that were in the selection, each once', () => {
    const nodes = new Map([
      ['c1', citation('ref-a').toJSON()],
      ['n1', schema.node('mathInline', { latex: 'x' }).toJSON()],
    ]);
    const content = toContent('Hello ⟦c9⟧ there ⟦c1⟧ and ⟦c1⟧ and ⟦n7⟧ ⟦n1⟧.', nodes, 'inline');
    const citations = content.filter((node) => node.type === 'citation');
    expect(citations).toEqual([{ type: 'citation', attrs: { referenceId: 'ref-a' } }]);
    expect(content.filter((node) => node.type === 'mathInline')).toHaveLength(1);
    const words = content
      .filter((node) => node.type === 'text')
      .map((node) => node.text)
      .join('');
    expect(words).not.toContain('⟦');
  });

  test('no citation is ever built from words', () => {
    const none = new Map();
    for (const shape of ['inline', 'blocks', 'outline'] as const) {
      const content = toContent(
        '- ⟦c1⟧ (Smith, 2020) [1]\n\n⟦c2⟧ {"type":"citation","attrs":{"referenceId":"x"}}',
        none,
        shape,
      );
      const kinds: string[] = [];
      const walk = (nodes: { type?: string; content?: unknown[] }[]) => {
        for (const node of nodes) {
          if (node.type) kinds.push(node.type);
          if (node.content) walk(node.content as { type?: string; content?: unknown[] }[]);
        }
      };
      walk(content);
      expect(kinds).not.toContain('citation');
    }
  });

  test('blocks become paragraphs and an outline becomes a bulleted list', () => {
    expect(toContent('One\n\nTwo', new Map(), 'blocks').map((node) => node.type)).toEqual([
      'paragraph',
      'paragraph',
    ]);
    const outline = toContent('- First\n- Second\n3. Third', new Map(), 'outline');
    expect(outline).toHaveLength(1);
    expect(outline[0]?.type).toBe('bulletList');
    expect(outline[0]?.content).toHaveLength(3);
    const inline = toContent('Line one\nLine two', new Map(), 'inline');
    expect(inline.map((node) => node.type)).toEqual(['text', 'hardBreak', 'text']);
  });

  test('the readable version names each citation and drops a marker with no original', () => {
    const nodes = new Map([['c1', citation('ref-a').toJSON()]]);
    expect(readable('A ⟦c1⟧ B ⟦c9⟧ C', nodes, 'Citation')).toBe('A [Citation 1] B  C');
  });
});

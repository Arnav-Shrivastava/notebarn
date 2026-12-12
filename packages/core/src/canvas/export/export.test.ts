// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CanvasConnector, CanvasItem } from '../../generated/types';
import { generateBenchCanvas } from '../bench-data';
import { blocksFromDoc } from './blocks';
import { canvasToMarkdown, escapeMarkdown, neutraliseHtml } from './markdown';
import { buildScene, type CardBlock, type SceneInput, textWidth, wrapText } from './scene';
import { escapeXml, sceneToSvg } from './svg';

const here = dirname(fileURLToPath(import.meta.url));
const golden = (name: string) => join(here, '__golden__', name);

/** `UPDATE_GOLDEN=1 pnpm --filter @notebarn/core test` rewrites the golden files after a change on purpose. */
function matchesGolden(name: string, actual: string): void {
  const path = golden(name);
  if (process.env.UPDATE_GOLDEN || !existsSync(path)) writeFileSync(path, actual);
  expect(actual).toBe(readFileSync(path, 'utf8'));
}

function item(over: Partial<CanvasItem> & { id: string }): CanvasItem {
  return {
    workspaceId: 'w',
    canvasId: 'c',
    itemType: 'card',
    sourceId: null,
    sourceType: null,
    sourceSnapshot: null,
    x: 0,
    y: 0,
    width: 240,
    height: 140,
    content: null,
    style: null,
    orderKey: 'a0',
    parentItemId: null,
    groupId: null,
    isLocked: false,
    textPreview: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    hlc: '',
    ...over,
  };
}

function connector(id: string, from: string, to: string, over: Partial<CanvasConnector> = {}) {
  return {
    id,
    workspaceId: 'w',
    canvasId: 'c',
    fromItemId: from,
    toItemId: to,
    fromSide: 'auto',
    toSide: 'auto',
    route: 'curve',
    label: null,
    arrowStart: 'none',
    arrowEnd: 'arrow',
    lineStyle: 'solid',
    color: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    hlc: '',
    ...over,
  } as CanvasConnector;
}

/** A 2 by 2 transparent PNG, the kind of data URI an image item gives. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mN4+PbH74/HGSAUAE0fCvMnTcejAAAAAElFTkSuQmCC';

/** A fixed canvas that uses every kind of item, a collapsed section, connectors and a missing source. */
function fixture() {
  const items: CanvasItem[] = [
    item({
      id: 'sec-1',
      itemType: 'section',
      x: 0,
      y: 0,
      width: 560,
      height: 340,
      content: 'Methods',
      style: '{"color":"green"}',
      orderKey: 'a1',
    }),
    item({
      id: 'card-1',
      x: 24,
      y: 64,
      parentItemId: 'sec-1',
      textPreview: 'The sample was drawn at random from three clinics.',
      orderKey: 'a2',
    }),
    item({
      id: 'card-2',
      x: 296,
      y: 64,
      parentItemId: 'sec-1',
      textPreview: 'Second card with a quote: a < b & "c"',
      orderKey: 'a3',
    }),
    item({
      id: 'ref-1',
      itemType: 'reference',
      sourceType: 'reference',
      sourceId: 'paper-1',
      sourceSnapshot:
        '{"title":"Attention is all you need","authors":"Vaswani, Shazeer","year":"2017"}',
      x: 24,
      y: 230,
      width: 240,
      height: 120,
      parentItemId: 'sec-1',
      orderKey: 'a4',
    }),
    item({
      id: 'hl-1',
      itemType: 'highlight',
      sourceType: 'annotation',
      sourceId: 'ann-1',
      sourceSnapshot:
        '{"quote":"Attention weights are computed over every pair of positions.","pageNumber":5,"color":"yellow","referenceId":"paper-1"}',
      x: 640,
      y: 0,
      width: 280,
      height: 150,
      orderKey: 'a5',
    }),
    item({
      id: 'hl-2',
      itemType: 'highlight',
      sourceType: 'annotation',
      sourceId: 'ann-gone',
      sourceSnapshot:
        '{"quote":"A passage whose annotation was deleted.","pageNumber":9,"color":"blue"}',
      x: 640,
      y: 190,
      width: 280,
      height: 150,
      orderKey: 'a6',
    }),
    item({
      id: 'note-1',
      itemType: 'note',
      sourceType: 'page',
      sourceId: 'page-1',
      sourceSnapshot: '{"title":"Reading notes, week 3"}',
      x: 0,
      y: 420,
      width: 240,
      height: 100,
      orderKey: 'a7',
    }),
    item({
      id: 'img-1',
      itemType: 'image',
      sourceType: 'blob',
      sourceId: 'blob-1',
      sourceSnapshot: '{"title":"diagram.png"}',
      x: 300,
      y: 420,
      width: 160,
      height: 120,
      orderKey: 'a8',
    }),
    item({
      id: 'sticky-1',
      itemType: 'sticky',
      x: 520,
      y: 420,
      width: 180,
      height: 120,
      textPreview: 'Ask about the control group',
      orderKey: 'a9',
    }),
    item({
      id: 'shape-1',
      itemType: 'shape',
      x: 760,
      y: 420,
      width: 160,
      height: 100,
      style: '{"shape":"diamond"}',
      textPreview: 'Decision',
      orderKey: 'aa',
    }),
    item({
      id: 'sec-2',
      itemType: 'section',
      x: 0,
      y: 600,
      width: 520,
      height: 260,
      content: 'Parked ideas',
      style: '{"collapsed":true,"color":"purple"}',
      orderKey: 'a0',
    }),
    item({
      id: 'hidden-1',
      x: 20,
      y: 660,
      parentItemId: 'sec-2',
      textPreview: 'Hidden one',
      orderKey: 'ab',
    }),
    item({
      id: 'hidden-2',
      x: 280,
      y: 660,
      parentItemId: 'sec-2',
      textPreview: 'Hidden two',
      orderKey: 'ac',
    }),
    item({
      id: 'card-3',
      x: 640,
      y: 600,
      textPreview: 'Today I read three papers.\n\nThe second was the best.',
      orderKey: 'ad',
    }),
  ];
  const connectors = [
    connector('k-1', 'card-1', 'card-2', { label: 'then' }),
    connector('k-2', 'card-2', 'hl-1', { color: 'blue' }),
    connector('k-3', 'note-1', 'hidden-1', { lineStyle: 'dashed' }),
    connector('k-4', 'hidden-1', 'hidden-2'),
  ];
  return { items, connectors };
}

const status = (i: CanvasItem) => (i.id === 'hl-2' ? ('missing' as const) : undefined);

function sceneInput(over: Partial<SceneInput> = {}): SceneInput {
  const { items, connectors } = fixture();
  return {
    items,
    connectors,
    imageFor: (i) => (i.id === 'img-1' ? PNG : null),
    statusOf: status,
    citationOf: (i) => (i.id === 'ref-1' || i.id === 'hl-1' ? 'Vaswani, 2017' : null),
    typeLabel: (t) =>
      ({ note: 'Page', canvas: 'Canvas', database_view: 'Database', image: 'Image' })[t] ?? t,
    ...over,
  };
}

function markdownInput() {
  const { items, connectors } = fixture();
  return {
    canvasName: 'Fixture canvas',
    items,
    connectors,
    statusOf: status,
    citationOf: (i: CanvasItem) => (i.id === 'ref-1' || i.id === 'hl-1' ? 'Vaswani, 2017' : null),
    linkFor: (i: CanvasItem) =>
      i.id === 'ref-1'
        ? 'notebarn://item/paper-1'
        : i.id === 'hl-1'
          ? 'notebarn://item/paper-1?page=5&annotation=ann-1'
          : i.id === 'note-1'
            ? 'notebarn://page/page-1'
            : null,
  };
}

describe('wrapping text', () => {
  it('measures the same way every time and wraps at spaces', () => {
    expect(textWidth('Hello', 13)).toBe(textWidth('Hello', 13));
    expect(textWidth('Hello', 13, 700)).toBeGreaterThan(textWidth('Hello', 13, 400));
    const { lines, cut } = wrapText('one two three four five six seven', 80, 13, 400, 10);
    expect(cut).toBe(false);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(textWidth(l, 13, 400)).toBeLessThanOrEqual(80);
    expect(lines.join(' ')).toBe('one two three four five six seven');
  });

  it('breaks a word wider than a line and ends a long text with an ellipsis', () => {
    const word = wrapText('supercalifragilisticexpialidocious', 60, 13, 400, 10);
    expect(word.lines.length).toBeGreaterThan(1);
    expect(word.lines.join('')).toBe('supercalifragilisticexpialidocious');
    const long = wrapText(
      'a b c d e f g h i j k l m n o p q r s t u v w x y z '.repeat(8),
      60,
      13,
      400,
      3,
    );
    expect(long.cut).toBe(true);
    expect(long.lines).toHaveLength(3);
    expect(long.lines[2]?.endsWith('…')).toBe(true);
  });

  it('keeps paragraph breaks and handles empty text', () => {
    expect(wrapText('', 100, 13, 400, 3).lines).toEqual([]);
    expect(wrapText('one\n\ntwo', 200, 13, 400, 5).lines).toEqual(['one', '', 'two']);
  });
});

describe('card text blocks', () => {
  it('turns a card document into simple blocks', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Aims' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Energy is ' },
            { type: 'mathInline', attrs: { latex: 'E=mc^2' } },
            { type: 'text', text: ' here.', marks: [{ type: 'bold' }] },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
            },
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }],
            },
          ],
        },
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'To be or not' }] }],
        },
      ],
    };
    const blocks = blocksFromDoc(doc);
    expect(
      blocks.map((b: CardBlock) => [b.kind, b.text, b.level ?? null, b.math ?? false]),
    ).toEqual([
      ['h', 'Aims', 2, false],
      ['p', 'Energy is $E=mc^2$ here.', null, true],
      ['li', 'First', null, false],
      ['li', 'Second', null, false],
      ['quote', 'To be or not', null, false],
    ]);
    expect(blocksFromDoc(null)).toEqual([]);
  });
});

describe('the scene', () => {
  it('is the same every time and whatever order the items arrive in', () => {
    const one = buildScene(sceneInput());
    const two = buildScene(sceneInput());
    expect(two).toEqual(one);
    const { items, connectors } = fixture();
    const shuffled = buildScene(
      sceneInput({ items: [...items].reverse(), connectors: [...connectors].reverse() }),
    );
    expect(shuffled).toEqual(one);
  });

  it('draws a collapsed section as a strip with its count and leaves its cards out', () => {
    const scene = buildScene(sceneInput());
    const texts = scene.ops.filter((o) => o.op === 'text').map((o) => (o as { text: string }).text);
    expect(texts).toContain('Parked ideas');
    expect(texts).toContain('2 cards');
    expect(texts).not.toContain('Hidden one');
    expect(texts).not.toContain('Hidden two');
    // The connector from a visible card to a hidden one still reaches the section: one line more
    // than the two between visible cards, and none for the pair inside the collapsed section.
    expect(scene.ops.filter((o) => o.op === 'line')).toHaveLength(3);
    // The strip is short: its stored height is 260, drawn at most 56.
    const strip = scene.ops.find((o) => o.op === 'rect' && o.dash !== undefined && o.y === 600) as {
      h: number;
    };
    expect(strip.h).toBeLessThanOrEqual(56);
  });

  it('labels a missing source in words and notes what cannot be drawn exactly', () => {
    const scene = buildScene(sceneInput());
    const texts = scene.ops.filter((o) => o.op === 'text').map((o) => (o as { text: string }).text);
    expect(texts).toContain('Source missing');
    expect(scene.notes).toEqual([]);
    const withMath = buildScene(
      sceneInput({
        blocksFor: (i) => (i.id === 'card-1' ? [{ kind: 'p', text: '$x$', math: true }] : null),
      }),
    );
    expect(withMath.notes).toContain('maths_as_latex');
    const noImage = buildScene(sceneInput({ imageFor: () => null }));
    expect(noImage.notes).toContain('image_unavailable');
  });

  it('exports only a selection, or only what meets the view', () => {
    const selected = buildScene(sceneInput({ only: new Set(['card-1', 'card-2']) }));
    expect(selected.itemCount).toBe(2);
    expect(selected.ops.filter((o) => o.op === 'line')).toHaveLength(1);
    const view = buildScene(sceneInput({ view: { x: 600, y: -20, width: 400, height: 200 } }));
    expect(view.itemCount).toBe(1);
  });

  it('has bounds that hold everything', () => {
    const scene = buildScene(sceneInput());
    expect(scene.bounds.x).toBeLessThan(0);
    expect(scene.bounds.width).toBeGreaterThan(960);
    // Down to the card at y 600 (140 tall) and the margin below it.
    expect(scene.bounds.height).toBeGreaterThan(800);
  });
});

describe('SVG', () => {
  const svg = (over: Partial<SceneInput> = {}) =>
    sceneToSvg(buildScene(sceneInput(over)), { background: '#ffffff', title: 'Fixture canvas' });

  it('matches the golden file and is identical every time', () => {
    const out = svg();
    matchesGolden('fixture.svg', out);
    expect(svg()).toBe(out);
    const { items, connectors } = fixture();
    expect(svg({ items: [...items].reverse(), connectors: [...connectors].reverse() })).toBe(out);
  });

  it('escapes card text, so a script tag in a card is inert, and carries no script or outside reference', () => {
    const hostile = '<script>alert(1)</script> & <img src=x onerror=alert(2)> "q"';
    const out = svg({
      items: [item({ id: 'x', textPreview: hostile, x: 0, y: 0, width: 600, height: 300 })],
      connectors: [],
    });
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).toContain('&lt;script&gt;');
    // No event handler on any element; the text "onerror=" stays text inside an escaped body.
    expect(out).not.toMatch(/<[^>]*\son[a-z]+=/i);
    // The only address is the SVG namespace on the root element.
    expect(out.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:\/\//);
    // Only image data URIs are written as images.
    const evil = sceneToSvg(
      {
        bounds: { x: 0, y: 0, width: 10, height: 10 },
        ops: [{ op: 'image', x: 0, y: 0, w: 5, h: 5, src: 'https://example.com/a.png' }],
        notes: [],
        itemCount: 1,
      },
      { background: null, title: 't' },
    );
    expect(evil).not.toContain('example.com');
    expect(evil).not.toContain('<image');
    expect(escapeXml('a<b>&"\'')).toBe('a&lt;b&gt;&amp;&quot;&#39;');
  });

  it('can have a transparent background', () => {
    const out = sceneToSvg(buildScene(sceneInput()), { background: null, title: 'T' });
    expect(out).not.toMatch(/<rect[^>]*fill="#ffffff"\/>\n<rect/);
    expect(out.split('\n')[3]).not.toContain('width="1000"');
  });
});

describe('Markdown outline', () => {
  it('matches the golden file and is identical every time', () => {
    const out = canvasToMarkdown(markdownInput());
    matchesGolden('fixture.md', out);
    expect(canvasToMarkdown(markdownInput())).toBe(out);
    const input = markdownInput();
    expect(
      canvasToMarkdown({
        ...input,
        items: [...input.items].reverse(),
        connectors: [...input.connectors].reverse(),
      }),
    ).toBe(out);
  });

  it('lists sections in reading order with their cards, then Unsorted, then Connections', () => {
    const out = canvasToMarkdown(markdownInput());
    const at = (s: string) => out.indexOf(s);
    expect(at('## Methods')).toBeGreaterThan(0);
    expect(at('## Methods')).toBeLessThan(at('## Parked ideas'));
    expect(at('## Parked ideas')).toBeLessThan(at('## Unsorted'));
    expect(at('## Unsorted')).toBeLessThan(at('## Connections'));
    expect(out).toContain('*(collapsed, 2 cards)*');
    expect(out).not.toContain('Hidden one');
    expect(out).toContain('- “A passage whose annotation was deleted.” (source missing)');
    expect(out).toContain(
      '  - Source: Vaswani, 2017, p. 5 — [Open in Notebarn](notebarn://item/paper-1?page=5&annotation=ann-1)',
    );
    expect(out).toContain('- The sample was drawn at random from three clinics. -> Second card');
    expect(out).toContain('(then)');
  });

  it('cannot carry live HTML: a script tag in a card is escaped', () => {
    const input = markdownInput();
    const out = canvasToMarkdown({
      ...input,
      items: [item({ id: 'x', textPreview: 'Hi <script>alert(1)</script> there', x: 0, y: 0 })],
      connectors: [],
    });
    expect(out).not.toMatch(/(^|[^\\])<script/);
    expect(out).toContain('\\<script\\>');
    expect(escapeMarkdown('*a* _b_ [c](d) # e')).toBe('\\*a\\* \\_b\\_ \\[c\\](d) \\# e');
    expect(neutraliseHtml('x <b>y</b> 1 < 2')).toBe('x \\<b>y\\</b> 1 < 2');
  });

  it('converts a card document with the existing converter', () => {
    const input = markdownInput();
    const out = canvasToMarkdown({
      ...input,
      items: [item({ id: 'x', x: 0, y: 0 })],
      connectors: [],
      docFor: () => ({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' and plain' },
            ],
          },
        ],
      }),
    });
    expect(out).toContain('- **Bold** and plain');
  });
});

describe('a canvas of 5,000 cards (reported)', () => {
  it('builds the scene, the SVG and the outline in a few seconds', () => {
    const data = generateBenchCanvas(20_261_121, 5000, 3500);
    const items = data.items.map((g, n) =>
      item({
        id: g.id,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.height,
        textPreview: g.text,
        orderKey: `a${String(n).padStart(5, '0')}`,
      }),
    );
    const connectors = data.connectors.map((c) =>
      connector(c.id, (items[c.from] as CanvasItem).id, (items[c.to] as CanvasItem).id),
    );
    const t0 = performance.now();
    const scene = buildScene({ items, connectors });
    const t1 = performance.now();
    const svg = sceneToSvg(scene, { background: '#ffffff', title: 'Big' });
    const t2 = performance.now();
    const md = canvasToMarkdown({ canvasName: 'Big', items, connectors });
    const t3 = performance.now();
    console.info(
      `[perf] 5,000 cards: scene ${(t1 - t0).toFixed(0)} ms (${scene.ops.length.toLocaleString()} operations), svg ${(t2 - t1).toFixed(0)} ms (${(svg.length / 1e6).toFixed(1)} MB), markdown ${(t3 - t2).toFixed(0)} ms (${(md.length / 1e6).toFixed(1)} MB)`,
    );
    expect(scene.itemCount).toBe(5000);
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(md).toContain('## Unsorted');
    expect(t3 - t0).toBeLessThan(15_000);
  });
});

describe('picture size', () => {
  it('keeps the requested scale when it fits and lowers it, and says so, when it does not', async () => {
    const { planRaster, pdfPageSize, MAX_RASTER_SIDE, MAX_RASTER_PIXELS } = await import(
      './raster'
    );
    const small = planRaster(1000, 800, 2);
    expect(small).toMatchObject({
      scale: 2,
      lowered: false,
      tooLarge: false,
      width: 2000,
      height: 1600,
    });
    const big = planRaster(8000, 6000, 3);
    expect(big.lowered).toBe(true);
    expect(big.scale).toBeLessThan(3);
    expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(MAX_RASTER_SIDE);
    expect(big.width * big.height).toBeLessThanOrEqual(MAX_RASTER_PIXELS);
    // A canvas like the 5,000-card benchmark (about 32,000 by 13,000 units) at 1x.
    const huge = planRaster(32_000, 13_000, 1);
    expect(huge.lowered).toBe(true);
    expect(huge.tooLarge).toBe(false);
    expect(huge.width).toBeLessThanOrEqual(MAX_RASTER_SIDE);
    expect(huge.width * huge.height).toBeLessThanOrEqual(MAX_RASTER_PIXELS);
    expect(planRaster(2_000_000, 100, 1).tooLarge).toBe(true);
    expect(pdfPageSize(1016, 836)).toEqual({ width: 1016, height: 836 });
    expect(pdfPageSize(40_000, 10_000)).toEqual({ width: 14_400, height: 3600 });
  });
});

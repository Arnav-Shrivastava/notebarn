// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { CanvasItem } from '../generated/types';
import {
  type ArrangeInput,
  type ArrangeMember,
  arrange,
  arrangeGrid,
  arrangeList,
  arrangeMindMap,
} from './arrange';
import {
  deleteSectionChange,
  sectionTitleChange,
  setRectsAndParentsChange,
  styleChange,
} from './edits';
import {
  ARRANGE_GAP,
  connectorEndRect,
  displayRect,
  hiddenByCollapse,
  inSectionHeader,
  isCollapsedSection,
  membersOf,
  planMembership,
  SECTION_COLLAPSED_HEIGHT,
  SECTION_HEADER_HEIGHT,
  SECTION_PADDING,
  sectionAt,
} from './sections';
import { SpatialIndex } from './spatial-index';
import {
  MIN_CLUSTER_SIZE,
  planAccept,
  type SuggestionInput,
  type SuggestionItem,
  suggestionId,
  suggestLayouts,
} from './suggestions';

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
    width: 200,
    height: 100,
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

function section(id: string, over: Partial<CanvasItem> = {}): CanvasItem {
  return item({
    id,
    itemType: 'section',
    x: 0,
    y: 0,
    width: 600,
    height: 400,
    content: id,
    ...over,
  });
}

function asMap(items: CanvasItem[]): Map<string, CanvasItem> {
  return new Map(items.map((i) => [i.id, i]));
}

describe('sections: collapse and display', () => {
  it('a collapsed section is a short strip and keeps its stored height', () => {
    const open = section('s');
    const closed = section('s', { style: '{"collapsed":true}' });
    expect(isCollapsedSection(open)).toBe(false);
    expect(isCollapsedSection(closed)).toBe(true);
    expect(displayRect(open).height).toBe(400);
    expect(displayRect(closed).height).toBe(SECTION_COLLAPSED_HEIGHT);
    expect(closed.height).toBe(400);
    // A short section is never made taller by collapsing.
    expect(displayRect(section('t', { height: 30, style: '{"collapsed":true}' })).height).toBe(30);
    // Only sections collapse.
    expect(isCollapsedSection(item({ id: 'c', style: '{"collapsed":true}' }))).toBe(false);
  });

  it('hides exactly the members of collapsed sections', () => {
    const items = asMap([
      section('open'),
      section('closed', { style: '{"collapsed":true}' }),
      item({ id: 'a', parentItemId: 'open' }),
      item({ id: 'b', parentItemId: 'closed' }),
      item({ id: 'c', parentItemId: 'closed' }),
      item({ id: 'free' }),
    ]);
    const hidden = hiddenByCollapse(items);
    expect([...hidden.keys()].sort()).toEqual(['b', 'c']);
    expect(hidden.get('b')).toBe('closed');
    expect(membersOf(items.values(), 'closed').map((m) => m.id)).toEqual(['b', 'c']);
    expect(hiddenByCollapse(asMap([section('s'), item({ id: 'x', parentItemId: 's' })])).size).toBe(
      0,
    );
  });

  it('draws a connector end at the section edge when its card is hidden', () => {
    const items = asMap([
      section('closed', { x: 100, y: 100, style: '{"collapsed":true}' }),
      item({ id: 'b', parentItemId: 'closed', x: 150, y: 200 }),
      item({ id: 'free', x: 900, y: 0 }),
    ]);
    const hidden = hiddenByCollapse(items);
    const hiddenEnd = connectorEndRect(items.get('b') as CanvasItem, items, hidden);
    expect(hiddenEnd).toEqual(displayRect(items.get('closed') as CanvasItem));
    const freeEnd = connectorEndRect(items.get('free') as CanvasItem, items, hidden);
    expect(freeEnd).toEqual({ x: 900, y: 0, width: 200, height: 100 });
  });

  it('only the title strip of an open section takes clicks; a collapsed one is all strip', () => {
    const open = section('s');
    expect(inSectionHeader(open, { x: 10, y: 10 })).toBe(true);
    expect(inSectionHeader(open, { x: 10, y: SECTION_HEADER_HEIGHT + 20 })).toBe(false);
    expect(inSectionHeader(open, { x: 700, y: 10 })).toBe(false);
    const closed = section('s', { style: '{"collapsed":true}' });
    expect(inSectionHeader(closed, { x: 10, y: SECTION_COLLAPSED_HEIGHT - 1 })).toBe(true);
  });
});

describe('sections: membership', () => {
  const sections = [
    section('big', { x: 0, y: 0, width: 800, height: 600, orderKey: 'a1' }),
    section('small', { x: 100, y: 100, width: 300, height: 300, orderKey: 'a2' }),
    section('shut', { x: 1000, y: 0, width: 300, height: 300, style: '{"collapsed":true}' }),
  ];
  const items = asMap(sections);
  const index = new SpatialIndex();
  index.load(sections.map((s) => ({ id: s.id, ...displayRect(s) })));
  const find = (p: { x: number; y: number }, ignore: ReadonlySet<string>) =>
    sectionAt(items, index.hit(p), ignore);

  it('the topmost open section under a point holds the card', () => {
    expect(find({ x: 200, y: 200 }, new Set())?.id).toBe('small');
    expect(find({ x: 600, y: 500 }, new Set())?.id).toBe('big');
    expect(find({ x: 1200, y: 20 }, new Set())).toBeNull();
    expect(find({ x: 5000, y: 5000 }, new Set())).toBeNull();
  });

  it('sets the section when a card is moved in and clears it when it is moved out', () => {
    const inside = item({ id: 'a', x: 0, y: 0 });
    const member = item({ id: 'b', parentItemId: 'small', x: 120, y: 120 });
    const plan = planMembership(
      [inside, member],
      new Map([
        ['a', { x: 150, y: 150, width: 100, height: 60 }],
        ['b', { x: 2000, y: 2000, width: 100, height: 60 }],
      ]),
      find,
    );
    expect(plan.parents.get('a')).toBe('small');
    expect(plan.parents.get('b')).toBeNull();
    expect(plan.refused).toEqual([]);
  });

  it('changes nothing when the section stays the same', () => {
    const member = item({ id: 'b', parentItemId: 'small', x: 120, y: 120 });
    const plan = planMembership(
      [member],
      new Map([['b', { x: 140, y: 140, width: 100, height: 60 }]]),
      find,
    );
    expect(plan.parents.size).toBe(0);
  });

  it('leaves cards carried by their section alone', () => {
    const member = item({ id: 'b', parentItemId: 'small', x: 120, y: 120 });
    const plan = planMembership(
      [member],
      new Map([['b', { x: 3000, y: 3000, width: 100, height: 60 }]]),
      find,
      new Set(['b']),
    );
    expect(plan.parents.size).toBe(0);
  });

  it('refuses a section dropped inside another section, and never gives a section a parent', () => {
    const moving = section('other', { x: 2000, y: 2000 });
    const plan = planMembership(
      [moving],
      new Map([['other', { x: 150, y: 150, width: 200, height: 150 }]]),
      find,
    );
    expect(plan.refused).toEqual(['other']);
    expect(plan.parents.size).toBe(0);
    const free = planMembership(
      [moving],
      new Map([['other', { x: 4000, y: 4000, width: 200, height: 150 }]]),
      find,
    );
    expect(free.refused).toEqual([]);
  });

  it('ignores a moving section when looking for the section under a card', () => {
    const slider = section('small');
    const card = item({ id: 'a' });
    const plan = planMembership(
      [slider, card],
      new Map([
        ['small', { x: 3000, y: 3000, width: 300, height: 300 }],
        ['a', { x: 150, y: 150, width: 100, height: 60 }],
      ]),
      find,
    );
    // "small" is on its way elsewhere, so the card falls to "big", which is not moving.
    expect(plan.parents.get('a')).toBe('big');
  });
});

describe('sections: edit steps', () => {
  it('stores a colour and the collapsed flag in the style, keeping other keys', () => {
    const s = section('s', { style: '{"layout":"grid"}' });
    const collapsed = styleChange([s], { collapsed: true }, 'collapse');
    expect(collapsed.items[0]?.after?.style).toBe('{"layout":"grid","collapsed":true}');
    const coloured = styleChange([s], { color: 'green' }, 'edit_item');
    expect(JSON.parse(coloured.items[0]?.after?.style ?? '{}')).toEqual({
      layout: 'grid',
      color: 'green',
    });
    const cleared = styleChange(
      [section('t', { style: '{"color":"green"}' })],
      { color: undefined },
      'edit_item',
    );
    expect(cleared.items[0]?.after?.style).toBeNull();
    // A step that changes nothing is empty.
    expect(styleChange([s], { layout: 'grid' }, 'edit_item').items).toEqual([]);
  });

  it('retitles a section', () => {
    const change = sectionTitleChange(section('s'), '  Methods  ');
    expect(change.items[0]?.after?.content).toBe('Methods');
  });

  it('moves cards and changes their section in one step', () => {
    const a = item({ id: 'a' });
    const b = item({ id: 'b', parentItemId: 's' });
    const change = setRectsAndParentsChange(
      [a, b],
      new Map([['a', { x: 5, y: 6, width: 200, height: 100 }]]),
      new Map<string, string | null>([
        ['a', 's'],
        ['b', null],
      ]),
      'move',
    );
    expect(change.items).toHaveLength(2);
    expect(change.items.find((r) => r.id === 'a')?.after).toMatchObject({
      x: 5,
      y: 6,
      parentItemId: 's',
    });
    expect(change.items.find((r) => r.id === 'b')?.after?.parentItemId).toBeNull();
  });

  it('deleting a section can keep or remove its cards, and never removes a locked one', () => {
    const s = section('s');
    const a = item({ id: 'a', parentItemId: 's' });
    const locked = item({ id: 'l', parentItemId: 's', isLocked: true });
    const keep = deleteSectionChange(s, [a, locked], 'keep');
    expect(keep.items.filter((r) => r.after === null).map((r) => r.id)).toEqual(['s']);
    expect(keep.items.filter((r) => r.after).map((r) => r.after?.parentItemId)).toEqual([
      null,
      null,
    ]);
    const all = deleteSectionChange(s, [a, locked], 'delete');
    expect(
      all.items
        .filter((r) => r.after === null)
        .map((r) => r.id)
        .sort(),
    ).toEqual(['a', 's']);
    expect(all.items.find((r) => r.id === 'l')?.after?.parentItemId).toBeNull();
  });
});

function member(
  id: string,
  x: number,
  y: number,
  over: Partial<ArrangeMember> = {},
): ArrangeMember {
  return { id, x, y, width: 200, height: 100, locked: false, ...over };
}

const SECTION = { x: 1000, y: 500, width: 700, height: 500 };

describe('arrange: grid', () => {
  const members = [
    member('c', 300, 20),
    member('a', 10, 10),
    member('d', 20, 300),
    member('b', 40, 12),
    member('e', 500, 310),
  ];

  it('chooses the columns from the section width and fills them in reading order', () => {
    const r = arrangeGrid({ section: SECTION, members });
    expect(r.status).toBe('ok');
    // 700 - 2 * 24 padding = 652 wide: two columns of 200 with 24 between fit, three do not.
    expect(Math.floor((700 - 2 * SECTION_PADDING + ARRANGE_GAP) / (200 + ARRANGE_GAP))).toBe(3);
    const at = (id: string) => r.rects.get(id) as { x: number; y: number };
    const left = SECTION.x + SECTION_PADDING;
    const top = SECTION.y + SECTION_HEADER_HEIGHT + SECTION_PADDING;
    expect(at('a')).toMatchObject({ x: left, y: top });
    expect(at('b').x).toBe(left + 224);
    expect(at('c').x).toBe(left + 448);
    expect(at('d')).toMatchObject({ x: left, y: top + 124 });
    expect(at('e').x).toBe(left + 224);
  });

  it('fits the section to the cards and keeps its top left corner', () => {
    const r = arrangeGrid({ section: SECTION, members });
    expect(r.section.x).toBe(SECTION.x);
    expect(r.section.y).toBe(SECTION.y);
    const right = Math.max(...[...r.rects.values()].map((m) => m.x + m.width));
    const bottom = Math.max(...[...r.rects.values()].map((m) => m.y + m.height));
    expect(r.section.width).toBe(right + SECTION_PADDING - SECTION.x);
    expect(r.section.height).toBe(bottom + SECTION_PADDING - SECTION.y);
  });

  it('gives the same result whatever order the cards arrive in', () => {
    const one = arrangeGrid({ section: SECTION, members });
    const two = arrangeGrid({ section: SECTION, members: [...members].reverse() });
    expect(new Map(two.rects)).toEqual(new Map(one.rects));
    expect(two.section).toEqual(one.section);
    // The same input twice, byte for byte.
    expect(JSON.stringify([...arrangeGrid({ section: SECTION, members }).rects])).toBe(
      JSON.stringify([...arrangeGrid({ section: SECTION, members }).rects]),
    );
  });

  it('leaves locked cards where they are, reports them and arranges around them', () => {
    const withLocked = [...members, member('z', 1000 + 24, 500 + 40 + 24, { locked: true })];
    const r = arrangeGrid({ section: SECTION, members: withLocked });
    expect(r.locked).toEqual(['z']);
    expect(r.rects.has('z')).toBe(false);
    const lockedBox = { x: 1024, y: 564, width: 200, height: 100 };
    for (const [, box] of r.rects) {
      const overlap =
        box.x < lockedBox.x + lockedBox.width &&
        box.x + box.width > lockedBox.x &&
        box.y < lockedBox.y + lockedBox.height &&
        box.y + box.height > lockedBox.y;
      expect(overlap).toBe(false);
    }
    // The locked card is inside the fitted section.
    expect(r.section.width).toBeGreaterThanOrEqual(1224 - SECTION.x);
  });

  it('does nothing for a section with no cards, or only locked ones', () => {
    expect(arrangeGrid({ section: SECTION, members: [] }).status).toBe('empty');
    const onlyLocked = arrangeGrid({
      section: SECTION,
      members: [member('l', 0, 0, { locked: true })],
    });
    expect(onlyLocked.status).toBe('empty');
    expect(onlyLocked.rects.size).toBe(0);
    expect(onlyLocked.section).toEqual(SECTION);
    expect(onlyLocked.locked).toEqual(['l']);
  });
});

describe('arrange: list', () => {
  const members = [member('b', 0, 200), member('a', 0, 0), member('c', 0, 400, { height: 60 })];

  it('stacks the cards in one column in reading order', () => {
    const r = arrangeList({ section: SECTION, members }, 'column');
    const left = SECTION.x + SECTION_PADDING;
    const top = SECTION.y + SECTION_HEADER_HEIGHT + SECTION_PADDING;
    expect(r.rects.get('a')).toMatchObject({ x: left, y: top });
    expect(r.rects.get('b')).toMatchObject({ x: left, y: top + 124 });
    expect(r.rects.get('c')).toMatchObject({ x: left, y: top + 248 });
    expect(r.section.width).toBe(200 + SECTION_PADDING * 2);
  });

  it('lines the cards up in one row', () => {
    const r = arrangeList({ section: SECTION, members }, 'row');
    const left = SECTION.x + SECTION_PADDING;
    const top = SECTION.y + SECTION_HEADER_HEIGHT + SECTION_PADDING;
    expect(r.rects.get('a')).toMatchObject({ x: left, y: top });
    expect(r.rects.get('b')).toMatchObject({ x: left + 224, y: top });
    expect(r.rects.get('c')).toMatchObject({ x: left + 448, y: top });
  });

  it('steps over a locked card', () => {
    const locked = member(
      'z',
      SECTION.x + SECTION_PADDING,
      SECTION.y + 40 + SECTION_PADDING + 110,
      {
        locked: true,
      },
    );
    const r = arrangeList({ section: SECTION, members: [...members, locked] }, 'column');
    const second = r.rects.get('b') as { y: number };
    expect(second.y).toBeGreaterThanOrEqual(locked.y + locked.height + ARRANGE_GAP);
    expect(r.locked).toEqual(['z']);
  });
});

describe('arrange: mind map', () => {
  // A hub "h" joined to x, y and z; x is joined to leaf "x1". "far" and "far2" are joined to
  // each other only. "solo" has no connector.
  const members = [
    member('h', 0, 0),
    member('x', 300, 0),
    member('y', 300, 150),
    member('z', 300, 300),
    member('x1', 600, 0),
    member('far', 0, 700),
    member('far2', 300, 700),
    member('solo', 900, 900),
  ];
  const links = [
    { from: 'h', to: 'x' },
    { from: 'h', to: 'y' },
    { from: 'z', to: 'h' },
    { from: 'x', to: 'x1' },
    { from: 'far', to: 'far2' },
  ];
  const input: ArrangeInput = { section: SECTION, members, links };

  it('says so and changes nothing when no connector joins the cards', () => {
    const r = arrangeMindMap({ section: SECTION, members, links: [] });
    expect(r.status).toBe('no_connectors');
    expect(r.rects.size).toBe(0);
    expect(r.section).toEqual(SECTION);
    // A connector to something that is not in the section does not count either.
    expect(
      arrangeMindMap({ section: SECTION, members, links: [{ from: 'h', to: 'outside' }] }).status,
    ).toBe('no_connectors');
  });

  it('roots the tree at the card with the most connections and spreads it left to right', () => {
    const r = arrangeMindMap(input);
    expect(r.status).toBe('ok');
    const at = (id: string) => r.rects.get(id) as { x: number; y: number; height: number };
    const left = SECTION.x + SECTION_PADDING;
    expect(at('h').x).toBe(left);
    // Children are one column to the right; their child one column further.
    expect(at('x').x).toBe(left + 200 + 64);
    expect(at('y').x).toBe(at('x').x);
    expect(at('z').x).toBe(at('x').x);
    expect(at('x1').x).toBe(left + 2 * (200 + 64));
    // Siblings are stacked in reading order, and the parent sits in the middle of its children.
    expect(at('x').y).toBeLessThan(at('y').y);
    expect(at('y').y).toBeLessThan(at('z').y);
    expect(at('h').y + at('h').height / 2).toBeCloseTo(at('y').y + at('y').height / 2, 5);
  });

  it('uses the selected card as the root when it is a member', () => {
    const r = arrangeMindMap({ ...input, rootId: 'x1' });
    const left = SECTION.x + SECTION_PADDING;
    expect((r.rects.get('x1') as { x: number }).x).toBe(left);
    expect((r.rects.get('x') as { x: number }).x).toBe(left + 264);
    expect((r.rects.get('h') as { x: number }).x).toBe(left + 2 * 264);
  });

  it('puts a separate group below the first tree and unconnected cards in a row at the bottom', () => {
    const r = arrangeMindMap(input);
    const at = (id: string) => r.rects.get(id) as { x: number; y: number; height: number };
    const treeBottom = Math.max(
      ...['h', 'x', 'y', 'z', 'x1'].map((id) => at(id).y + at(id).height),
    );
    expect(at('far').y).toBeGreaterThan(treeBottom);
    expect(at('far2').y).toBeGreaterThan(treeBottom);
    expect(at('solo').y).toBeGreaterThan(Math.max(at('far').y, at('far2').y));
    // No two cards overlap.
    const boxes = [...r.rects.values()];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i] as { x: number; y: number; width: number; height: number };
        const b = boxes[j] as typeof a;
        const overlap =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlap, `${i} and ${j}`).toBe(false);
      }
    }
  });

  it('is the same every time, whatever order the cards and connectors arrive in', () => {
    const one = arrangeMindMap(input);
    const two = arrangeMindMap({
      section: SECTION,
      members: [...members].reverse(),
      links: [...links].reverse(),
    });
    expect(new Map(two.rects)).toEqual(new Map(one.rects));
    expect(two.section).toEqual(one.section);
  });

  it('keeps locked cards where they are and reports them', () => {
    const r = arrangeMindMap({
      ...input,
      members: members.map((m) => (m.id === 'y' ? { ...m, locked: true } : m)),
    });
    expect(r.rects.has('y')).toBe(false);
    expect(r.locked).toEqual(['y']);
  });

  it('runs by name', () => {
    expect(arrange('grid', input).rects.size).toBe(8);
    expect(arrange('list', input).rects.size).toBe(8);
    expect(arrange('row', input).rects.size).toBe(8);
    expect(arrange('mindmap', input).rects.size).toBe(8);
  });
});

function tagged(id: string, x = 0, y = 0, over: Partial<SuggestionItem> = {}): SuggestionItem {
  return {
    id,
    x,
    y,
    width: 200,
    height: 100,
    itemType: 'reference',
    parentItemId: null,
    isLocked: false,
    ...over,
  };
}

describe('suggestions', () => {
  // Fixture with known answers: four papers share "attention", three share "ocean" (one of those
  // also "attention"), two are linked to each other, one connector chain of three, one loner.
  const items: SuggestionItem[] = [
    tagged('p1', 0, 0),
    tagged('p2', 300, 0),
    tagged('p3', 600, 0),
    tagged('p4', 900, 0),
    tagged('o1', 0, 400),
    tagged('o2', 300, 400),
    tagged('o3', 600, 400),
    tagged('k1', 0, 800, { itemType: 'card' }),
    tagged('k2', 300, 800, { itemType: 'card' }),
    tagged('k3', 600, 800, { itemType: 'card' }),
    tagged('loner', 5000, 5000, { itemType: 'card' }),
    tagged('sec', 0, 0, { itemType: 'section' }),
    tagged('inside', 0, 0, { parentItemId: 'sec' }),
    tagged('locked', 0, 0, { isLocked: true }),
  ];
  const signals = [
    { itemId: 'p1', tags: ['attention'], linkedItemIds: ['p2'] },
    { itemId: 'p2', tags: ['attention'], linkedItemIds: ['p1', 'p3'] },
    { itemId: 'p3', tags: ['attention'], linkedItemIds: ['p2'] },
    { itemId: 'p4', tags: ['attention', 'ocean'], linkedItemIds: [] },
    { itemId: 'o1', tags: ['ocean'], linkedItemIds: [] },
    { itemId: 'o2', tags: ['ocean'], linkedItemIds: [] },
    { itemId: 'o3', tags: ['ocean'], linkedItemIds: [] },
    { itemId: 'inside', tags: ['attention'], linkedItemIds: [] },
    { itemId: 'locked', tags: ['attention'], linkedItemIds: [] },
  ];
  const connectors = [
    { fromItemId: 'k1', toItemId: 'k2' },
    { fromItemId: 'k2', toItemId: 'k3' },
  ];
  const base: SuggestionInput = { items, connectors, signals, dismissed: new Set() };

  it('groups cards by shared tag, by links and by connectors, each at least three strong', () => {
    const { open, rejected } = suggestLayouts(base);
    expect(rejected).toEqual([]);
    const byMembers = open.map((s) => s.memberIds.join(','));
    // "attention" is held by p1..p4; "ocean" by p4, o1..o3 but p4 is already taken by the larger group.
    expect(byMembers).toContain('p1,p2,p3,p4');
    expect(byMembers).toContain('o1,o2,o3');
    expect(byMembers).toContain('k1,k2,k3');
    expect(open).toHaveLength(3);
    for (const s of open) expect(s.memberIds.length).toBeGreaterThanOrEqual(MIN_CLUSTER_SIZE);
  });

  it('never suggests sections, cards already in a section, locked cards or cards with no peers', () => {
    const everyone = suggestLayouts(base).open.flatMap((s) => s.memberIds);
    for (const id of ['sec', 'inside', 'locked', 'loner']) expect(everyone).not.toContain(id);
    expect(new Set(everyone).size).toBe(everyone.length);
  });

  it('states the reason as numbers: shared tags, linked pairs, connected pairs', () => {
    const { open } = suggestLayouts(base);
    const attention = open.find((s) => s.memberIds.includes('p1')) as (typeof open)[number];
    expect(attention.title).toBe('attention');
    expect(attention.reason).toEqual({
      size: 4,
      tags: [{ name: 'attention', count: 4 }],
      linkedPairs: 2,
      connectedPairs: 0,
    });
    const chain = open.find((s) => s.memberIds.includes('k1')) as (typeof open)[number];
    expect(chain.title).toBeNull();
    expect(chain.reason).toEqual({ size: 3, tags: [], linkedPairs: 0, connectedPairs: 2 });
    const ocean = open.find((s) => s.memberIds.includes('o1')) as (typeof open)[number];
    expect(ocean.title).toBe('ocean');
    expect(ocean.reason.tags).toEqual([{ name: 'ocean', count: 3 }]);
  });

  it('is deterministic: same input, same output, whatever the order of the lists', () => {
    const one = suggestLayouts(base);
    const two = suggestLayouts({
      ...base,
      items: [...items].reverse(),
      signals: [...signals].reverse(),
      connectors: [...connectors].reverse(),
    });
    expect(two).toEqual(one);
    expect(JSON.stringify(suggestLayouts(base))).toBe(JSON.stringify(one));
  });

  it('remembers a rejection by the members of the group, and offers it again if the group changes', () => {
    const first = suggestLayouts(base).open.find((s) => s.memberIds.includes('o1')) as {
      id: string;
    };
    expect(first.id).toBe(suggestionId(['o1', 'o2', 'o3']));
    const dismissed = suggestLayouts({ ...base, dismissed: new Set([first.id]) });
    expect(dismissed.open.map((s) => s.id)).not.toContain(first.id);
    expect(dismissed.rejected.map((s) => s.id)).toEqual([first.id]);
    // The other suggestions do not change when one is rejected.
    expect(dismissed.open).toHaveLength(2);
    // Restoring it (an empty set) brings the same suggestion back.
    expect(suggestLayouts({ ...base, dismissed: new Set() }).open.map((s) => s.id)).toContain(
      first.id,
    );
    // A different set of members is a different suggestion.
    const grown = suggestLayouts({
      ...base,
      items: [...items, tagged('o4', 900, 400)],
      signals: [...signals, { itemId: 'o4', tags: ['ocean'], linkedItemIds: [] }],
      dismissed: new Set([first.id]),
    });
    expect(grown.open.some((s) => s.memberIds.includes('o4'))).toBe(true);
  });

  it('skips groups that are too small or too large to mean anything', () => {
    const few = suggestLayouts({
      ...base,
      items: items.slice(0, 2),
      signals: signals.slice(0, 2),
      connectors: [],
    });
    expect(few.open).toEqual([]);
    const crowd = Array.from({ length: 60 }, (_, n) => tagged(`m${n}`));
    const crowded = suggestLayouts({
      items: crowd,
      connectors: [],
      signals: crowd.map((c) => ({ itemId: c.id, tags: ['everything'], linkedItemIds: [] })),
      dismissed: new Set(),
    });
    expect(crowded.open).toEqual([]);
  });

  it('plans an accept: a section at a free place with the members in a grid', () => {
    const members = ['o1', 'o2', 'o3'].map(
      (id) => items.find((i) => i.id === id) as SuggestionItem,
    );
    const taken = items
      .filter((i) => !members.includes(i))
      .map((i) => ({ x: i.x, y: i.y, width: i.width, height: i.height }));
    const plan = planAccept(members, taken);
    expect(plan).not.toBeNull();
    const p = plan as NonNullable<typeof plan>;
    expect(p.rects.size).toBe(3);
    for (const box of p.rects.values()) {
      expect(box.x).toBeGreaterThanOrEqual(p.section.x);
      expect(box.y).toBeGreaterThanOrEqual(p.section.y + SECTION_HEADER_HEIGHT);
      expect(box.x + box.width).toBeLessThanOrEqual(p.section.x + p.section.width);
      expect(box.y + box.height).toBeLessThanOrEqual(p.section.y + p.section.height);
    }
    // The section does not sit on anything that stays where it is.
    for (const t of taken) {
      const overlap =
        p.section.x < t.x + t.width &&
        p.section.x + p.section.width > t.x &&
        p.section.y < t.y + t.height &&
        p.section.y + p.section.height > t.y;
      expect(overlap).toBe(false);
    }
    expect(planAccept([], [])).toBeNull();
    expect(
      JSON.stringify([...(planAccept(members, taken) as NonNullable<typeof plan>).rects]),
    ).toBe(JSON.stringify([...p.rects]));
  });
});

describe('performance at 5,000 items (reported, not asserted tightly)', () => {
  it('arranges a 500-card section and runs suggestions over 5,000 items quickly', () => {
    const cards: ArrangeMember[] = Array.from({ length: 500 }, (_, n) =>
      member(`c${String(n).padStart(4, '0')}`, (n % 25) * 230, Math.floor(n / 25) * 130),
    );
    const links = Array.from({ length: 450 }, (_, n) => ({
      from: `c${String(n).padStart(4, '0')}`,
      to: `c${String(Math.floor(n / 2) + 1).padStart(4, '0')}`,
    }));
    const t0 = performance.now();
    const grid = arrangeGrid({
      section: { x: 0, y: 0, width: 4000, height: 2000 },
      members: cards,
    });
    const t1 = performance.now();
    const map = arrangeMindMap({
      section: { x: 0, y: 0, width: 4000, height: 2000 },
      members: cards,
      links,
    });
    const t2 = performance.now();
    const many = Array.from({ length: 5000 }, (_, n) =>
      tagged(`i${String(n).padStart(4, '0')}`, n * 10, 0),
    );
    const signals = many.map((m, n) => ({
      itemId: m.id,
      tags: [`tag${n % 400}`, `tag${(n * 7) % 400}`],
      linkedItemIds: n % 3 === 0 ? [`i${String((n + 1) % 5000).padStart(4, '0')}`] : [],
    }));
    const t3 = performance.now();
    const result = suggestLayouts({
      items: many,
      connectors: [],
      signals,
      dismissed: new Set(),
    });
    const t4 = performance.now();
    console.info(
      `[perf] grid 500: ${(t1 - t0).toFixed(1)} ms, mind map 500: ${(t2 - t1).toFixed(1)} ms, suggestions over 5,000 items (${result.open.length} found): ${(t4 - t3).toFixed(1)} ms`,
    );
    expect(grid.rects.size).toBe(500);
    expect(map.rects.size).toBe(500);
    // Generous ceilings: a regression to something quadratic would blow through them.
    expect(t1 - t0).toBeLessThan(500);
    expect(t2 - t1).toBeLessThan(1000);
    expect(t4 - t3).toBeLessThan(1500);
  });
});

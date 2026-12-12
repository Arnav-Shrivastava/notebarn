// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { readingOrder } from './navigation';
import { ARRANGE_GAP, SECTION_HEADER_HEIGHT, SECTION_MIN_WIDTH, SECTION_PADDING } from './sections';
import { type Rect, rectsIntersect, unionRects } from './viewport';

/**
 * Arranging the cards of a section (prompt 4.5, R3). Pure and deterministic: the same members in
 * the same places always give the same result, whatever order they arrive in. Every function
 * returns the new box of each card it moves and the section resized to fit.
 */

export type ArrangeMode = 'grid' | 'list' | 'row' | 'mindmap';

export interface ArrangeMember extends Rect {
  id: string;
  locked: boolean;
}

export interface ArrangeLink {
  from: string;
  to: string;
}

export interface ArrangeInput {
  /** The section's box. The arrangement keeps its top left corner. */
  section: Rect;
  members: readonly ArrangeMember[];
  /** Connectors of the canvas; only those between two members matter. */
  links?: readonly ArrangeLink[];
  /** The tree root for a mind map, when it is one of the members. */
  rootId?: string | null;
}

export type ArrangeStatus = 'ok' | 'empty' | 'no_connectors';

export interface ArrangeResult {
  status: ArrangeStatus;
  /** New boxes for the cards that move. Locked cards are not in here. */
  rects: Map<string, Rect>;
  /** The section after fitting to its cards (its own box when nothing moved). */
  section: Rect;
  /** Locked cards that stayed where they were. */
  locked: string[];
}

const TREE_GAP_X = 64;
const TREE_GAP_Y = ARRANGE_GAP;

function origin(section: Rect) {
  return { x: section.x + SECTION_PADDING, y: section.y + SECTION_HEADER_HEIGHT + SECTION_PADDING };
}

function unchanged(input: ArrangeInput, status: ArrangeStatus): ArrangeResult {
  return {
    status,
    rects: new Map(),
    section: input.section,
    locked: input.members.filter((m) => m.locked).map((m) => m.id),
  };
}

/** The section box that holds every card (moved and locked) with its padding and title strip. */
function fitSection(input: ArrangeInput, rects: ReadonlyMap<string, Rect>): Rect {
  const boxes: Rect[] = [];
  for (const m of input.members) boxes.push(rects.get(m.id) ?? m);
  const all = unionRects(boxes);
  if (!all) return input.section;
  const width = Math.max(SECTION_MIN_WIDTH, all.x + all.width + SECTION_PADDING - input.section.x);
  const height = Math.max(
    SECTION_HEADER_HEIGHT + SECTION_PADDING * 2,
    all.y + all.height + SECTION_PADDING - input.section.y,
  );
  return { x: input.section.x, y: input.section.y, width, height };
}

function result(input: ArrangeInput, rects: Map<string, Rect>): ArrangeResult {
  return {
    status: 'ok',
    rects,
    section: fitSection(input, rects),
    locked: input.members.filter((m) => m.locked).map((m) => m.id),
  };
}

function hitsLocked(rect: Rect, locked: readonly Rect[]): boolean {
  const padded = {
    x: rect.x - ARRANGE_GAP / 2,
    y: rect.y - ARRANGE_GAP / 2,
    width: rect.width + ARRANGE_GAP,
    height: rect.height + ARRANGE_GAP,
  };
  return locked.some((l) => rectsIntersect(padded, l));
}

/**
 * Rows and columns of equal cells. The number of columns comes from the section's width (as many
 * cells as fit); the cell is as big as the biggest card. Cells that would sit on a locked card
 * are skipped.
 */
export function arrangeGrid(input: ArrangeInput): ArrangeResult {
  const free = readingOrder(input.members.filter((m) => !m.locked));
  if (free.length === 0) return unchanged(input, 'empty');
  const locked = input.members.filter((m) => m.locked);
  const cellW = Math.max(...free.map((m) => m.width));
  const cellH = Math.max(...free.map((m) => m.height));
  const inner = input.section.width - SECTION_PADDING * 2;
  const columns = Math.max(1, Math.floor((inner + ARRANGE_GAP) / (cellW + ARRANGE_GAP)));
  const start = origin(input.section);
  const rects = new Map<string, Rect>();
  let cell = 0;
  for (const m of free) {
    for (;;) {
      const col = cell % columns;
      const row = Math.floor(cell / columns);
      const rect = {
        x: start.x + col * (cellW + ARRANGE_GAP),
        y: start.y + row * (cellH + ARRANGE_GAP),
        width: m.width,
        height: m.height,
      };
      cell += 1;
      if (!hitsLocked({ ...rect, width: cellW, height: cellH }, locked)) {
        rects.set(m.id, rect);
        break;
      }
    }
  }
  return result(input, rects);
}

/** One column (top to bottom) or one row (left to right), in reading order. */
export function arrangeList(input: ArrangeInput, direction: 'column' | 'row'): ArrangeResult {
  const free = readingOrder(input.members.filter((m) => !m.locked));
  if (free.length === 0) return unchanged(input, 'empty');
  const locked = input.members.filter((m) => m.locked);
  const start = origin(input.section);
  const rects = new Map<string, Rect>();
  let cursor = direction === 'column' ? start.y : start.x;
  for (const m of free) {
    for (;;) {
      const rect =
        direction === 'column'
          ? { x: start.x, y: cursor, width: m.width, height: m.height }
          : { x: cursor, y: start.y, width: m.width, height: m.height };
      const blocker = locked.find((l) => rectsIntersect(rect, l));
      if (blocker) {
        // Jump past the locked card.
        cursor =
          (direction === 'column' ? blocker.y + blocker.height : blocker.x + blocker.width) +
          ARRANGE_GAP;
        continue;
      }
      rects.set(m.id, rect);
      cursor += (direction === 'column' ? m.height : m.width) + ARRANGE_GAP;
      break;
    }
  }
  return result(input, rects);
}

interface TreeNode {
  id: string;
  rect: Rect;
  children: TreeNode[];
}

/**
 * A tree laid out left to right from the connectors between the members. The root is `rootId`
 * when it is a member, otherwise the card with the most connections (ties go to reading order).
 * Cards joined to the root sit in its tree; separate groups of connected cards get their own
 * trees below it, and cards with no connector sit in a row at the bottom. With no connector
 * between members nothing moves and the status says so.
 */
export function arrangeMindMap(input: ArrangeInput): ArrangeResult {
  const memberIds = new Set(input.members.map((m) => m.id));
  const links = (input.links ?? []).filter(
    (l) => l.from !== l.to && memberIds.has(l.from) && memberIds.has(l.to),
  );
  if (input.members.length === 0) return unchanged(input, 'empty');
  if (links.length === 0) return unchanged(input, 'no_connectors');

  const free = readingOrder(input.members.filter((m) => !m.locked));
  if (free.length === 0) return unchanged(input, 'empty');
  const rank = new Map(free.map((m, n) => [m.id, n]));
  const byId = new Map(free.map((m) => [m.id, m]));
  const adjacency = new Map<string, Set<string>>();
  for (const m of free) adjacency.set(m.id, new Set());
  for (const l of links) {
    if (!byId.has(l.from) || !byId.has(l.to)) continue;
    adjacency.get(l.from)?.add(l.to);
    adjacency.get(l.to)?.add(l.from);
  }
  const byRank = (a: string, b: string) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
  const degree = (id: string) => adjacency.get(id)?.size ?? 0;

  // Connected components, each listed in reading order.
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const m of free) {
    if (seen.has(m.id)) continue;
    const component: string[] = [];
    const queue = [m.id];
    seen.add(m.id);
    while (queue.length > 0) {
      const id = queue.shift() as string;
      component.push(id);
      for (const next of [...(adjacency.get(id) ?? [])].sort(byRank)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    components.push(component.sort(byRank));
  }
  const rootOf = (component: readonly string[]): string =>
    [...component].sort((a, b) => degree(b) - degree(a) || byRank(a, b))[0] as string;

  const wanted = input.rootId && byId.has(input.rootId) ? input.rootId : null;
  const connected = components.filter((c) => c.length > 1);
  const loose = components.filter((c) => c.length === 1).map((c) => c[0] as string);
  const rootFor = (component: readonly string[]) =>
    wanted && component.includes(wanted) ? wanted : rootOf(component);
  connected.sort((a, b) => {
    const aFirst = wanted !== null && a.includes(wanted) ? 0 : 1;
    const bFirst = wanted !== null && b.includes(wanted) ? 0 : 1;
    return aFirst - bFirst || b.length - a.length || byRank(rootFor(a), rootFor(b));
  });

  const start = origin(input.section);
  const rects = new Map<string, Rect>();
  let top = start.y;

  for (const component of connected) {
    const rootId = rootFor(component);
    // Breadth-first tree: a card's parent is the first card that reached it.
    const nodes = new Map<string, TreeNode>();
    const depthOf = new Map<string, number>([[rootId, 0]]);
    const rootNode: TreeNode = {
      id: rootId,
      rect: byId.get(rootId) as Rect,
      children: [],
    };
    nodes.set(rootId, rootNode);
    const queue = [rootId];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      for (const next of [...(adjacency.get(id) ?? [])].sort(byRank)) {
        if (nodes.has(next)) continue;
        const child: TreeNode = { id: next, rect: byId.get(next) as Rect, children: [] };
        nodes.set(next, child);
        nodes.get(id)?.children.push(child);
        depthOf.set(next, (depthOf.get(id) ?? 0) + 1);
        queue.push(next);
      }
    }
    // One column per depth, as wide as its widest card.
    const columnWidth: number[] = [];
    for (const [id, depth] of depthOf) {
      columnWidth[depth] = Math.max(columnWidth[depth] ?? 0, (byId.get(id) as Rect).width);
    }
    const columnX: number[] = [];
    let x = start.x;
    for (let d = 0; d < columnWidth.length; d++) {
      columnX[d] = x;
      x += (columnWidth[d] ?? 0) + TREE_GAP_X;
    }
    const subtreeHeight = new Map<string, number>();
    const measure = (node: TreeNode): number => {
      const kids = node.children.reduce((sum, c) => sum + measure(c), 0);
      const gaps = Math.max(0, node.children.length - 1) * TREE_GAP_Y;
      const h = Math.max(node.rect.height, kids + gaps);
      subtreeHeight.set(node.id, h);
      return h;
    };
    const place = (node: TreeNode, slotTop: number, depth: number) => {
      const h = subtreeHeight.get(node.id) as number;
      rects.set(node.id, {
        x: columnX[depth] ?? start.x,
        y: slotTop + (h - node.rect.height) / 2,
        width: node.rect.width,
        height: node.rect.height,
      });
      let cursor = slotTop;
      const kidsHeight =
        node.children.reduce((sum, c) => sum + (subtreeHeight.get(c.id) as number), 0) +
        Math.max(0, node.children.length - 1) * TREE_GAP_Y;
      cursor += (h - kidsHeight) / 2;
      for (const child of node.children) {
        place(child, cursor, depth + 1);
        cursor += (subtreeHeight.get(child.id) as number) + TREE_GAP_Y;
      }
    };
    const total = measure(rootNode);
    place(rootNode, top, 0);
    top += total + TREE_GAP_Y * 2;
  }

  // Cards with no connector: one row under the trees.
  let cursor = start.x;
  for (const id of loose.sort(byRank)) {
    const m = byId.get(id) as Rect;
    rects.set(id, { x: cursor, y: top, width: m.width, height: m.height });
    cursor += m.width + ARRANGE_GAP;
  }
  return result(input, rects);
}

/** Runs one arrangement by name. */
export function arrange(mode: ArrangeMode, input: ArrangeInput): ArrangeResult {
  if (mode === 'grid') return arrangeGrid(input);
  if (mode === 'list') return arrangeList(input, 'column');
  if (mode === 'row') return arrangeList(input, 'row');
  return arrangeMindMap(input);
}

/** The `layout` word stored in a section's style for a mode. */
export function layoutOf(mode: ArrangeMode): 'grid' | 'list' | 'mindmap' {
  return mode === 'mindmap' ? 'mindmap' : mode === 'grid' ? 'grid' : 'list';
}

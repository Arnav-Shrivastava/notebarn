// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasItem } from '../generated/types';
import { compareZOrder, parseStyle } from './model';
import { type Point, type Rect, rectContainsPoint } from './viewport';

/**
 * Sections: titled, coloured, collapsible frames that hold cards. Membership is the item's
 * `parentItemId` (audit C-5.1). It is set when an item is dropped or moved so that its centre is
 * inside the section, and cleared when it is moved out. Everything here is pure.
 */

/** The title strip of a section, in world units. It is the only part of an open section that takes clicks. */
export const SECTION_HEADER_HEIGHT = 40;
/** A collapsed section draws this tall at most; its stored height is kept for when it opens. */
export const SECTION_COLLAPSED_HEIGHT = 56;
/** Space between a section's edge and the cards arranged inside it. */
export const SECTION_PADDING = 24;
/** Space between arranged cards. */
export const ARRANGE_GAP = 24;
/** The smallest width a section is fitted to. */
export const SECTION_MIN_WIDTH = 240;

export function isSection(item: Pick<CanvasItem, 'itemType'>): boolean {
  return item.itemType === 'section';
}

export function isCollapsedSection(item: Pick<CanvasItem, 'itemType' | 'style'>): boolean {
  return item.itemType === 'section' && parseStyle(item.style).collapsed === true;
}

/** Where an item is drawn and indexed: a collapsed section is a short strip, everything else its box. */
export function displayRect(
  item: Pick<CanvasItem, 'itemType' | 'style' | 'x' | 'y' | 'width' | 'height'>,
): Rect {
  const height = isCollapsedSection(item)
    ? Math.min(item.height, SECTION_COLLAPSED_HEIGHT)
    : item.height;
  return { x: item.x, y: item.y, width: item.width, height };
}

/** The live members of a section, in stacking order. */
export function membersOf(items: Iterable<CanvasItem>, sectionId: string): CanvasItem[] {
  const out: CanvasItem[] = [];
  for (const i of items) if (i.parentItemId === sectionId) out.push(i);
  return out.sort(compareZOrder);
}

/**
 * Items hidden because their section is collapsed, with the section that hides them. A member
 * whose section is not on the canvas is not hidden.
 */
export function hiddenByCollapse(items: ReadonlyMap<string, CanvasItem>): Map<string, string> {
  const collapsed = new Set<string>();
  for (const i of items.values()) if (isCollapsedSection(i)) collapsed.add(i.id);
  const hidden = new Map<string, string>();
  if (collapsed.size === 0) return hidden;
  for (const i of items.values()) {
    if (i.parentItemId && collapsed.has(i.parentItemId)) hidden.set(i.id, i.parentItemId);
  }
  return hidden;
}

/**
 * The rect an end of a connector is drawn at: the item's own box, or, when the section holding it
 * is collapsed, the section's strip (so the line runs to the section edge). `overrideOf` gives the
 * place of an item that a gesture has moved but not yet written.
 */
export function connectorEndRect(
  item: CanvasItem,
  items: ReadonlyMap<string, CanvasItem>,
  hidden: ReadonlyMap<string, string>,
  overrideOf: (item: CanvasItem) => Rect | null = () => null,
): Rect {
  const sectionId = hidden.get(item.id);
  const section = sectionId ? items.get(sectionId) : undefined;
  if (section) return overrideOf(section) ?? displayRect(section);
  return overrideOf(item) ?? displayRect(item);
}

/** Stacking for drawing and hit testing: sections sit behind everything else, then `orderKey`, then `id`. */
export function compareLayers(a: CanvasItem, b: CanvasItem): number {
  const sa = a.itemType === 'section' ? 0 : 1;
  const sb = b.itemType === 'section' ? 0 : 1;
  return sa - sb || compareZOrder(a, b);
}

/**
 * The members that go with sections being moved, and those that cannot. Members of a moving
 * section move with it, except locked ones, which stay where they are (and so leave the section).
 */
export function carriedMembers(
  items: Iterable<CanvasItem>,
  moving: readonly CanvasItem[],
): { carried: CanvasItem[]; left: CanvasItem[] } {
  const sections = new Set(moving.filter((i) => i.itemType === 'section').map((i) => i.id));
  const going = new Set(moving.map((i) => i.id));
  const carried: CanvasItem[] = [];
  const left: CanvasItem[] = [];
  if (sections.size === 0) return { carried, left };
  for (const i of items) {
    if (!i.parentItemId || !sections.has(i.parentItemId) || going.has(i.id)) continue;
    (i.isLocked ? left : carried).push(i);
  }
  return { carried, left };
}

/**
 * The topmost open section among `hitIds` (the items under a point). Collapsed sections and the
 * ids in `ignore` are skipped: a section that is itself being moved has an out-of-date box.
 */
export function sectionAt(
  items: ReadonlyMap<string, CanvasItem>,
  hitIds: Iterable<string>,
  ignore: ReadonlySet<string> = new Set(),
): CanvasItem | null {
  let top: CanvasItem | null = null;
  for (const id of hitIds) {
    const item = items.get(id);
    if (item?.itemType !== 'section' || ignore.has(id) || isCollapsedSection(item)) continue;
    if (!top || compareZOrder(item, top) > 0) top = item;
  }
  return top;
}

export function rectCentre(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

export interface MembershipPlan {
  /** New `parentItemId` for items whose section changes (`null` takes an item out of its section). */
  parents: Map<string, string | null>;
  /** Sections that were dropped inside another section, which is refused. */
  refused: string[];
}

/**
 * Works out which section each moved item belongs to after a move or a drop. `rects` holds the
 * new box of every moved item. `carried` are items that moved only because their section did:
 * their membership is left alone. `findSection` answers "which open section holds this point?".
 * A section never has a parent; one dropped inside another is listed in `refused`.
 */
export function planMembership(
  moved: readonly CanvasItem[],
  rects: ReadonlyMap<string, Rect>,
  findSection: (point: Point, ignore: ReadonlySet<string>) => CanvasItem | null,
  carried: ReadonlySet<string> = new Set(),
): MembershipPlan {
  const parents = new Map<string, string | null>();
  const refused: string[] = [];
  const ignore = new Set(moved.filter((i) => i.itemType === 'section').map((i) => i.id));
  for (const item of moved) {
    if (carried.has(item.id)) continue;
    const rect = rects.get(item.id);
    if (!rect) continue;
    const section = findSection(rectCentre(rect), ignore);
    if (item.itemType === 'section') {
      if (section) refused.push(item.id);
      continue;
    }
    const parent = section?.id ?? null;
    if (parent !== (item.parentItemId ?? null)) parents.set(item.id, parent);
  }
  return { parents, refused };
}

/** True when `point` lies in the clickable title strip of an open section, or anywhere on a collapsed one. */
export function inSectionHeader(item: CanvasItem, point: Point, minHeader = SECTION_HEADER_HEIGHT) {
  const box = displayRect(item);
  if (!rectContainsPoint(box, point)) return false;
  return isCollapsedSection(item) || point.y <= box.y + Math.max(SECTION_HEADER_HEIGHT, minHeader);
}

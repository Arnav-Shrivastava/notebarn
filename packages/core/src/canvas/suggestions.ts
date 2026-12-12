// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasItemSignals } from '../generated/types';
import { arrangeGrid } from './arrange';
import { ARRANGE_GAP, SECTION_HEADER_HEIGHT, SECTION_MIN_WIDTH, SECTION_PADDING } from './sections';
import { freeSpot } from './sources';
import { type Rect, unionRects } from './viewport';

/**
 * Layout suggestions (prompt 4.5, R5). A local, deterministic heuristic: cards that share a tag,
 * are linked to each other, or are joined by connectors are offered as a group to put in a
 * section. It makes no network request and uses no model. A suggestion is a guess: it says why
 * it was made, moves nothing until it is accepted, and can be rejected for good.
 */

/** The fewest cards a suggestion may hold. */
export const MIN_CLUSTER_SIZE = 3;
/** Larger groups are not suggested: a "cluster" of hundreds of cards says nothing. */
export const MAX_CLUSTER_SIZE = 40;

export interface SuggestionItem extends Rect {
  id: string;
  itemType: string;
  parentItemId: string | null;
  isLocked: boolean;
}

export interface SuggestionInput {
  items: readonly SuggestionItem[];
  connectors: readonly { fromItemId: string; toItemId: string }[];
  signals: readonly CanvasItemSignals[];
  /** Ids of suggestions the person rejected. */
  dismissed: ReadonlySet<string>;
  minSize?: number;
  maxSize?: number;
}

/** Why a group was suggested, as numbers the app turns into a sentence. */
export interface SuggestionReason {
  size: number;
  /** Tags shared by at least two members, most shared first (then by name). */
  tags: { name: string; count: number }[];
  /** Pairs of members whose sources are linked. */
  linkedPairs: number;
  /** Pairs of members joined by a canvas connector. */
  connectedPairs: number;
}

export interface Suggestion {
  /** Stable for the same members, so a rejection is remembered while the group stays the same. */
  id: string;
  memberIds: string[];
  /** A name for the new section; `null` when no tag names the group. */
  title: string | null;
  reason: SuggestionReason;
}

export interface SuggestionResult {
  open: Suggestion[];
  rejected: Suggestion[];
}

/** A short stable hash (FNV-1a) of the sorted member ids. */
export function suggestionId(memberIds: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of [...memberIds].sort().join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `s-${h.toString(36)}-${memberIds.length}`;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Groups of cards worth putting in a section, each with its reason. Same input, same output. */
export function suggestLayouts(input: SuggestionInput): SuggestionResult {
  const minSize = input.minSize ?? MIN_CLUSTER_SIZE;
  const maxSize = input.maxSize ?? MAX_CLUSTER_SIZE;
  // Sections are not grouped; cards already in a section, and locked cards, are left alone.
  const eligible = new Set(
    input.items
      .filter((i) => i.itemType !== 'section' && !i.parentItemId && !i.isLocked)
      .map((i) => i.id),
  );
  if (eligible.size < minSize) return { open: [], rejected: [] };

  const tagsOf = new Map<string, string[]>();
  const connectedPairs = new Set<string>();
  const linkedPairs = new Set<string>();
  const adjacency = new Map<string, Set<string>>();
  const connect = (a: string, b: string) => {
    if (a === b || !eligible.has(a) || !eligible.has(b)) return;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = adjacency.get(x);
      if (set) set.add(y);
      else adjacency.set(x, new Set([y]));
    }
  };
  for (const s of input.signals) {
    if (!eligible.has(s.itemId)) continue;
    if (s.tags.length > 0) tagsOf.set(s.itemId, [...new Set(s.tags)].sort());
    for (const other of s.linkedItemIds) {
      if (eligible.has(other) && other !== s.itemId) {
        linkedPairs.add(pairKey(s.itemId, other));
        connect(s.itemId, other);
      }
    }
  }
  for (const c of input.connectors) {
    if (eligible.has(c.fromItemId) && eligible.has(c.toItemId) && c.fromItemId !== c.toItemId) {
      connectedPairs.add(pairKey(c.fromItemId, c.toItemId));
      connect(c.fromItemId, c.toItemId);
    }
  }

  // Candidate groups: every tag held by enough cards, and every connected component.
  interface Candidate {
    kind: 0 | 1;
    key: string;
    members: string[];
  }
  const candidates: Candidate[] = [];
  const byTag = new Map<string, string[]>();
  for (const [id, tags] of tagsOf) {
    for (const tag of tags) {
      const list = byTag.get(tag);
      if (list) list.push(id);
      else byTag.set(tag, [id]);
    }
  }
  for (const [tag, ids] of byTag) {
    if (ids.length >= minSize && ids.length <= maxSize) {
      candidates.push({ kind: 0, key: tag, members: ids.sort() });
    }
  }
  const seen = new Set<string>();
  for (const id of [...adjacency.keys()].sort()) {
    if (seen.has(id)) continue;
    const component: string[] = [];
    const stack = [id];
    seen.add(id);
    while (stack.length > 0) {
      const at = stack.pop() as string;
      component.push(at);
      for (const next of adjacency.get(at) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    if (component.length >= minSize && component.length <= maxSize) {
      candidates.push({
        kind: 1,
        key: [...component].sort()[0] as string,
        members: component.sort(),
      });
    }
  }
  // Biggest first; tags before links; then by name, so the order never depends on input order.
  candidates.sort(
    (a, b) =>
      b.members.length - a.members.length ||
      a.kind - b.kind ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );

  const taken = new Set<string>();
  const all: Suggestion[] = [];
  for (const candidate of candidates) {
    const members = candidate.members.filter((id) => !taken.has(id));
    if (members.length < minSize) continue;
    for (const id of members) taken.add(id);
    const inside = new Set(members);
    const tagCounts = new Map<string, number>();
    for (const id of members) {
      for (const tag of tagsOf.get(id) ?? []) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    const tags = [...tagCounts]
      .filter(([, count]) => count >= 2)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
      .slice(0, 3);
    const within = (pairs: Set<string>) => {
      let n = 0;
      for (const p of pairs) {
        const [a, b] = p.split('|') as [string, string];
        if (inside.has(a) && inside.has(b)) n += 1;
      }
      return n;
    };
    all.push({
      id: suggestionId(members),
      memberIds: members,
      title: candidate.kind === 0 ? candidate.key : (tags[0]?.name ?? null),
      reason: {
        size: members.length,
        tags,
        linkedPairs: within(linkedPairs),
        connectedPairs: within(connectedPairs),
      },
    });
  }
  all.sort((a, b) => b.memberIds.length - a.memberIds.length || (a.id < b.id ? -1 : 1));
  return {
    open: all.filter((s) => !input.dismissed.has(s.id)),
    rejected: all.filter((s) => input.dismissed.has(s.id)),
  };
}

export interface AcceptPlan {
  /** Where the new section goes. */
  section: Rect;
  /** The new box of every member, laid out as a grid inside the section. */
  rects: Map<string, Rect>;
}

/**
 * Where to put the section a suggestion would create and how to arrange its members. The section
 * goes to the nearest free place to the group's centre; `taken` holds every other item's box.
 */
export function planAccept(
  members: readonly SuggestionItem[],
  taken: readonly Rect[],
): AcceptPlan | null {
  if (members.length === 0) return null;
  const cellW = Math.max(...members.map((m) => m.width));
  const columns = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(members.length))));
  const width = Math.max(
    SECTION_MIN_WIDTH,
    columns * cellW + (columns - 1) * ARRANGE_GAP + SECTION_PADDING * 2,
  );
  const virtual = { x: 0, y: 0, width, height: SECTION_HEADER_HEIGHT };
  const laid = arrangeGrid({
    section: virtual,
    members: members.map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      width: m.width,
      height: m.height,
      locked: false,
    })),
  });
  const box = laid.section;
  const bounds = unionRects(members) as Rect;
  const spot = freeSpot(
    taken,
    {
      x: Math.round(bounds.x + bounds.width / 2 - box.width / 2),
      y: Math.round(bounds.y + bounds.height / 2 - box.height / 2),
    },
    { width: box.width, height: box.height },
  );
  const rects = new Map<string, Rect>();
  for (const [id, r] of laid.rects) rects.set(id, { ...r, x: r.x + spot.x, y: r.y + spot.y });
  return { section: { x: spot.x, y: spot.y, width: box.width, height: box.height }, rects };
}

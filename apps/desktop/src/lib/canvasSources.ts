// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type Canvas,
  type CanvasItem,
  freeSpot,
  type HighlightDragPayload,
  type NewCanvasItem,
  type Point,
  parseViewport,
  planAddAll,
  type Rect,
  type SourceDrop,
  screenToWorld,
  sourceSpec,
} from '@notebarn/core';
import type { CanvasEdits } from '../components/canvas/canvasEdits';
import { getOpenEdits } from '../components/canvas/canvasHistory';
import { ipc } from './ipc';

/**
 * Adding to a canvas from outside it ("Add to canvas...", "Add all highlights"). A canvas that is
 * open takes the card through its own edits, so it appears at once and Ctrl+Z takes it back; a
 * canvas that is not open is written directly and shows the cards when it is opened.
 */

/** The screen the saved view was made on is not known, so a typical one is assumed. */
const ASSUMED_SCREEN = { width: 1000, height: 640 };

const rectOf = (i: CanvasItem): Rect => ({ x: i.x, y: i.y, width: i.width, height: i.height });

/** The middle of the last view of a canvas, or of its items when it never had one. */
function lastViewCentre(canvas: Canvas, items: readonly CanvasItem[]): Point {
  const v = parseViewport(canvas.viewport);
  if (v) {
    return screenToWorld(v, { x: ASSUMED_SCREEN.width / 2, y: ASSUMED_SCREEN.height / 2 });
  }
  if (items.length === 0) return { x: 0, y: 0 };
  const first = items[0] as CanvasItem;
  return { x: first.x, y: first.y };
}

export interface AddResult {
  /** Cards added. */
  added: number;
  /** Highlights left out because they were already on the canvas. */
  skipped: number;
}

/** One card for a highlight, a paper or a page, at a free spot in the last view. */
export async function addSourceToCanvas(canvas: Canvas, drop: SourceDrop): Promise<AddResult> {
  const open = getOpenEdits<CanvasEdits>(canvas.id);
  if (open) {
    const ok = await open.dropSource(drop);
    return { added: ok ? 1 : 0, skipped: 0 };
  }
  const contents = await ipc.listCanvasContents(canvas.id);
  const spec = sourceSpec(drop);
  const centre = lastViewCentre(canvas, contents.items);
  const at = freeSpot(
    contents.items.map(rectOf),
    { x: Math.round(centre.x - spec.width / 2), y: Math.round(centre.y - spec.height / 2) },
    spec,
  );
  await ipc.createCanvasItems({
    workspaceId: canvas.workspaceId,
    canvasId: canvas.id,
    items: [{ ...spec, x: at.x, y: at.y }],
  });
  return { added: 1, skipped: 0 };
}

/** A titled section with one card per annotation, adding only those not already on the canvas. */
export async function addAllHighlightsToCanvas(
  canvas: Canvas,
  input: { title: string; annotations: readonly HighlightDragPayload[] },
): Promise<AddResult> {
  const open = getOpenEdits<CanvasEdits>(canvas.id);
  if (open) return open.addAllHighlights(input);
  const contents = await ipc.listCanvasContents(canvas.id);
  const existing = new Set<string>();
  for (const i of contents.items) {
    if (i.sourceType === 'annotation' && i.sourceId) existing.add(i.sourceId);
  }
  const centre = lastViewCentre(canvas, contents.items);
  const plan = planAddAll({
    title: input.title,
    annotations: input.annotations,
    existing,
    taken: contents.items.map(rectOf),
    from: { x: Math.round(centre.x - 300), y: Math.round(centre.y - 200) },
  });
  if (!plan) return { added: 0, skipped: input.annotations.length };
  const sectionId = crypto.randomUUID();
  const items: NewCanvasItem[] = [
    {
      id: sectionId,
      itemType: 'section',
      x: plan.section.x,
      y: plan.section.y,
      width: plan.section.width,
      height: plan.section.height,
      content: plan.section.title,
      style: JSON.stringify({ layout: 'grid' }),
    },
    ...plan.cards.map((c) => ({ ...c.spec, x: c.x, y: c.y, parentItemId: sectionId })),
  ];
  // One transaction: the section and its cards appear together or not at all.
  await ipc.createCanvasItems({ workspaceId: canvas.workspaceId, canvasId: canvas.id, items });
  return { added: plan.cards.length, skipped: plan.skipped };
}

/** What "Add to canvas..." was asked to add. */
export type AddToCanvasRequest =
  | { kind: 'source'; drop: SourceDrop; what: 'highlight' | 'reference' | 'page' }
  | {
      kind: 'all-highlights';
      title: string;
      /** Loaded when the canvas is chosen, so the list is current. */
      load: () => Promise<HighlightDragPayload[]>;
    };

/** Opens the "Add to canvas" list. Used where no host callback reaches (menus in the reader, the library, the page tree). */
export function requestAddToCanvas(request: AddToCanvasRequest): void {
  window.dispatchEvent(new CustomEvent('notebarn:add-to-canvas', { detail: request }));
}

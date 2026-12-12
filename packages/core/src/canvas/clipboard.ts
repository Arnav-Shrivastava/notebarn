// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { FractionalIndex } from '../fractional-index';
import type { CanvasConnector, CanvasItem } from '../generated/types';
import { type Point, unionRects } from './viewport';

/**
 * The private clipboard format for canvas items. The clipboard also gets plain text, so pasting
 * into another app still gives something readable.
 */
export const CANVAS_CLIPBOARD_MIME = 'application/x-notebarn-canvas';
export const CANVAS_CLIPBOARD_VERSION = 1;
/** How far a duplicate lands from the original, in world units, in each direction. */
export const DUPLICATE_OFFSET = 24;

/** A card's text as Yjs state, base64 encoded so it survives the clipboard as text. */
export interface ClipboardCardText {
  update: string;
  plainText: string;
}

export interface CanvasClipboardPayload {
  version: typeof CANVAS_CLIPBOARD_VERSION;
  /**
   * Names one copy. Text a clipboard event can set must be set at once, but card text stored in
   * the database is read a moment later; the app keeps the complete copy under this id.
   */
  copyId: string;
  sourceCanvasId: string;
  items: CanvasItem[];
  /** Only connectors with both ends among `items`. */
  connectors: CanvasConnector[];
  /** By item id. Cards that have no document of their own are not listed. */
  cardText: Record<string, ClipboardCardText>;
}

export function buildClipboardPayload(
  canvasId: string,
  copyId: string,
  items: readonly CanvasItem[],
  allConnectors: Iterable<CanvasConnector>,
  cardText: Record<string, ClipboardCardText> = {},
): CanvasClipboardPayload {
  const ids = new Set(items.map((i) => i.id));
  const connectors = [...allConnectors].filter((c) => ids.has(c.fromItemId) && ids.has(c.toItemId));
  const text: Record<string, ClipboardCardText> = {};
  for (const id of ids) if (cardText[id]) text[id] = cardText[id];
  return {
    version: CANVAS_CLIPBOARD_VERSION,
    copyId,
    sourceCanvasId: canvasId,
    items: [...items],
    connectors,
    cardText: text,
  };
}

/** Plain text for apps that do not know the private format: one line per item, top to bottom. */
export function plainTextFallback(
  items: readonly CanvasItem[],
  titleOf: (item: CanvasItem) => string,
): string {
  return [...items]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(titleOf)
    .filter((t) => t.trim() !== '')
    .join('\n');
}

/** The payload in a clipboard string, or `null` when the text is something else. */
export function parseClipboardPayload(raw: string): CanvasClipboardPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const v = value as Partial<CanvasClipboardPayload> | null;
  if (
    !v ||
    typeof v !== 'object' ||
    v.version !== CANVAS_CLIPBOARD_VERSION ||
    typeof v.sourceCanvasId !== 'string' ||
    typeof v.copyId !== 'string' ||
    !Array.isArray(v.items) ||
    !Array.isArray(v.connectors)
  ) {
    return null;
  }
  return {
    version: CANVAS_CLIPBOARD_VERSION,
    copyId: v.copyId,
    sourceCanvasId: v.sourceCanvasId,
    items: v.items,
    connectors: v.connectors,
    cardText: v.cardText && typeof v.cardText === 'object' ? v.cardText : {},
  };
}

export interface RemapOptions {
  workspaceId: string;
  canvasId: string;
  newId: () => string;
  /** Put the middle of the copied items here (the pointer, or the middle of the view). */
  centreAt?: Point;
  /** Or shift them by this much (a duplicate). Used when `centreAt` is not given. */
  offset?: Point;
  /** The `orderKey` of the topmost item now on the canvas; copies go above it, in order. */
  topOrderKey: string | null;
  /** Stamp for the provisional rows; the write replaces it. */
  now: string;
}

export interface RemappedCopy {
  items: CanvasItem[];
  connectors: CanvasConnector[];
  /** Old item id to the id of its copy. */
  idMap: Map<string, string>;
}

/**
 * Turns a payload into new rows: new ids, groups and section parents remapped to the copies
 * (a parent that was not copied is dropped), connectors between copies kept, source links kept,
 * placed by `centreAt` or `offset`, and stacked above everything on the canvas.
 */
export function remapPayload(payload: CanvasClipboardPayload, options: RemapOptions): RemappedCopy {
  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();
  for (const item of payload.items) idMap.set(item.id, options.newId());

  const bounds = unionRects(
    payload.items.map((i) => ({ x: i.x, y: i.y, width: i.width, height: i.height })),
  );
  let dx = options.offset?.x ?? 0;
  let dy = options.offset?.y ?? 0;
  if (options.centreAt && bounds) {
    dx = options.centreAt.x - (bounds.x + bounds.width / 2);
    dy = options.centreAt.y - (bounds.y + bounds.height / 2);
  }

  const inOrder = [...payload.items].sort(FractionalIndex.compare);
  const keys = new Map<string, string>();
  let top = options.topOrderKey;
  for (const item of inOrder) {
    top = FractionalIndex.midpoint(top, null);
    keys.set(item.id, top);
  }

  const items = payload.items.map((item): CanvasItem => {
    let groupId: string | null = null;
    if (item.groupId) {
      groupId = groupMap.get(item.groupId) ?? options.newId();
      groupMap.set(item.groupId, groupId);
    }
    return {
      ...item,
      id: idMap.get(item.id) as string,
      workspaceId: options.workspaceId,
      canvasId: options.canvasId,
      x: item.x + dx,
      y: item.y + dy,
      orderKey: keys.get(item.id) as string,
      groupId,
      parentItemId: item.parentItemId ? (idMap.get(item.parentItemId) ?? null) : null,
      createdAt: options.now,
      updatedAt: options.now,
      deletedAt: null,
    };
  });

  const connectors = payload.connectors
    .filter((c) => idMap.has(c.fromItemId) && idMap.has(c.toItemId))
    .map(
      (c): CanvasConnector => ({
        ...c,
        id: options.newId(),
        workspaceId: options.workspaceId,
        canvasId: options.canvasId,
        fromItemId: idMap.get(c.fromItemId) as string,
        toItemId: idMap.get(c.toItemId) as string,
        createdAt: options.now,
        updatedAt: options.now,
        deletedAt: null,
      }),
    );

  return { items, connectors, idMap };
}

/** Largest image that can be put on a canvas, in bytes (founder decision P-12). */
export const MAX_CANVAS_IMAGE_BYTES = 5 * 1024 * 1024;

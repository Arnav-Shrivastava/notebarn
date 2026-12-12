// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type ApplyCanvasChangesInput,
  type ApplyCanvasChangesResult,
  BENCH_SEED,
  type Canvas,
  type CanvasConnector,
  type CanvasConnectorPatch,
  type CanvasContents,
  type CanvasFromCollection,
  type CanvasFromCollectionInput,
  type CanvasItem,
  type CanvasItemPatch,
  type CanvasItemSignals,
  type CanvasItemSourceState,
  type CanvasItemYjsDocResponse,
  type CanvasPlacementCheck,
  CanvasValidationError,
  type CompactCanvasItemYjsUpdatesInput,
  type CreateCanvasConnectorsInput,
  type CreateCanvasInput,
  type CreateCanvasItemsInput,
  capPreview,
  compareZOrder,
  FractionalIndex,
  type GraphData,
  type GraphEdge,
  generateBenchCanvas,
  MAX_CANVAS_IMAGE_BYTES,
  type SaveCanvasItemYjsUpdateInput,
  type SourceStatus,
  type StoreCanvasImageInput,
  type StoredCanvasImage,
  type TrashedCanvas,
  type TrashedCanvasItems,
  type UpdateCanvasInput,
  validateConnector,
  validateGeometry,
  validateItemType,
  validateSource,
  validateStyle,
  validateViewport,
} from '@notebarn/core';

/** What the canvas mock needs to know about the rest of the browser mock. */
export interface CanvasMockSources {
  reference(id: string): {
    deletedAt: string | null;
    title: string;
    date: string | null;
    citationKey: string | null;
  } | null;
  annotation(id: string): {
    deletedAt: string | null;
    referenceDeletedAt: string | null;
    text: string | null;
    color: string | null;
    pageNumber: number;
    referenceId: string | null;
    attachmentId: string;
  } | null;
  page(id: string): { deletedAt: string | null; title: string } | null;
  database(id: string): { deletedAt: string | null; name: string } | null;
  /** Names of the live tags on a paper. */
  referenceTags(referenceId: string): string[];
  /** Live rows of `link`, as the Rust query reads them. */
  links(): { sourceType: string; sourceId: string; targetType: string; targetId: string }[];
  /** Live rows of `reference_relation`. */
  relations(): { sourceReferenceId: string; targetReferenceId: string }[];
  /** The name of a live collection, or null. */
  collectionName(id: string): string | null;
  /** A collection and, when asked, every live collection below it. */
  collectionIds(id: string, includeSubcollections: boolean): string[];
  /** Live papers in any of the collections, once each. */
  papersIn(collectionIds: string[]): MockBuildPaper[];
  /** Live highlights of a paper, in page order. */
  highlightsOf(referenceId: string): MockBuildHighlight[];
}

export interface MockBuildPaper {
  id: string;
  title: string;
  authors: string;
  date: string | null;
  citationKey: string | null;
}

export interface MockBuildHighlight {
  id: string;
  attachmentId: string;
  page: number;
  text: string | null;
  color: string | null;
  kind: string;
}

const TYPE_LABELS: Record<string, string> = {
  card: 'Card',
  note: 'Page',
  reference: 'Paper',
  highlight: 'Highlight',
  image: 'Image',
  database_view: 'Database',
  section: 'Section',
  sticky: 'Sticky note',
  shape: 'Shape',
  text: 'Text',
  canvas: 'Canvas',
};

/** The cells of one row of a selection table (Rust: `cells_for` in `canvas_selection.rs`). */
export interface MockSelectionCells {
  type: string;
  title: string;
  source: string;
  status: string;
  section: string;
  colour: string;
  page: number | null;
  updated: string;
}

function snapshotOf(item: CanvasItem): Record<string, unknown> {
  try {
    const v = JSON.parse(item.sourceSnapshot ?? 'null') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A one-line title for an item (Rust: `item_title`). */
function itemLine(item: CanvasItem): string {
  const snap = snapshotOf(item);
  const own = item.textPreview ?? item.content ?? '';
  const raw =
    item.itemType === 'highlight'
      ? typeof snap.quote === 'string'
        ? snap.quote
        : own
      : item.itemType === 'section'
        ? (item.content ?? '')
        : typeof snap.title === 'string'
          ? snap.title
          : own;
  const line =
    raw
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l !== '') ?? '';
  return line === '' ? 'Untitled' : Array.from(line).slice(0, 200).join('');
}

/** The same 2 by 2 PNG the Rust benchmark seeder stores. */
const BENCH_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mN4+PbH74/HGSAUAE0fCvMnTcejAAAAAElFTkSuQmCC';

const CYCLE_MESSAGE =
  'A canvas cannot be placed inside itself or inside a canvas it already contains.';

function now(): string {
  return new Date().toISOString();
}

function hlc(): string {
  return `${now()}-0000-mock`;
}

function newId(): string {
  return crypto.randomUUID();
}

function notFound(entity: string, id: string): Error {
  return new Error(`Entity '${entity}' with ID '${id}' was not found`);
}

/** An empty string clears; `undefined` and `null` leave the value as it is. */
function patchNullable(input: string | null | undefined, existing: string | null): string | null {
  if (input === undefined || input === null) return existing;
  return input === '' ? null : input;
}

/**
 * The browser preview's canvas storage. Follows `db/canvas.rs`: soft deletes, a new clock per
 * written row, source status computed on read, no cascade from a source into an item.
 */
export class MockCanvasStore {
  private canvases: Canvas[] = [];
  private items: CanvasItem[] = [];
  private connectors: CanvasConnector[] = [];
  private textSnapshots = new Map<string, number[]>();
  private textUpdates = new Map<string, number[][]>();
  /** Why a hidden row is hidden: `undo` rows are not listed in the Trash (see `db/canvas.rs`). */
  private deleteKinds = new Map<string, 'user' | 'undo'>();
  /** Image data the preview shows for `image` items, by blob id. */
  private blobs = new Map<string, { dataUrl: string; deletedAt: string | null }>();

  constructor(private readonly sources: CanvasMockSources) {}

  reset(): void {
    this.canvases = [];
    this.items = [];
    this.connectors = [];
    this.textSnapshots.clear();
    this.textUpdates.clear();
    this.deleteKinds.clear();
    this.blobs.clear();
  }

  /**
   * Fills a new canvas with the deterministic benchmark data (`generateBenchCanvas`): cards with
   * realistic text, about a quarter images, and connectors between nearby cards. Used by the
   * performance tests and the `?bench=canvas` runner in the browser preview.
   */
  seedBench(workspaceId: string, items: number, connectors: number, name?: string): string {
    const data = generateBenchCanvas(BENCH_SEED, items, connectors);
    const canvas = this.createCanvas({ workspaceId, name: name ?? `Benchmark: ${items} cards` });
    const blobId = 'bench-blob';
    this.registerBlob(blobId, BENCH_IMAGE);
    const created = this.createCanvasItems({
      workspaceId,
      canvasId: canvas.id,
      items: data.items.map((g) => ({
        id: `${g.id}-${canvas.id.slice(-6)}`,
        itemType: g.image ? 'image' : 'card',
        sourceType: g.image ? 'blob' : null,
        sourceId: g.image ? blobId : null,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.height,
        textPreview: g.text,
      })),
    });
    this.createCanvasConnectors({
      workspaceId,
      canvasId: canvas.id,
      connectors: data.connectors.map((l) => ({
        fromItemId: (created[l.from] as CanvasItem).id,
        toItemId: (created[l.to] as CanvasItem).id,
      })),
    });
    return canvas.id;
  }

  /** Follows `store_canvas_image`: PNG, JPEG, GIF or WebP up to 5 MB, the same bytes once. */
  storeCanvasImage(input: StoreCanvasImageInput): StoredCanvasImage {
    const allowed = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!allowed.includes(input.mimeType)) {
      throw new CanvasValidationError(
        'Choose a PNG, JPEG, GIF or WebP image. Other file types cannot go on a canvas.',
      );
    }
    if (input.bytes.length === 0) throw new CanvasValidationError('That image file is empty.');
    if (input.bytes.length > MAX_CANVAS_IMAGE_BYTES) {
      throw new CanvasValidationError('That image is larger than 5 MB. Choose a smaller one.');
    }
    let binary = '';
    for (const b of input.bytes) binary += String.fromCharCode(b);
    const dataUrl = `data:${input.mimeType};base64,${btoa(binary)}`;
    for (const [id, blob] of this.blobs) {
      if (blob.dataUrl === dataUrl) {
        return {
          blobId: id,
          mimeType: input.mimeType,
          byteSize: input.bytes.length,
          alreadyStored: true,
        };
      }
    }
    const blobId = newId();
    this.registerBlob(blobId, dataUrl);
    return {
      blobId,
      mimeType: input.mimeType,
      byteSize: input.bytes.length,
      alreadyStored: false,
    };
  }

  registerBlob(id: string, dataUrl: string): void {
    this.blobs.set(id, { dataUrl, deletedAt: null });
  }

  blobDataUrl(id: string): string | null {
    const blob = this.blobs.get(id);
    return blob && !blob.deletedAt ? blob.dataUrl : null;
  }

  // --- Canvases ---

  private canvas(id: string): Canvas {
    const c = this.canvases.find((x) => x.id === id);
    if (!c) throw notFound('canvas', id);
    return c;
  }

  createCanvas(input: CreateCanvasInput): Canvas {
    const name = input.name.trim();
    if (!name) throw new CanvasValidationError('Give the canvas a name.');
    const last = this.listCanvases(input.workspaceId).at(-1);
    const stamp = now();
    const canvas: Canvas = {
      id: newId(),
      workspaceId: input.workspaceId,
      name,
      description: input.description ?? null,
      viewport: null,
      icon: input.icon ?? null,
      orderKey: input.orderKey || (last ? FractionalIndex.midpoint(last.orderKey, null) : 'a0'),
      settings: '{}',
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: hlc(),
    };
    this.canvases.push(canvas);
    return { ...canvas };
  }

  listCanvases(workspaceId: string): Canvas[] {
    return this.canvases
      .filter((c) => c.workspaceId === workspaceId && !c.deletedAt)
      .sort(compareZOrder)
      .map((c) => ({ ...c }));
  }

  getCanvas(id: string): Canvas {
    return { ...this.canvas(id) };
  }

  updateCanvas(id: string, input: UpdateCanvasInput): Canvas {
    if (input.name != null && !input.name.trim()) {
      throw new CanvasValidationError('Give the canvas a name.');
    }
    if (input.viewport != null) validateViewport(input.viewport);
    if (input.settings != null) {
      const parsed = JSON.parse(input.settings) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new CanvasValidationError('The canvas settings must be a JSON object.');
      }
    }
    const c = this.canvas(id);
    if (input.name != null) c.name = input.name.trim();
    c.description = patchNullable(input.description, c.description);
    c.icon = patchNullable(input.icon, c.icon);
    if (input.viewport != null) c.viewport = input.viewport;
    if (input.orderKey) c.orderKey = input.orderKey;
    if (input.settings != null) c.settings = input.settings;
    c.updatedAt = now();
    c.hlc = hlc();
    return { ...c };
  }

  deleteCanvas(id: string): void {
    const c = this.canvas(id);
    if (!c.deletedAt) {
      c.deletedAt = now();
      c.hlc = hlc();
    }
  }

  restoreCanvas(id: string): Canvas {
    const c = this.canvas(id);
    if (!c.deletedAt) throw new CanvasValidationError('That canvas is not in the Trash.');
    c.deletedAt = null;
    c.hlc = hlc();
    return { ...c };
  }

  duplicateCanvas(id: string): Canvas {
    const source = this.canvas(id);
    const siblings = this.listCanvases(source.workspaceId);
    const next = siblings.find((c) => compareZOrder(c, source) > 0);
    const stamp = now();
    const copy: Canvas = {
      ...source,
      id: newId(),
      name: `${source.name} (copy)`,
      orderKey: FractionalIndex.midpoint(source.orderKey, next?.orderKey ?? null),
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: hlc(),
    };
    this.canvases.push(copy);
    const items = this.liveItems(id);
    const itemMap = new Map(items.map((i) => [i.id, newId()]));
    const groupMap = new Map<string, string>();
    for (const item of items) {
      if (item.groupId && !groupMap.has(item.groupId)) groupMap.set(item.groupId, newId());
    }
    for (const item of items) {
      const copyId = itemMap.get(item.id) as string;
      this.items.push({
        ...item,
        id: copyId,
        canvasId: copy.id,
        parentItemId: item.parentItemId ? (itemMap.get(item.parentItemId) ?? null) : null,
        groupId: item.groupId ? (groupMap.get(item.groupId) ?? null) : null,
        createdAt: stamp,
        updatedAt: stamp,
        hlc: hlc(),
      });
      const snap = this.textSnapshots.get(item.id);
      if (snap) this.textSnapshots.set(copyId, [...snap]);
      const updates = this.textUpdates.get(item.id);
      if (updates)
        this.textUpdates.set(
          copyId,
          updates.map((u) => [...u]),
        );
    }
    for (const c of this.liveConnectors(id)) {
      const from = itemMap.get(c.fromItemId);
      const to = itemMap.get(c.toItemId);
      if (!from || !to) continue;
      this.connectors.push({
        ...c,
        id: newId(),
        canvasId: copy.id,
        fromItemId: from,
        toItemId: to,
        createdAt: stamp,
        updatedAt: stamp,
        hlc: hlc(),
      });
    }
    return { ...copy };
  }

  // --- Items and connectors ---

  private liveItems(canvasId: string): CanvasItem[] {
    return this.items.filter((i) => i.canvasId === canvasId && !i.deletedAt).sort(compareZOrder);
  }

  private liveConnectors(canvasId: string): CanvasConnector[] {
    const live = new Set(this.liveItems(canvasId).map((i) => i.id));
    return this.connectors
      .filter(
        (c) =>
          c.canvasId === canvasId && !c.deletedAt && live.has(c.fromItemId) && live.has(c.toItemId),
      )
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  listCanvasContents(canvasId: string): CanvasContents {
    return {
      canvas: { ...this.canvas(canvasId) },
      items: this.liveItems(canvasId).map((i) => ({ ...i })),
      connectors: this.liveConnectors(canvasId).map((c) => ({ ...c })),
    };
  }

  private item(id: string): CanvasItem {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw notFound('canvas item', id);
    return item;
  }

  private wouldCreateCycle(parent: string, child: string): boolean {
    if (parent === child) return true;
    const seen = new Set<string>([child]);
    const frontier = [child];
    while (frontier.length > 0) {
      const current = frontier.pop() as string;
      for (const i of this.items) {
        if (
          i.canvasId === current &&
          i.itemType === 'canvas' &&
          i.sourceType === 'canvas' &&
          !i.deletedAt &&
          i.sourceId &&
          !seen.has(i.sourceId)
        ) {
          if (i.sourceId === parent) return true;
          seen.add(i.sourceId);
          frontier.push(i.sourceId);
        }
      }
    }
    return false;
  }

  checkCanvasPlacement(parentCanvasId: string, childCanvasId: string): CanvasPlacementCheck {
    this.canvas(parentCanvasId);
    const cycle = this.wouldCreateCycle(parentCanvasId, childCanvasId);
    return { allowed: !cycle, message: cycle ? CYCLE_MESSAGE : null };
  }

  private checkParentSection(canvasId: string, itemId: string, parent: string | null): void {
    if (!parent) return;
    if (parent === itemId) throw new CanvasValidationError('An item cannot be inside itself.');
    if (this.items.find((i) => i.id === itemId)?.itemType === 'section') {
      throw new CanvasValidationError(
        'A section cannot go inside another section. Move it somewhere clear.',
      );
    }
    const p = this.items.find((i) => i.id === parent && i.canvasId === canvasId && !i.deletedAt);
    if (!p) throw new CanvasValidationError('That section is not on this canvas.');
    if (p.itemType !== 'section') {
      throw new CanvasValidationError('Items can only be placed inside a section.');
    }
  }

  createCanvasItems(input: CreateCanvasItemsInput): CanvasItem[] {
    for (const n of input.items) {
      validateItemType(n.itemType);
      validateSource(n.itemType, n.sourceType, n.sourceId);
      validateStyle(n.itemType, n.style);
      validateGeometry(n.x, n.y, n.width, n.height);
    }
    const canvas = this.canvas(input.canvasId);
    if (canvas.workspaceId !== input.workspaceId) {
      throw new CanvasValidationError('That canvas belongs to another workspace.');
    }
    if (canvas.deletedAt) {
      throw new CanvasValidationError('That canvas is in the Trash. Restore it first.');
    }
    let top = this.liveItems(input.canvasId).at(-1)?.orderKey ?? null;
    const stamp = now();
    const created: CanvasItem[] = [];
    for (const n of input.items) {
      if (n.itemType === 'canvas' && this.wouldCreateCycle(input.canvasId, n.sourceId ?? '')) {
        // Nothing from this batch is kept.
        this.items = this.items.filter((i) => !created.includes(i));
        throw new CanvasValidationError(CYCLE_MESSAGE);
      }
      let orderKey = n.orderKey || '';
      if (!orderKey) {
        orderKey = FractionalIndex.midpoint(top, null);
        top = orderKey;
      }
      const item: CanvasItem = {
        id: n.id || newId(),
        workspaceId: input.workspaceId,
        canvasId: input.canvasId,
        itemType: n.itemType,
        sourceId: n.sourceId ?? null,
        sourceType: n.sourceType ?? null,
        sourceSnapshot: n.sourceSnapshot ?? null,
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        content: n.content ?? null,
        style: n.style ?? null,
        orderKey,
        parentItemId: n.parentItemId || null,
        groupId: n.groupId || null,
        isLocked: n.isLocked ?? false,
        textPreview: capPreview(n.textPreview),
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: hlc(),
      };
      this.items.push(item);
      created.push(item);
    }
    try {
      for (const item of created) {
        this.checkParentSection(item.canvasId, item.id, item.parentItemId);
      }
    } catch (err) {
      this.items = this.items.filter((i) => !created.includes(i));
      throw err;
    }
    return created.map((i) => ({ ...i }));
  }

  updateCanvasItems(patches: CanvasItemPatch[]): CanvasItem[] {
    // Work on copies so a bad row leaves everything as it was, like the Rust transaction.
    const next = new Map<string, CanvasItem>();
    const stamp = now();
    for (const p of patches) {
      const existing = next.get(p.id) ?? { ...this.item(p.id) };
      if (existing.deletedAt) {
        throw new CanvasValidationError(
          'That item is in the Trash. Restore it before changing it.',
        );
      }
      const item = existing;
      item.x = p.x ?? item.x;
      item.y = p.y ?? item.y;
      item.width = p.width ?? item.width;
      item.height = p.height ?? item.height;
      validateGeometry(item.x, item.y, item.width, item.height);
      if (p.orderKey != null) {
        if (!p.orderKey) throw new CanvasValidationError("An item's order cannot be empty.");
        item.orderKey = p.orderKey;
      }
      if (p.parentItemId != null) {
        item.parentItemId = patchNullable(p.parentItemId, item.parentItemId);
        this.checkParentSection(item.canvasId, item.id, item.parentItemId);
      }
      item.groupId = patchNullable(p.groupId, item.groupId);
      item.isLocked = p.isLocked ?? item.isLocked;
      item.style = patchNullable(p.style, item.style);
      validateStyle(item.itemType, item.style);
      item.content = patchNullable(p.content, item.content);
      item.textPreview = capPreview(patchNullable(p.textPreview, item.textPreview));
      item.sourceSnapshot = patchNullable(p.sourceSnapshot, item.sourceSnapshot);
      item.updatedAt = stamp;
      item.hlc = hlc();
      next.set(item.id, item);
    }
    for (const [id, item] of next) {
      const index = this.items.findIndex((i) => i.id === id);
      this.items[index] = item;
    }
    return [...next.values()].map((i) => ({ ...i }));
  }

  deleteCanvasItems(ids: string[]): number {
    let count = 0;
    const stamp = now();
    for (const id of ids) {
      const item = this.item(id);
      if (!item.deletedAt) {
        item.deletedAt = stamp;
        item.updatedAt = stamp;
        item.hlc = hlc();
        count += 1;
      }
    }
    return count;
  }

  restoreCanvasItems(ids: string[]): CanvasItem[] {
    const restored: CanvasItem[] = [];
    for (const id of ids) {
      const item = this.item(id);
      if (
        item.deletedAt &&
        item.itemType === 'canvas' &&
        item.sourceId &&
        this.wouldCreateCycle(item.canvasId, item.sourceId)
      ) {
        throw new CanvasValidationError(CYCLE_MESSAGE);
      }
      if (item.deletedAt) {
        item.deletedAt = null;
        this.deleteKinds.delete(item.id);
        item.updatedAt = now();
        item.hlc = hlc();
      }
      restored.push({ ...item });
    }
    return restored;
  }

  private checkEndpoints(canvasId: string, from: string, to: string): void {
    if (from === to) throw new CanvasValidationError('A connector joins two different items.');
    for (const end of [from, to]) {
      const item = this.item(end);
      if (item.canvasId !== canvasId) {
        throw new CanvasValidationError('A connector can only join items on the same canvas.');
      }
      if (item.deletedAt) {
        throw new CanvasValidationError('A connector cannot join an item that is in the Trash.');
      }
    }
  }

  createCanvasConnectors(input: CreateCanvasConnectorsInput): CanvasConnector[] {
    const canvas = this.canvas(input.canvasId);
    if (canvas.workspaceId !== input.workspaceId) {
      throw new CanvasValidationError('That canvas belongs to another workspace.');
    }
    const stamp = now();
    const created = input.connectors.map((n): CanvasConnector => {
      const c: CanvasConnector = {
        id: n.id || newId(),
        workspaceId: input.workspaceId,
        canvasId: input.canvasId,
        fromItemId: n.fromItemId,
        toItemId: n.toItemId,
        fromSide: n.fromSide ?? 'auto',
        toSide: n.toSide ?? 'auto',
        route: n.route ?? 'curve',
        label: n.label || null,
        arrowStart: n.arrowStart ?? 'none',
        arrowEnd: n.arrowEnd ?? 'arrow',
        lineStyle: n.lineStyle ?? 'solid',
        color: n.color || null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: hlc(),
      };
      validateConnector(c);
      this.checkEndpoints(c.canvasId, c.fromItemId, c.toItemId);
      return c;
    });
    this.connectors.push(...created);
    return created.map((c) => ({ ...c }));
  }

  updateCanvasConnectors(patches: CanvasConnectorPatch[]): CanvasConnector[] {
    const next = patches.map((p) => {
      const existing = this.connectors.find((c) => c.id === p.id);
      if (!existing) throw notFound('connector', p.id);
      if (existing.deletedAt) throw new CanvasValidationError('That connector was deleted.');
      const c: CanvasConnector = {
        ...existing,
        fromItemId: p.fromItemId ?? existing.fromItemId,
        toItemId: p.toItemId ?? existing.toItemId,
        fromSide: p.fromSide ?? existing.fromSide,
        toSide: p.toSide ?? existing.toSide,
        route: p.route ?? existing.route,
        label: patchNullable(p.label, existing.label),
        arrowStart: p.arrowStart ?? existing.arrowStart,
        arrowEnd: p.arrowEnd ?? existing.arrowEnd,
        lineStyle: p.lineStyle ?? existing.lineStyle,
        color: patchNullable(p.color, existing.color),
        updatedAt: now(),
        hlc: hlc(),
      };
      validateConnector(c);
      if (p.fromItemId != null || p.toItemId != null) {
        this.checkEndpoints(c.canvasId, c.fromItemId, c.toItemId);
      }
      return c;
    });
    for (const c of next) {
      const index = this.connectors.findIndex((x) => x.id === c.id);
      this.connectors[index] = c;
    }
    return next.map((c) => ({ ...c }));
  }

  deleteCanvasConnectors(ids: string[]): number {
    let count = 0;
    for (const id of ids) {
      const c = this.connectors.find((x) => x.id === id);
      if (!c) throw notFound('connector', id);
      if (!c.deletedAt) {
        c.deletedAt = now();
        c.hlc = hlc();
        count += 1;
      }
    }
    return count;
  }

  // --- One step in one transaction ---

  /**
   * Writes a step like `apply_canvas_changes` in Rust: everything or nothing. The rows are
   * copied first and put back if any part is refused.
   */
  applyCanvasChanges(input: ApplyCanvasChangesInput): ApplyCanvasChangesResult {
    const kind = input.deleteKind || 'user';
    if (kind !== 'user' && kind !== 'undo') {
      throw new CanvasValidationError(`Unknown delete kind '${kind}'. Choose user or undo.`);
    }
    const saved = {
      items: this.items.map((i) => ({ ...i })),
      connectors: this.connectors.map((c) => ({ ...c })),
      textUpdates: new Map([...this.textUpdates].map(([k, v]) => [k, v.map((u) => [...u])])),
      deleteKinds: new Map(this.deleteKinds),
    };
    try {
      return this.applyUnchecked(input, kind);
    } catch (err) {
      this.items = saved.items;
      this.connectors = saved.connectors;
      this.textUpdates = saved.textUpdates;
      this.deleteKinds = saved.deleteKinds;
      throw err;
    }
  }

  private applyUnchecked(
    input: ApplyCanvasChangesInput,
    kind: 'user' | 'undo',
  ): ApplyCanvasChangesResult {
    for (const n of input.putItems) {
      if (!n.id) throw new CanvasValidationError('Every item in a step needs an id.');
      validateItemType(n.itemType);
      validateSource(n.itemType, n.sourceType, n.sourceId);
      validateStyle(n.itemType, n.style);
      validateGeometry(n.x, n.y, n.width, n.height);
    }
    for (const n of input.putConnectors) {
      if (!n.id) throw new CanvasValidationError('Every connector in a step needs an id.');
    }
    const canvas = this.canvas(input.canvasId);
    if (canvas.workspaceId !== input.workspaceId) {
      throw new CanvasValidationError('That canvas belongs to another workspace.');
    }
    if (canvas.deletedAt) {
      throw new CanvasValidationError('That canvas is in the Trash. Restore it first.');
    }
    const stamp = now();
    let top = this.liveItems(input.canvasId).at(-1)?.orderKey ?? null;
    const writtenItems: string[] = [];
    for (const n of input.putItems) {
      const id = n.id as string;
      if (n.itemType === 'canvas' && this.wouldCreateCycle(input.canvasId, n.sourceId ?? '')) {
        throw new CanvasValidationError(CYCLE_MESSAGE);
      }
      let orderKey = n.orderKey || '';
      if (!orderKey) {
        orderKey = FractionalIndex.midpoint(top, null);
        top = orderKey;
      }
      const existing = this.items.find((i) => i.id === id);
      if (existing) {
        if (existing.canvasId !== input.canvasId) {
          throw new CanvasValidationError('That item belongs to another canvas.');
        }
        if (existing.itemType !== n.itemType) {
          throw new CanvasValidationError("An item's type cannot change.");
        }
        Object.assign(existing, {
          sourceSnapshot: n.sourceSnapshot || null,
          x: n.x,
          y: n.y,
          width: n.width,
          height: n.height,
          content: n.content || null,
          style: n.style || null,
          orderKey,
          parentItemId: n.parentItemId || null,
          groupId: n.groupId || null,
          isLocked: n.isLocked ?? false,
          textPreview: capPreview(n.textPreview),
          deletedAt: null,
          updatedAt: stamp,
          hlc: hlc(),
        });
        this.deleteKinds.delete(id);
      } else {
        this.items.push({
          id,
          workspaceId: input.workspaceId,
          canvasId: input.canvasId,
          itemType: n.itemType,
          sourceId: n.sourceId ?? null,
          sourceType: n.sourceType ?? null,
          sourceSnapshot: n.sourceSnapshot ?? null,
          x: n.x,
          y: n.y,
          width: n.width,
          height: n.height,
          content: n.content ?? null,
          style: n.style ?? null,
          orderKey,
          parentItemId: n.parentItemId || null,
          groupId: n.groupId || null,
          isLocked: n.isLocked ?? false,
          textPreview: capPreview(n.textPreview),
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
          hlc: hlc(),
        });
      }
      writtenItems.push(id);
    }
    for (const id of writtenItems) {
      const item = this.item(id);
      this.checkParentSection(item.canvasId, item.id, item.parentItemId);
    }

    const writtenConnectors: string[] = [];
    for (const n of input.putConnectors) {
      const id = n.id as string;
      const c: CanvasConnector = {
        id,
        workspaceId: input.workspaceId,
        canvasId: input.canvasId,
        fromItemId: n.fromItemId,
        toItemId: n.toItemId,
        fromSide: n.fromSide ?? 'auto',
        toSide: n.toSide ?? 'auto',
        route: n.route ?? 'curve',
        label: n.label || null,
        arrowStart: n.arrowStart ?? 'none',
        arrowEnd: n.arrowEnd ?? 'arrow',
        lineStyle: n.lineStyle ?? 'solid',
        color: n.color || null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        hlc: hlc(),
      };
      validateConnector(c);
      this.checkEndpoints(c.canvasId, c.fromItemId, c.toItemId);
      const index = this.connectors.findIndex((x) => x.id === id);
      if (index >= 0) {
        this.connectors[index] = {
          ...c,
          createdAt: (this.connectors[index] as CanvasConnector).createdAt,
        };
      } else {
        this.connectors.push(c);
      }
      this.deleteKinds.delete(`k:${id}`);
      writtenConnectors.push(id);
    }

    for (const id of input.deleteConnectorIds) {
      const c = this.connectors.find((x) => x.id === id);
      if (!c) throw notFound('connector', id);
      if (!c.deletedAt) {
        c.deletedAt = stamp;
        c.updatedAt = stamp;
        c.hlc = hlc();
        this.deleteKinds.set(`k:${id}`, kind);
      }
    }
    for (const id of input.deleteItemIds) {
      const item = this.item(id);
      if (item.canvasId !== input.canvasId) {
        throw new CanvasValidationError('That item belongs to another canvas.');
      }
      if (!item.deletedAt) {
        item.deletedAt = stamp;
        item.updatedAt = stamp;
        item.hlc = hlc();
        this.deleteKinds.set(id, kind);
      }
    }
    for (const text of input.cardText) this.saveCanvasItemYjsUpdate(text);
    return {
      items: writtenItems.map((id) => ({ ...this.item(id) })),
      connectors: writtenConnectors.map((id) => ({
        ...(this.connectors.find((c) => c.id === id) as CanvasConnector),
      })),
    };
  }

  /**
   * What the sources of the items say about them (prompt 4.5): the tags of a paper (for a paper
   * card or a highlight on it) and the other items whose sources are linked to it. Mirrors
   * `get_canvas_item_signals` in `db/canvas.rs`.
   */
  getCanvasItemSignals(canvasId: string): CanvasItemSignals[] {
    this.canvas(canvasId);
    // The entity each item stands for: a paper or a page.
    const entity = new Map<string, { type: 'reference' | 'page'; id: string }>();
    for (const item of this.liveItems(canvasId)) {
      if (!item.sourceId) continue;
      if (item.sourceType === 'reference')
        entity.set(item.id, { type: 'reference', id: item.sourceId });
      else if (item.sourceType === 'page') entity.set(item.id, { type: 'page', id: item.sourceId });
      else if (item.sourceType === 'annotation') {
        const a = this.sources.annotation(item.sourceId);
        if (a && !a.deletedAt && a.referenceId) {
          entity.set(item.id, { type: 'reference', id: a.referenceId });
        }
      }
    }
    const byEntity = new Map<string, string[]>();
    for (const [itemId, e] of entity) {
      const key = `${e.type}:${e.id}`;
      const list = byEntity.get(key);
      if (list) list.push(itemId);
      else byEntity.set(key, [itemId]);
    }
    const tags = new Map<string, Set<string>>();
    for (const [itemId, e] of entity) {
      if (e.type !== 'reference') continue;
      const names = this.sources.referenceTags(e.id);
      if (names.length > 0) tags.set(itemId, new Set(names));
    }
    const links = new Map<string, Set<string>>();
    const join = (fromKey: string, toKey: string) => {
      if (fromKey === toKey) return;
      for (const a of byEntity.get(fromKey) ?? []) {
        for (const b of byEntity.get(toKey) ?? []) {
          if (a === b) continue;
          (links.get(a) ?? links.set(a, new Set()).get(a))?.add(b);
          (links.get(b) ?? links.set(b, new Set()).get(b))?.add(a);
        }
      }
    };
    for (const l of this.sources.links())
      join(`${l.sourceType}:${l.sourceId}`, `${l.targetType}:${l.targetId}`);
    for (const r of this.sources.relations()) {
      join(`reference:${r.sourceReferenceId}`, `reference:${r.targetReferenceId}`);
    }
    const ids = [...new Set([...tags.keys(), ...links.keys()])].sort();
    return ids.map((itemId) => ({
      itemId,
      tags: [...(tags.get(itemId) ?? [])].sort(),
      linkedItemIds: [...(links.get(itemId) ?? [])].sort(),
    }));
  }

  /** The cells of a selection table for the chosen items, as the app's database shows them. */
  selectionCells(canvasId: string, itemIds: string[]): Map<string, MockSelectionCells> {
    this.canvas(canvasId);
    const items = this.liveItems(canvasId);
    const byId = new Map(items.map((i) => [i.id, i]));
    const out = new Map<string, MockSelectionCells>();
    const states = new Map(this.resolveCanvasItemSources(canvasId).map((s) => [s.itemId, s]));
    for (const id of itemIds) {
      const item = byId.get(id);
      if (!item) continue;
      const state = states.get(id);
      const snap = snapshotOf(item);
      let source = '';
      if (item.sourceType && item.sourceId) {
        let fresh: string | null = null;
        if (item.sourceType === 'reference')
          fresh = this.sources.reference(item.sourceId)?.title ?? null;
        else if (item.sourceType === 'page')
          fresh = this.sources.page(item.sourceId)?.title ?? null;
        else if (item.sourceType === 'database')
          fresh = this.sources.database(item.sourceId)?.name ?? null;
        else if (item.sourceType === 'canvas') {
          fresh = this.canvases.find((c) => c.id === item.sourceId)?.name ?? null;
        } else if (item.sourceType === 'annotation') {
          const ref =
            typeof snap.referenceId === 'string' ? this.sources.reference(snap.referenceId) : null;
          fresh = ref?.title ?? (typeof snap.citationKey === 'string' ? snap.citationKey : null);
        }
        source = fresh ?? (typeof snap.title === 'string' ? snap.title : '');
      }
      const status =
        !item.sourceId || !item.sourceType
          ? ''
          : state?.status === 'in_trash'
            ? 'In Trash'
            : state?.status === 'missing'
              ? 'Source missing'
              : 'Linked';
      let colour = '';
      try {
        const style = JSON.parse(item.style ?? '{}') as { color?: string };
        colour = style.color ?? '';
      } catch {
        colour = '';
      }
      out.set(id, {
        type: TYPE_LABELS[item.itemType] ?? 'Item',
        title: itemLine(item),
        source,
        status,
        section: item.parentItemId ? (byId.get(item.parentItemId)?.content ?? '') : '',
        colour,
        page: typeof snap.pageNumber === 'number' ? snap.pageNumber : null,
        updated: item.updatedAt,
      });
    }
    return out;
  }

  /**
   * The graph of some items (Rust: `get_canvas_selection_graph`): the chosen items, the connectors
   * between two of them and the links between their sources.
   */
  getCanvasSelectionGraph(canvasId: string, itemIds: string[]): GraphData {
    this.canvas(canvasId);
    const wanted = new Set(itemIds);
    const items = this.liveItems(canvasId).filter((i) => wanted.has(i.id));
    const present = new Set(items.map((i) => i.id));
    const edges: GraphEdge[] = [];
    const itemById = new Map(this.liveItems(canvasId).map((i) => [i.id, i]));
    for (const c of this.connectors) {
      if (c.canvasId !== canvasId || c.deletedAt) continue;
      if (!itemById.has(c.fromItemId) || !itemById.has(c.toItemId)) continue;
      if (present.has(c.fromItemId) && present.has(c.toItemId)) {
        edges.push({ source: c.fromItemId, target: c.toItemId, edgeType: 'connector' });
      }
    }
    for (const s of this.getCanvasItemSignals(canvasId)) {
      if (!present.has(s.itemId)) continue;
      for (const other of s.linkedItemIds) {
        if (s.itemId < other && present.has(other)) {
          edges.push({ source: s.itemId, target: other, edgeType: 'link' });
        }
      }
    }
    const degree = new Map<string, number>();
    for (const e of edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    return {
      nodes: items.map((i) => ({
        id: i.id,
        nodeType: 'canvas_item',
        label: itemLine(i),
        group: TYPE_LABELS[i.itemType] ?? 'Item',
        degree: degree.get(i.id) ?? 0,
      })),
      edges,
    };
  }

  /**
   * "Canvas from collection" (Rust: `create_canvas_from_collection`): one `reference` item for
   * every live paper in an alphabetical grid, optionally with a section and highlight cards per
   * paper. The library is only read.
   */
  createCanvasFromCollection(input: CanvasFromCollectionInput): CanvasFromCollection {
    const name = this.sources.collectionName(input.collectionId);
    if (name === null) throw notFound('collection', input.collectionId);
    const papers = this.sources.papersIn(
      this.sources.collectionIds(input.collectionId, input.includeSubcollections),
    );
    const canvas = this.createCanvas({ workspaceId: input.workspaceId, name });
    const CARD_W = 260;
    const CARD_H = 130;
    const GAP = 24;
    const COLUMNS = 3;
    const HEADER = 40;
    const PAD = 24;
    let key: string | null = null;
    const nextKey = () => {
      key = FractionalIndex.midpoint(key, null);
      return key;
    };
    const stamp = now();
    const make = (
      itemType: string,
      x: number,
      y: number,
      width: number,
      height: number,
      over: Partial<CanvasItem> = {},
    ): CanvasItem => ({
      id: newId(),
      workspaceId: input.workspaceId,
      canvasId: canvas.id,
      itemType,
      sourceId: null,
      sourceType: null,
      sourceSnapshot: null,
      x,
      y,
      width,
      height,
      content: null,
      style: null,
      orderKey: nextKey(),
      parentItemId: null,
      groupId: null,
      isLocked: false,
      textPreview: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: hlc(),
      ...over,
    });
    const paperCard = (p: MockBuildPaper, x: number, y: number, over: Partial<CanvasItem> = {}) => {
      const year = p.date && /^\d{4}/.test(p.date) ? p.date.slice(0, 4) : undefined;
      return make('reference', x, y, CARD_W, CARD_H, {
        sourceType: 'reference',
        sourceId: p.id,
        sourceSnapshot: JSON.stringify({
          title: p.title,
          referenceId: p.id,
          ...(p.authors ? { authors: p.authors } : {}),
          ...(year ? { year } : {}),
          ...(p.citationKey ? { citationKey: p.citationKey } : {}),
        }),
        ...over,
      });
    };
    const created: CanvasItem[] = [];
    let highlightCount = 0;
    const count = papers.length;
    const columns = Math.min(60, Math.max(1, Math.ceil(Math.sqrt(count))));
    if (!input.includeHighlights) {
      papers.forEach((p, n) => {
        created.push(
          paperCard(p, (n % columns) * (CARD_W + GAP), Math.floor(n / columns) * (CARD_H + GAP)),
        );
      });
    } else {
      const sectionW = PAD * 2 + COLUMNS * CARD_W + (COLUMNS - 1) * GAP;
      const sectionH = (highlights: number) => {
        const rows = Math.ceil((1 + highlights) / COLUMNS);
        return HEADER + PAD * 2 + rows * CARD_H + (rows - 1) * GAP;
      };
      const sectionColumns = Math.min(12, Math.max(1, Math.ceil(Math.sqrt(count))));
      let rowTop = 0;
      let rowHeight = 0;
      papers.forEach((p, n) => {
        const col = n % sectionColumns;
        if (col === 0 && n > 0) {
          rowTop += rowHeight + GAP * 2;
          rowHeight = 0;
        }
        const mine = this.sources.highlightsOf(p.id);
        const h = sectionH(mine.length);
        rowHeight = Math.max(rowHeight, h);
        const sx = col * (sectionW + GAP * 2);
        const section = make('section', sx, rowTop, sectionW, h, {
          content: p.title,
          style: JSON.stringify({ layout: 'grid' }),
        });
        created.push(section);
        const cell = (i: number) => ({
          x: sx + PAD + (i % COLUMNS) * (CARD_W + GAP),
          y: rowTop + HEADER + PAD + Math.floor(i / COLUMNS) * (CARD_H + GAP),
        });
        const first = cell(0);
        created.push(paperCard(p, first.x, first.y, { parentItemId: section.id }));
        mine.forEach((hl, i) => {
          const at = cell(i + 1);
          highlightCount += 1;
          created.push(
            make('highlight', at.x, at.y, CARD_W, CARD_H, {
              sourceType: 'annotation',
              sourceId: hl.id,
              sourceSnapshot: JSON.stringify({
                quote: hl.text ?? '',
                pageNumber: hl.page,
                referenceId: p.id,
                attachmentId: hl.attachmentId,
                annotationType: hl.kind,
                ...(hl.color ? { color: hl.color } : {}),
                ...(p.citationKey ? { citationKey: p.citationKey } : {}),
              }),
              textPreview: capPreview(hl.text ?? ''),
              parentItemId: section.id,
            }),
          );
        });
      });
    }
    this.items.push(...created);
    return { canvas: { ...canvas }, paperCount: count, highlightCount };
  }

  // --- Trash entries for deleted items ---

  private isUserDelete(id: string): boolean {
    return (this.deleteKinds.get(id) ?? 'user') === 'user';
  }

  listTrashedCanvasItems(workspaceId: string): TrashedCanvasItems[] {
    const entries = new Map<string, TrashedCanvasItems>();
    const entry = (canvasId: string, deletedAt: string): TrashedCanvasItems => {
      const key = `${canvasId}|${deletedAt}`;
      let e = entries.get(key);
      if (!e) {
        e = {
          canvasId,
          canvasName: this.canvas(canvasId).name,
          deletedAt,
          itemCount: 0,
          connectorCount: 0,
          titles: [],
        };
        entries.set(key, e);
      }
      return e;
    };
    const live = (canvasId: string) => !this.canvas(canvasId).deletedAt;
    for (const i of this.items) {
      if (i.workspaceId !== workspaceId || !i.deletedAt || !live(i.canvasId)) continue;
      if (!this.isUserDelete(i.id)) continue;
      const e = entry(i.canvasId, i.deletedAt);
      e.itemCount += 1;
      if (e.titles.length < 3) {
        const first = (i.textPreview ?? '')
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l !== '');
        e.titles.push(
          first ? Array.from(first).slice(0, 60).join('') : i.itemType.replace('_', ' '),
        );
      }
    }
    for (const c of this.connectors) {
      if (c.workspaceId !== workspaceId || !c.deletedAt || !live(c.canvasId)) continue;
      if (!this.isUserDelete(`k:${c.id}`)) continue;
      entry(c.canvasId, c.deletedAt).connectorCount += 1;
    }
    return [...entries.values()].sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
  }

  private entryRows(canvasId: string, deletedAt: string) {
    return {
      items: this.items.filter(
        (i) => i.canvasId === canvasId && i.deletedAt === deletedAt && this.isUserDelete(i.id),
      ),
      connectors: this.connectors.filter(
        (c) =>
          c.canvasId === canvasId && c.deletedAt === deletedAt && this.isUserDelete(`k:${c.id}`),
      ),
    };
  }

  restoreCanvasTrashEntry(canvasId: string, deletedAt: string): number {
    if (this.canvas(canvasId).deletedAt) {
      throw new CanvasValidationError('That canvas is in the Trash. Restore it first.');
    }
    const rows = this.entryRows(canvasId, deletedAt);
    if (rows.items.length === 0 && rows.connectors.length === 0) {
      throw notFound('Trash entry', deletedAt);
    }
    for (const i of rows.items) {
      if (i.itemType === 'canvas' && i.sourceId && this.wouldCreateCycle(canvasId, i.sourceId)) {
        throw new CanvasValidationError(CYCLE_MESSAGE);
      }
    }
    const stamp = now();
    for (const i of rows.items) {
      i.deletedAt = null;
      i.updatedAt = stamp;
      i.hlc = hlc();
      this.deleteKinds.delete(i.id);
    }
    for (const c of rows.connectors) {
      c.deletedAt = null;
      c.updatedAt = stamp;
      c.hlc = hlc();
      this.deleteKinds.delete(`k:${c.id}`);
    }
    return rows.items.length;
  }

  purgeCanvasTrashEntry(entryId: string): number {
    const at = entryId.indexOf('|');
    if (at < 0) throw new CanvasValidationError('That Trash entry is not named correctly.');
    const canvasId = entryId.slice(0, at);
    const deletedAt = entryId.slice(at + 1);
    const rows = this.entryRows(canvasId, deletedAt);
    if (rows.items.length === 0 && rows.connectors.length === 0) {
      throw notFound('Trash entry', entryId);
    }
    const gone = new Set(rows.items.map((i) => i.id));
    this.connectors = this.connectors.filter(
      (c) => !rows.connectors.includes(c) && !gone.has(c.fromItemId) && !gone.has(c.toItemId),
    );
    this.items = this.items.filter((i) => !gone.has(i.id));
    for (const id of gone) {
      this.textUpdates.delete(id);
      this.textSnapshots.delete(id);
      this.deleteKinds.delete(id);
    }
    return gone.size;
  }

  // --- Card text ---

  saveCanvasItemYjsUpdate(input: SaveCanvasItemYjsUpdateInput): void {
    const item = this.item(input.itemId);
    const list = this.textUpdates.get(input.itemId) ?? [];
    list.push([...input.updateBinary]);
    this.textUpdates.set(input.itemId, list);
    if (input.plainText != null) item.textPreview = capPreview(input.plainText);
    item.updatedAt = now();
    item.hlc = hlc();
  }

  getCanvasItemYjsDoc(itemId: string): CanvasItemYjsDocResponse {
    return {
      itemId,
      snapshot: this.textSnapshots.get(itemId) ?? null,
      updates: this.textUpdates.get(itemId) ?? [],
    };
  }

  compactCanvasItemYjsUpdates(input: CompactCanvasItemYjsUpdatesInput): void {
    const item = this.item(input.itemId);
    this.textSnapshots.set(input.itemId, [...input.docBinary]);
    this.textUpdates.delete(input.itemId);
    if (input.plainText != null) item.textPreview = capPreview(input.plainText);
    item.updatedAt = now();
    item.hlc = hlc();
  }

  // --- Source status ---

  private sourceState(
    sourceType: string,
    sourceId: string,
  ): { status: SourceStatus; fresh: Record<string, unknown> } {
    const fromDeleted = (row: { deletedAt: string | null } | null): SourceStatus =>
      row === null ? 'missing' : row.deletedAt ? 'in_trash' : 'ok';
    switch (sourceType) {
      case 'reference': {
        const r = this.sources.reference(sourceId);
        const fresh: Record<string, unknown> = {};
        if (r) {
          fresh.title = r.title;
          const year = r.date?.slice(0, 4);
          if (year && /^\d{4}$/.test(year)) fresh.year = year;
          if (r.citationKey) fresh.citationKey = r.citationKey;
        }
        return { status: fromDeleted(r), fresh };
      }
      case 'annotation': {
        const a = this.sources.annotation(sourceId);
        if (!a) return { status: 'missing', fresh: {} };
        const fresh: Record<string, unknown> = {
          pageNumber: a.pageNumber,
          attachmentId: a.attachmentId,
        };
        if (a.text != null) fresh.quote = a.text;
        if (a.color != null) fresh.color = a.color;
        if (a.referenceId) fresh.referenceId = a.referenceId;
        // A paper in the Trash can be restored, so its highlights are "in Trash"; a highlight
        // deleted on its own has no way back, so its card says the source is missing.
        const status = a.referenceDeletedAt ? 'in_trash' : a.deletedAt ? 'missing' : 'ok';
        return { status, fresh };
      }
      case 'page': {
        const p = this.sources.page(sourceId);
        return { status: fromDeleted(p), fresh: p ? { title: p.title } : {} };
      }
      case 'database': {
        const d = this.sources.database(sourceId);
        return { status: fromDeleted(d), fresh: d ? { title: d.name } : {} };
      }
      case 'canvas': {
        const c = this.canvases.find((x) => x.id === sourceId) ?? null;
        return { status: fromDeleted(c), fresh: c ? { title: c.name } : {} };
      }
      case 'blob':
        return { status: fromDeleted(this.blobs.get(sourceId) ?? null), fresh: {} };
      default:
        return { status: 'missing', fresh: {} };
    }
  }

  resolveCanvasItemSources(canvasId: string): CanvasItemSourceState[] {
    this.canvas(canvasId);
    const states: CanvasItemSourceState[] = [];
    const stamp = now();
    for (const item of this.liveItems(canvasId)) {
      if (!item.sourceId || !item.sourceType) continue;
      const { status, fresh } = this.sourceState(item.sourceType, item.sourceId);
      let refreshed = false;
      if (status === 'ok') {
        let stored: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(item.sourceSnapshot ?? '{}') as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            stored = parsed as Record<string, unknown>;
          }
        } catch {
          stored = {};
        }
        for (const [k, v] of Object.entries(fresh)) {
          if (stored[k] !== v) {
            stored[k] = v;
            refreshed = true;
          }
        }
        if (refreshed) {
          item.sourceSnapshot = JSON.stringify(stored);
          item.updatedAt = stamp;
          item.hlc = hlc();
        }
      }
      states.push({
        itemId: item.id,
        status,
        sourceSnapshot: item.sourceSnapshot,
        snapshotRefreshed: refreshed,
      });
    }
    return states.sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
  }

  // --- Trash ---

  listTrashedCanvases(workspaceId: string): TrashedCanvas[] {
    return this.canvases
      .filter((c) => c.workspaceId === workspaceId && c.deletedAt)
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
      .map((c) => ({
        id: c.id,
        name: c.name,
        icon: c.icon,
        deletedAt: c.deletedAt ?? '',
        itemCount: this.liveItems(c.id).length,
      }));
  }

  purgeCanvas(id: string): void {
    const c = this.canvas(id);
    if (!c.deletedAt) {
      throw new CanvasValidationError(
        'That canvas is not in the Trash, so it cannot be deleted for good.',
      );
    }
    const itemIds = new Set(this.items.filter((i) => i.canvasId === id).map((i) => i.id));
    for (const itemId of itemIds) {
      this.textSnapshots.delete(itemId);
      this.textUpdates.delete(itemId);
    }
    this.connectors = this.connectors.filter((x) => x.canvasId !== id);
    this.items = this.items.filter((i) => i.canvasId !== id);
    this.canvases = this.canvases.filter((x) => x.id !== id);
  }
}

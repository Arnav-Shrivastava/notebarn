// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type AlignMode,
  type ArrangeMode,
  alignRects,
  arrange,
  arrangeChange,
  buildClipboardPayload,
  CANVAS_CLIPBOARD_MIME,
  type CanvasClipboardPayload,
  type CanvasColor,
  type CanvasConnector,
  type CanvasHistory,
  type CanvasItem,
  type ChangeSet,
  carriedMembers,
  createConnectorChange,
  createItemsChange,
  type DistributeAxis,
  DUPLICATE_OFFSET,
  deleteChange,
  deleteSectionChange,
  displayRect as displayRectOf,
  distributeRects,
  FractionalIndex,
  freeSpot,
  groupChange,
  type HighlightDragPayload,
  type HistoryDirection,
  type HistoryResult,
  invertChangeSet,
  isEmptyChangeSet,
  lockChange,
  MAX_CANVAS_IMAGE_BYTES,
  membersOf,
  moveChange,
  NUDGE_STEP,
  nudgeDistance,
  type Point,
  parseClipboardPayload,
  parseStyle,
  plainTextFallback,
  planAccept,
  planAddAll,
  planMembership,
  RESIZE_STEP,
  RESIZE_STEP_LARGE,
  type Rect,
  rectCentre,
  remapPayload,
  reorderChange,
  resizeByKeys,
  resizeChange,
  type SaveCanvasItemYjsUpdateInput,
  type SourceDrop,
  type StepKind,
  type Suggestion,
  sectionTitleChange,
  setRectsAndParentsChange,
  setRectsChange,
  sourceSpec,
  splitLocked,
  styleChange,
  toApplyInput,
  ungroupChange,
  updateConnectorChange,
  type ZOrderCommand,
} from '@notebarn/core';
import { notifySelectionTablesChanged } from '../../lib/canvasSelectionViews';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { historyFor } from './canvasHistory';
import { cardTextState } from './cardDocs';
import { itemTitle, itemTypeLabel } from './presentation';

/** The kinds of item a tool creates by clicking the canvas. */
export type CreateKind = 'card' | 'sticky' | 'text' | 'shape' | 'section';

const DEFAULT_SIZE: Record<CreateKind, { width: number; height: number }> = {
  card: { width: 240, height: 140 },
  sticky: { width: 180, height: 180 },
  text: { width: 220, height: 44 },
  shape: { width: 160, height: 100 },
  section: { width: 480, height: 320 },
};

/** Largest width an image gets when it is first placed, in world units. */
const IMAGE_START_WIDTH = 360;
/** A run of nudges within this many milliseconds is one undo step. */
const NUDGE_MERGE_MS = 900;
/** Cards copied with their stored text: more than this and only the preview text is copied. */
const MAX_TEXT_STATES = 300;

/** What the surface gives the edits: the live rows and the things only it can do. */
export interface EditHost {
  canvasId: string;
  workspaceId: string;
  items: ReadonlyMap<string, CanvasItem>;
  connectors: ReadonlyMap<string, CanvasConnector>;
  /** Updates rows, indexes, geometry and the screen after a step. */
  applyLocal(change: ChangeSet): void;
  getSelection(): string[];
  getSelectedConnector(): string | null;
  /** Selects items (a whole group at once) or one connector; `null` clears. */
  setSelection(ids: string[], connectorId?: string | null): void;
  announce(message: string): void;
  showError(message: string): void;
  /** A toast with an Undo button. */
  toastUndo(message: string, undo: () => void): void;
  /** Where new items go: the pointer if it is over the canvas, else the middle of the view. */
  anchorWorld(): Point;
  startEditing(id: string): void;
  /** The open section holding a world point, from the spatial index; `ignore` are skipped. */
  findSection(point: Point, ignore: ReadonlySet<string>): CanvasItem | null;
  /** True for an item hidden because its section is collapsed. */
  isHidden(id: string): boolean;
  /** Asks what to do with the cards left in a section that is being deleted. */
  confirmSectionDelete(title: string, count: number): Promise<'keep' | 'delete' | 'cancel'>;
}

function newId(): string {
  return crypto.randomUUID();
}

function toBase64(bytes: readonly number[]): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(text: string): number[] {
  const binary = atob(text);
  const out = new Array<number>(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Complete copies by `copyId`, so a paste can use stored card text a clipboard event could not read. */
const richCopies = new Map<string, CanvasClipboardPayload>();
let lastCopyId: string | null = null;

const STEP_TEXT: Record<StepKind, string> = {
  move: 'canvas.step.move',
  nudge: 'canvas.step.nudge',
  resize: 'canvas.step.resize',
  align: 'canvas.step.align',
  distribute: 'canvas.step.distribute',
  group: 'canvas.step.group',
  ungroup: 'canvas.step.ungroup',
  lock: 'canvas.step.lock',
  unlock: 'canvas.step.unlock',
  reorder: 'canvas.step.reorder',
  create: 'canvas.step.create',
  paste: 'canvas.step.paste',
  duplicate: 'canvas.step.duplicate',
  delete: 'canvas.step.delete',
  connect: 'canvas.step.connect',
  reroute_connector: 'canvas.step.reroute_connector',
  edit_connector: 'canvas.step.edit_connector',
  label_connector: 'canvas.step.label_connector',
  delete_connector: 'canvas.step.delete_connector',
  edit_item: 'canvas.step.edit_item',
  arrange: 'canvas.step.arrange',
  collapse: 'canvas.step.collapse',
  suggestion: 'canvas.step.suggestion',
};

export function stepText(kind: StepKind): string {
  return t(STEP_TEXT[kind] as Parameters<typeof t>[0]);
}

/**
 * Every edit the canvas makes. An edit builds a change set, shows it at once, writes it in one
 * transaction (`apply_canvas_changes`) and records it for undo. If the write fails the change is
 * taken back off the screen and out of the history, with a message the person can act on.
 */
export function createEdits(hostRef: { current: EditHost }) {
  const host = () => hostRef.current;
  const history: CanvasHistory = historyFor(hostRef.current.canvasId);
  /** Writes run one after another, so an undo never overtakes the step it undoes. */
  let queue: Promise<unknown> = Promise.resolve();
  let lastNudge: { at: number; ids: string } | null = null;

  const live = () => [...host().items.values()];

  const topOrderKey = (): string | null => {
    let top: string | null = null;
    for (const i of host().items.values()) if (top === null || i.orderKey > top) top = i.orderKey;
    return top;
  };

  const write = async (
    change: ChangeSet,
    direction: HistoryDirection | 'do',
    cardText: SaveCanvasItemYjsUpdateInput[] = [],
  ): Promise<void> => {
    const h = host();
    await ipc.applyCanvasChanges(
      toApplyInput(h.workspaceId, h.canvasId, change, {
        undoing: direction === 'undo',
        cardText,
      }),
    );
    notifySelectionTablesChanged();
  };

  // Undo and redo are real writes against the same canvas, applied to the screen first.
  history.setApply(async (change, direction) => {
    host().applyLocal(change);
    try {
      await write(change, direction);
    } catch (err) {
      host().applyLocal(invertChangeSet(change));
      throw err;
    }
  });

  /** Shows `change`, records it and writes it. Returns whether it was saved. */
  const commit = async (
    change: ChangeSet,
    options: { cardText?: SaveCanvasItemYjsUpdateInput[]; amend?: boolean } = {},
  ): Promise<boolean> => {
    if (isEmptyChangeSet(change)) return false;
    const h = host();
    h.applyLocal(change);
    const merged = options.amend ? history.amendLast(change) : false;
    if (!merged) history.record(change);
    const saved = queue.then(async () => {
      try {
        await write(change, 'do', options.cardText);
        return true;
      } catch (err) {
        console.error('Failed to save a canvas change:', err);
        host().applyLocal(invertChangeSet(change));
        history.discard(change);
        host().showError(t('canvas.write_failed'));
        return false;
      }
    });
    queue = saved;
    return saved;
  };

  const report = (result: HistoryResult, direction: HistoryDirection) => {
    if (result.status === 'nothing') {
      host().announce(
        t(direction === 'undo' ? 'canvas.nothing_to_undo' : 'canvas.nothing_to_redo'),
      );
    } else if (result.status === 'failed') {
      console.error('Failed to save an undo or redo:', result.error);
      host().showError(t(direction === 'undo' ? 'canvas.undo_failed' : 'canvas.redo_failed'));
    } else {
      host().announce(
        t(direction === 'undo' ? 'canvas.undid' : 'canvas.redid', {
          step: stepText(result.label),
        }),
      );
    }
  };

  const undo = async () => {
    await queue;
    const h = host();
    const result = await history.undo();
    report(result, 'undo');
    if (result.status === 'done') h.setSelection(h.getSelection().filter((id) => h.items.has(id)));
  };

  const redo = async () => {
    await queue;
    const h = host();
    const result = await history.redo();
    report(result, 'redo');
    if (result.status === 'done') h.setSelection(h.getSelection().filter((id) => h.items.has(id)));
  };

  const selectedItems = (): CanvasItem[] => {
    const h = host();
    return h.getSelection().flatMap((id) => {
      const i = h.items.get(id);
      return i ? [i] : [];
    });
  };

  /** The sentence about locked items the last `editable()` left out, added to the next message. */
  let skippedNote = '';

  /** The selected items that may change; locked ones are left out and reported. */
  const editable = (): CanvasItem[] => {
    const h = host();
    const { editable: free, locked } = splitLocked(h.items, h.getSelection());
    skippedNote = locked.length > 0 ? t('canvas.skipped_locked', { count: locked.length }) : '';
    return free;
  };

  /** Announces `message`, with the note about skipped locked items when there was one. */
  const done = (message: string): void => {
    host().announce(skippedNote ? `${message} ${skippedNote}` : message);
    skippedNote = '';
  };

  const makeItem = (
    itemType: string,
    rect: Rect,
    over: Partial<CanvasItem> = {},
    orderKey?: string,
  ): CanvasItem => {
    const h = host();
    const stamp = new Date().toISOString();
    return {
      id: newId(),
      workspaceId: h.workspaceId,
      canvasId: h.canvasId,
      itemType,
      sourceId: null,
      sourceType: null,
      sourceSnapshot: null,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      content: null,
      style: null,
      orderKey: orderKey ?? FractionalIndex.midpoint(topOrderKey(), null),
      parentItemId: null,
      groupId: null,
      isLocked: false,
      textPreview: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
      ...over,
    };
  };

  /** The open section a new or moved box would sit in (its centre is inside), if any. */
  const sectionHolding = (rect: Rect, ignore: ReadonlySet<string> = new Set()) =>
    host().findSection(rectCentre(rect), ignore);

  /** A new item of `kind` centred on `at` (the pointer, or the middle of the view). */
  const createItem = async (
    kind: CreateKind,
    at?: Point,
    shape = 'rectangle',
  ): Promise<string | null> => {
    const h = host();
    const size = DEFAULT_SIZE[kind];
    const centre = at ?? h.anchorWorld();
    const rect = {
      x: Math.round(centre.x - size.width / 2),
      y: Math.round(centre.y - size.height / 2),
      ...size,
    };
    const over: Partial<CanvasItem> = {};
    if (kind === 'shape') over.style = JSON.stringify({ shape });
    if (kind === 'text') over.style = JSON.stringify({ textSize: 'medium' });
    if (kind === 'section') {
      over.content = t('canvas.new_section_title');
      over.style = JSON.stringify({ layout: 'free' });
      if (sectionHolding(rect)) {
        h.announce(t('canvas.section.nested_refused'));
        h.showError(t('canvas.section.nested_refused'));
        return null;
      }
    } else {
      over.parentItemId = sectionHolding(rect)?.id ?? null;
    }
    const item = makeItem(kind, rect, over);
    const saved = await commit(createItemsChange([item], [], 'create'));
    if (!saved) return null;
    h.setSelection([item.id]);
    h.announce(t('canvas.created', { type: itemTypeLabel(kind) }));
    if (kind === 'card' || kind === 'sticky' || kind === 'text') h.startEditing(item.id);
    return item.id;
  };

  const addImages = async (files: readonly File[], at?: Point): Promise<void> => {
    const h = host();
    const created: CanvasItem[] = [];
    let centre = at ?? h.anchorWorld();
    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        h.showError(t('canvas.image_not_image'));
        continue;
      }
      if (file.size > MAX_CANVAS_IMAGE_BYTES) {
        h.showError(t('canvas.image_too_large'));
        continue;
      }
      try {
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
        const stored = await ipc.storeCanvasImage({
          workspaceId: h.workspaceId,
          filename: file.name || 'image',
          mimeType: file.type,
          bytes,
        });
        let natural = { width: 4, height: 3 };
        try {
          const bitmap = await createImageBitmap(file);
          natural = { width: bitmap.width, height: bitmap.height };
          bitmap.close();
        } catch {
          // The size is only a starting point; a 4 by 3 box is fine when it cannot be read.
        }
        const width = Math.min(IMAGE_START_WIDTH, natural.width);
        const height = Math.max(32, Math.round((width * natural.height) / natural.width));
        const rect = {
          x: Math.round(centre.x - width / 2),
          y: Math.round(centre.y - height / 2),
          width,
          height,
        };
        created.push(
          makeItem(
            'image',
            rect,
            {
              sourceType: 'blob',
              sourceId: stored.blobId,
              sourceSnapshot: JSON.stringify({ title: file.name || undefined }),
              parentItemId: sectionHolding(rect)?.id ?? null,
            },
            created.length > 0
              ? FractionalIndex.midpoint(created.at(-1)?.orderKey, null)
              : undefined,
          ),
        );
        centre = { x: centre.x + 24, y: centre.y + 24 };
      } catch (err) {
        console.error('Failed to add an image:', err);
        h.showError(err instanceof Error && err.message ? err.message : t('canvas.image_failed'));
      }
    }
    if (created.length === 0) return;
    if (await commit(createItemsChange(created, [], 'create'))) {
      h.setSelection(created.map((i) => i.id));
      h.announce(t('canvas.created', { type: itemTypeLabel('image') }));
    }
  };

  const deleteSelection = async (): Promise<void> => {
    const h = host();
    const items = editable();
    const connectorId = h.getSelectedConnector();
    const connector = connectorId ? h.connectors.get(connectorId) : undefined;
    if (items.length === 0 && !connector) {
      if (h.getSelection().length === 0) h.announce(t('canvas.nothing_selected'));
      return;
    }
    // A section with cards that are not selected asks what to do with them.
    const chosen = new Set(items.map((i) => i.id));
    const sectionRows: ChangeSet['items'] = [];
    const handled = new Set<string>();
    let alsoDeleted = 0;
    let keptCount = 0;
    let lastSection: CanvasItem | null = null;
    for (const section of items.filter((i) => i.itemType === 'section')) {
      const left = membersOf(h.items.values(), section.id).filter((m) => !chosen.has(m.id));
      if (left.length === 0) continue;
      const answer = await h.confirmSectionDelete(itemTitle(section), left.length);
      if (answer === 'cancel') return;
      const part = deleteSectionChange(section, left, answer);
      sectionRows.push(...part.items);
      handled.add(section.id);
      lastSection = section;
      const removed = part.items.filter((r) => r.after === null && r.id !== section.id).length;
      alsoDeleted += removed;
      keptCount += left.length - removed;
    }
    const plain = deleteChange(
      items.filter((i) => !handled.has(i.id)),
      connector && items.length === 0 ? [connector] : [],
    );
    const change: ChangeSet = {
      ...plain,
      items: [...plain.items, ...sectionRows],
      label: items.length === 0 ? 'delete_connector' : 'delete',
    };
    if (!(await commit(change))) return;
    h.setSelection([]);
    const total = items.length + alsoDeleted;
    const message = lastSection
      ? alsoDeleted > 0
        ? t('canvas.section.deleted_with', { title: itemTitle(lastSection), count: alsoDeleted })
        : t('canvas.section.deleted_keeping', { title: itemTitle(lastSection), count: keptCount })
      : items.length > 0
        ? t('canvas.deleted_items', { count: total })
        : t('canvas.connector_deleted');
    h.announce(message);
    h.toastUndo(message, () => void undo());
  };

  const withTextStates = async (items: readonly CanvasItem[]) => {
    const text: Record<string, { update: string; plainText: string }> = {};
    const cards = items.filter((i) => ['card', 'sticky', 'text'].includes(i.itemType));
    if (cards.length > MAX_TEXT_STATES) return text;
    await Promise.all(
      cards.map(async (card) => {
        try {
          const state = await cardTextState(card.id, card.textPreview ?? '');
          if (state) text[card.id] = { update: toBase64(state.update), plainText: state.plainText };
        } catch (err) {
          console.error('Failed to read card text for a copy:', err);
        }
      }),
    );
    return text;
  };

  /**
   * The copy for a clipboard event: set what is known now (the private format and plain text),
   * and finish the complete copy, with stored card text, in the background.
   */
  const copyForEvent = (): { json: string; text: string } | null => {
    const h = host();
    const items = selectedItems();
    if (items.length === 0) return null;
    const copyId = newId();
    const payload = buildClipboardPayload(h.canvasId, copyId, items, h.connectors.values());
    richCopies.set(copyId, payload);
    lastCopyId = copyId;
    void withTextStates(items).then((cardText) => {
      richCopies.set(copyId, { ...payload, cardText });
    });
    h.announce(t('canvas.copied', { count: items.length }));
    return {
      json: JSON.stringify(payload),
      text: plainTextFallback(items, itemTitle),
    };
  };

  const copy = (): void => {
    const data = copyForEvent();
    if (data) {
      // The clipboard event path is the main one; this covers the palette and the toolbar.
      void navigator.clipboard?.writeText(data.text).catch(() => undefined);
    } else {
      host().announce(t('canvas.nothing_selected'));
    }
  };

  const cut = async (): Promise<void> => {
    if (!copyForEvent()) {
      host().announce(t('canvas.nothing_selected'));
      return;
    }
    await deleteSelection();
  };

  const cardTextFor = (
    payload: CanvasClipboardPayload,
    idMap: Map<string, string>,
  ): SaveCanvasItemYjsUpdateInput[] => {
    const h = host();
    const out: SaveCanvasItemYjsUpdateInput[] = [];
    for (const [oldId, state] of Object.entries(payload.cardText)) {
      const itemId = idMap.get(oldId);
      if (!itemId) continue;
      out.push({
        workspaceId: h.workspaceId,
        itemId,
        updateBinary: fromBase64(state.update),
        plainText: state.plainText,
      });
    }
    return out;
  };

  /** Puts a copy on this canvas: new ids, remapped groups and connectors, links kept. */
  const pastePayload = async (
    payload: CanvasClipboardPayload,
    options: { centreAt?: Point; offset?: Point; label?: StepKind } = {},
  ): Promise<void> => {
    const h = host();
    const rich = richCopies.get(payload.copyId) ?? payload;
    const copyOf = remapPayload(rich, {
      workspaceId: h.workspaceId,
      canvasId: h.canvasId,
      newId,
      centreAt: options.offset ? undefined : (options.centreAt ?? h.anchorWorld()),
      offset: options.offset,
      topOrderKey: topOrderKey(),
      now: new Date().toISOString(),
    });
    // A pasted item starts unlocked-as-copied but never inherits a section from another canvas.
    const change = createItemsChange(copyOf.items, copyOf.connectors, options.label ?? 'paste');
    if (!(await commit(change, { cardText: cardTextFor(rich, copyOf.idMap) }))) return;
    h.setSelection(copyOf.items.map((i) => i.id));
    h.announce(
      t(options.label === 'duplicate' ? 'canvas.duplicated' : 'canvas.pasted', {
        count: copyOf.items.length,
      }),
    );
  };

  const pasteText = async (text: string, at?: Point): Promise<void> => {
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (!clean) return;
    const h = host();
    const size = DEFAULT_SIZE.card;
    const centre = at ?? h.anchorWorld();
    const item = makeItem(
      'card',
      {
        x: Math.round(centre.x - size.width / 2),
        y: Math.round(centre.y - size.height / 2),
        ...size,
      },
      { textPreview: clean.slice(0, 2000) },
    );
    if (await commit(createItemsChange([item], [], 'paste'))) {
      h.setSelection([item.id]);
      h.announce(t('canvas.pasted', { count: 1 }));
    }
  };

  /** A paste event: the private format, an image, or plain text, in that order. */
  const pasteFromEvent = (data: DataTransfer): boolean => {
    const raw = data.getData(CANVAS_CLIPBOARD_MIME) || data.getData('text/plain');
    const payload = raw ? parseClipboardPayload(raw) : null;
    if (payload) {
      void pastePayload(payload);
      return true;
    }
    const images = [...data.files].filter((f) => f.type.startsWith('image/'));
    if (images.length > 0) {
      void addImages(images);
      return true;
    }
    if (raw.trim() !== '') {
      void pasteText(raw);
      return true;
    }
    return false;
  };

  /** Paste with no clipboard event (the palette, the toolbar): the last copy made in the app. */
  const pasteLast = async (): Promise<void> => {
    const payload = lastCopyId ? richCopies.get(lastCopyId) : undefined;
    if (!payload) {
      host().announce(t('canvas.nothing_to_paste'));
      return;
    }
    await pastePayload(payload);
  };

  const duplicate = async (): Promise<void> => {
    const h = host();
    const items = selectedItems();
    if (items.length === 0) {
      h.announce(t('canvas.nothing_selected'));
      return;
    }
    const copyId = newId();
    const cardText = await withTextStates(items);
    const payload = {
      ...buildClipboardPayload(h.canvasId, copyId, items, h.connectors.values()),
      cardText,
    };
    richCopies.set(copyId, payload);
    await pastePayload(payload, {
      offset: { x: DUPLICATE_OFFSET, y: DUPLICATE_OFFSET },
      label: 'duplicate',
    });
  };

  const group = async (): Promise<void> => {
    const items = editable();
    if (items.length < 2) {
      host().announce(t('canvas.need_two_items'));
      return;
    }
    if (await commit(groupChange(items, newId()))) {
      done(t('canvas.grouped', { count: items.length }));
    }
  };

  const ungroup = async (): Promise<void> => {
    const items = editable().filter((i) => i.groupId);
    if (items.length === 0) {
      host().announce(t('canvas.not_grouped'));
      return;
    }
    if (await commit(ungroupChange(items))) {
      done(t('canvas.ungrouped', { count: items.length }));
    }
  };

  const setLocked = async (locked: boolean): Promise<void> => {
    const items = selectedItems().filter((i) => i.isLocked !== locked);
    if (items.length === 0) {
      host().announce(t('canvas.nothing_selected'));
      return;
    }
    if (await commit(lockChange(items, locked))) {
      host().announce(
        t(locked ? 'canvas.locked_items' : 'canvas.unlocked_items', { count: items.length }),
      );
    }
  };

  const reorder = async (command: ZOrderCommand): Promise<void> => {
    const items = editable();
    if (items.length === 0) {
      host().announce(t('canvas.nothing_selected'));
      return;
    }
    const change = reorderChange(
      live(),
      items.map((i) => i.id),
      command,
    );
    if (isEmptyChangeSet(change)) {
      host().announce(t('canvas.already_there'));
      return;
    }
    if (await commit(change)) done(t(`canvas.order.${command}` as Parameters<typeof t>[0]));
  };

  const align = async (mode: AlignMode): Promise<void> => {
    const items = editable();
    if (items.length < 2) {
      host().announce(t('canvas.need_two_items'));
      return;
    }
    const rects = alignRects(items, mode);
    if (await commit(setRectsChange(items, rects, 'align'))) {
      done(t('canvas.aligned', { mode: t(`canvas.align.${mode}` as Parameters<typeof t>[0]) }));
    }
  };

  const distribute = async (axis: DistributeAxis): Promise<void> => {
    const items = editable();
    if (items.length < 3) {
      host().announce(t('canvas.need_three_items'));
      return;
    }
    const rects = distributeRects(items, axis);
    if (await commit(setRectsChange(items, rects, 'distribute'))) {
      done(
        t('canvas.distributed', {
          axis: t(`canvas.distribute.${axis}` as Parameters<typeof t>[0]),
        }),
      );
    }
  };

  const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;

  const nudge = async (
    direction: keyof typeof DIRECTIONS,
    modifiers: { shift: boolean; alt: boolean },
  ): Promise<void> => {
    const items = editable();
    if (items.length === 0) {
      host().announce(t('canvas.nothing_selected'));
      return;
    }
    const step = nudgeDistance(modifiers) || NUDGE_STEP;
    const [dx, dy] = DIRECTIONS[direction];
    // The cards of a nudged section go with it; locked ones stay and leave the section.
    const { carried, left } = carriedMembers(live(), items);
    const moving = [...items, ...carried];
    const rects = new Map(
      moving.map((i) => [
        i.id,
        { x: i.x + dx * step, y: i.y + dy * step, width: i.width, height: i.height },
      ]),
    );
    const change = buildMove(moving, rects, 'nudge', new Set(carried.map((c) => c.id)), left);
    if (!change) return;
    const key = items
      .map((i) => i.id)
      .sort()
      .join(',');
    const now = Date.now();
    const amend =
      lastNudge !== null && lastNudge.ids === key && now - lastNudge.at < NUDGE_MERGE_MS;
    lastNudge = { at: now, ids: key };
    if (await commit(change, { amend })) {
      done(t('canvas.nudged', { count: items.length }));
    }
  };

  /** Alt+Shift+arrow: grows or shrinks every selected item from its bottom-right corner. */
  const resizeSelected = async (
    direction: keyof typeof DIRECTIONS,
    large: boolean,
  ): Promise<void> => {
    const items = editable();
    if (items.length === 0) {
      host().announce(t('canvas.nothing_selected'));
      return;
    }
    const step = large ? RESIZE_STEP_LARGE : RESIZE_STEP;
    const rects = new Map(items.map((i) => [i.id, resizeByKeys(i, direction, step)]));
    if (await commit(setRectsChange(items, rects, 'resize'), { amend: false })) {
      done(t('canvas.resized_by_keys', { count: items.length }));
    }
  };

  const selectAll = (): void => {
    const h = host();
    const ids = [...h.items.keys()].filter((id) => !h.isHidden(id));
    h.setSelection(ids);
    h.announce(t('canvas.selected_all', { count: ids.length }));
  };

  // --- Connectors ---

  const connect = async (
    fromId: string,
    toId: string,
    sides: { fromSide?: string; toSide?: string } = {},
  ): Promise<string | null> => {
    const h = host();
    if (fromId === toId || !h.items.has(fromId) || !h.items.has(toId)) {
      h.announce(t('canvas.connect_two_items'));
      return null;
    }
    const stamp = new Date().toISOString();
    const connector: CanvasConnector = {
      id: newId(),
      workspaceId: h.workspaceId,
      canvasId: h.canvasId,
      fromItemId: fromId,
      toItemId: toId,
      fromSide: sides.fromSide ?? 'auto',
      toSide: sides.toSide ?? 'auto',
      route: 'curve',
      label: null,
      arrowStart: 'none',
      arrowEnd: 'arrow',
      lineStyle: 'solid',
      color: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      hlc: stamp,
    };
    if (!(await commit(createConnectorChange(connector)))) return null;
    const from = h.items.get(fromId);
    const to = h.items.get(toId);
    h.setSelection([], connector.id);
    h.announce(
      t('canvas.connected', { from: from ? itemTitle(from) : '', to: to ? itemTitle(to) : '' }),
    );
    return connector.id;
  };

  const updateConnector = async (
    id: string,
    patch: Partial<CanvasConnector>,
    kind: StepKind = 'edit_connector',
  ): Promise<boolean> => {
    const c = host().connectors.get(id);
    if (!c) return false;
    return commit(updateConnectorChange(c, patch, kind));
  };

  /** Moves one end of a connector to another item (or another side of the same one). */
  const reroute = async (
    id: string,
    end: 'from' | 'to',
    itemId: string,
    side = 'auto',
  ): Promise<boolean> => {
    const h = host();
    const c = h.connectors.get(id);
    if (!c) return false;
    const other = end === 'from' ? c.toItemId : c.fromItemId;
    if (itemId === other) {
      h.announce(t('canvas.connect_two_items'));
      return false;
    }
    const patch =
      end === 'from' ? { fromItemId: itemId, fromSide: side } : { toItemId: itemId, toSide: side };
    const saved = await updateConnector(id, patch, 'reroute_connector');
    if (saved) h.announce(t('canvas.rerouted'));
    return saved;
  };

  const deleteConnector = async (id: string): Promise<void> => {
    const c = host().connectors.get(id);
    if (!c) return;
    if (await commit(deleteChange([], [c]))) {
      host().setSelection([]);
      host().announce(t('canvas.connector_deleted'));
      host().toastUndo(t('canvas.connector_deleted'), () => void undo());
    }
  };

  /** Edits the label of a connector (an empty label clears it). */
  const labelConnector = async (id: string, label: string): Promise<boolean> => {
    const c = host().connectors.get(id);
    if (!c || (c.label ?? '') === label.trim()) return false;
    return updateConnector(id, { label: label.trim() || null }, 'label_connector');
  };

  /**
   * A move as one step: the new boxes and, in the same step, the section each card now belongs
   * to (its centre is inside it). `carried` cards moved only because their section did, so their
   * membership stays; `left` are locked cards a section was moved away from. Returns `null` and
   * says why when a section would end up inside another one.
   */
  const buildMove = (
    items: readonly CanvasItem[],
    rects: ReadonlyMap<string, Rect>,
    label: StepKind,
    carried: ReadonlySet<string>,
    left: readonly CanvasItem[],
  ): ChangeSet | null => {
    const h = host();
    const plan = planMembership(items, rects, (p, ignore) => h.findSection(p, ignore), carried);
    if (plan.refused.length > 0) {
      h.announce(t('canvas.section.nested_refused'));
      h.showError(t('canvas.section.nested_refused'));
      return null;
    }
    const parents = new Map(plan.parents);
    for (const m of left) parents.set(m.id, null);
    const change = setRectsAndParentsChange([...items, ...left], rects, parents, label);
    const joined = [...plan.parents.values()].filter((p): p is string => p !== null);
    const first = joined[0] ? h.items.get(joined[0]) : undefined;
    if (first) {
      h.announce(t('canvas.section.joined', { count: joined.length, title: itemTitle(first) }));
    } else if (parents.size > 0) {
      h.announce(t('canvas.section.left', { count: parents.size }));
    }
    return change;
  };

  /** Applies a finished move, resize or reshape gesture as one step. */
  const applyRects = (
    items: readonly CanvasItem[],
    rects: ReadonlyMap<string, Rect>,
    label: StepKind,
    options: { carried?: ReadonlySet<string>; left?: readonly CanvasItem[] } = {},
  ): Promise<boolean> => {
    if (label !== 'move') return commit(setRectsChange(items, rects, label));
    const change = buildMove(items, rects, label, options.carried ?? new Set(), options.left ?? []);
    return change ? commit(change) : Promise.resolve(false);
  };

  // --- Sources: what a drop or "Add to canvas" puts on the canvas (prompt 4.4) ---

  const rectOfItem = (i: CanvasItem): Rect => ({
    x: i.x,
    y: i.y,
    width: i.width,
    height: i.height,
  });

  /**
   * A card for a dragged or chosen source. Dropped at `at` it is centred there; with no `at` (the
   * "Add to canvas" path) it goes to the nearest free spot to the middle of the view.
   */
  const dropSource = async (drop: SourceDrop, at?: Point): Promise<boolean> => {
    const h = host();
    const spec = sourceSpec(drop);
    const size = { width: spec.width, height: spec.height };
    const anchor = at ?? h.anchorWorld();
    const topLeft = at
      ? { x: Math.round(anchor.x - size.width / 2), y: Math.round(anchor.y - size.height / 2) }
      : freeSpot(
          live().map(rectOfItem),
          { x: Math.round(anchor.x - size.width / 2), y: Math.round(anchor.y - size.height / 2) },
          size,
        );
    const rect = { ...topLeft, ...size };
    const item = makeItem(spec.itemType, rect, {
      sourceType: spec.sourceType ?? null,
      sourceId: spec.sourceId ?? null,
      sourceSnapshot: spec.sourceSnapshot ?? null,
      textPreview: spec.textPreview ?? null,
      parentItemId: at ? (sectionHolding(rect)?.id ?? null) : null,
    });
    if (!(await commit(createItemsChange([item], [], 'create')))) return false;
    h.setSelection([item.id]);
    h.announce(
      t('canvas.source_added', { type: itemTypeLabel(spec.itemType), title: itemTitle(item) }),
    );
    return true;
  };

  /** Plain text or a link dropped on the canvas becomes a text item. */
  const dropText = async (text: string, at: Point): Promise<boolean> => {
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (!clean) return false;
    const h = host();
    const size = { width: 260, height: 64 };
    const rect = {
      x: Math.round(at.x - size.width / 2),
      y: Math.round(at.y - size.height / 2),
      ...size,
    };
    const item = makeItem('text', rect, {
      textPreview: clean.slice(0, 2000),
      style: JSON.stringify({ textSize: 'medium' }),
      parentItemId: sectionHolding(rect)?.id ?? null,
    });
    if (!(await commit(createItemsChange([item], [], 'create')))) return false;
    h.setSelection([item.id]);
    h.announce(t('canvas.created', { type: itemTypeLabel('text') }));
    return true;
  };

  /**
   * "Add all highlights from this paper": a section titled with the paper and one card per
   * annotation, in one step. Annotations already on this canvas are left out, so running it again
   * adds only what is new.
   */
  const addAllHighlights = async (input: {
    title: string;
    annotations: readonly HighlightDragPayload[];
  }): Promise<{ added: number; skipped: number }> => {
    const h = host();
    const existing = new Set<string>();
    for (const i of h.items.values()) {
      if (i.sourceType === 'annotation' && i.sourceId) existing.add(i.sourceId);
    }
    const anchor = h.anchorWorld();
    const plan = planAddAll({
      title: input.title,
      annotations: input.annotations,
      existing,
      taken: live().map(rectOfItem),
      from: { x: Math.round(anchor.x - 300), y: Math.round(anchor.y - 200) },
    });
    if (!plan) {
      h.announce(t('canvas.add_all_none', { count: input.annotations.length, title: input.title }));
      return { added: 0, skipped: input.annotations.length };
    }
    let key = topOrderKey();
    const nextKey = () => {
      key = FractionalIndex.midpoint(key, null);
      return key;
    };
    const section = makeItem(
      'section',
      {
        x: plan.section.x,
        y: plan.section.y,
        width: plan.section.width,
        height: plan.section.height,
      },
      { content: plan.section.title, style: JSON.stringify({ layout: 'grid' }) },
      nextKey(),
    );
    const cards = plan.cards.map((c) =>
      makeItem(
        c.spec.itemType,
        { x: c.x, y: c.y, width: c.spec.width, height: c.spec.height },
        {
          sourceType: c.spec.sourceType ?? null,
          sourceId: c.spec.sourceId ?? null,
          sourceSnapshot: c.spec.sourceSnapshot ?? null,
          textPreview: c.spec.textPreview ?? null,
          parentItemId: section.id,
        },
        nextKey(),
      ),
    );
    if (!(await commit(createItemsChange([section, ...cards], [], 'create')))) {
      return { added: 0, skipped: plan.skipped };
    }
    h.setSelection([section.id]);
    h.announce(
      plan.skipped > 0
        ? t('canvas.add_all_done_skipped', {
            added: cards.length,
            title: input.title,
            skipped: plan.skipped,
          })
        : t('canvas.add_all_done', { added: cards.length, title: input.title }),
    );
    return { added: cards.length, skipped: plan.skipped };
  };

  // --- Sections: title, colour, collapse, arrange and suggestions (prompt 4.5) ---

  /** The one section that is selected, if exactly one item is selected and it is a section. */
  const selectedSection = (): CanvasItem | null => {
    const picked = selectedItems();
    const one = picked.length === 1 ? picked[0] : undefined;
    return one?.itemType === 'section' ? one : null;
  };

  /** The section a command acts on: the one selected, else the one that holds every selected card. */
  const targetSection = (): CanvasItem | null => {
    const picked = selectedItems();
    const own = selectedSection();
    if (own) return own;
    const parents = new Set(picked.map((i) => i.parentItemId));
    const only = parents.size === 1 ? [...parents][0] : null;
    return only ? (host().items.get(only) ?? null) : null;
  };

  const setSectionTitle = async (id: string, title: string): Promise<boolean> => {
    const h = host();
    const section = h.items.get(id);
    if (section?.itemType !== 'section') return false;
    if (section.isLocked) {
      h.announce(t('canvas.is_locked'));
      return false;
    }
    const clean = title.trim() || t('canvas.new_section_title');
    if ((section.content ?? '') === clean) return false;
    const saved = await commit(sectionTitleChange(section, clean));
    if (saved) h.announce(t('canvas.section.renamed', { title: clean }));
    return saved;
  };

  const setSectionColour = async (color: CanvasColor | null): Promise<boolean> => {
    const h = host();
    const section = selectedSection();
    if (!section) {
      h.announce(t('canvas.section.not_a_section'));
      return false;
    }
    if (section.isLocked) {
      h.announce(t('canvas.is_locked'));
      return false;
    }
    if (parseStyle(section.style).color === (color ?? undefined)) return false;
    const saved = await commit(styleChange([section], { color: color ?? undefined }, 'edit_item'));
    if (saved) {
      h.announce(
        color
          ? t('canvas.section.coloured', {
              title: itemTitle(section),
              colour: t(`canvas.colour.${color}` as Parameters<typeof t>[0]),
            })
          : t('canvas.section.uncoloured', { title: itemTitle(section) }),
      );
    }
    return saved;
  };

  /** Collapses an open section or opens a collapsed one; saved in its style, one undo step. */
  const toggleCollapse = async (id?: string): Promise<boolean> => {
    const h = host();
    const section = id ? h.items.get(id) : selectedSection();
    if (section?.itemType !== 'section') {
      h.announce(t('canvas.section.not_a_section'));
      return false;
    }
    if (section.isLocked) {
      h.announce(t('canvas.is_locked'));
      return false;
    }
    const collapse = parseStyle(section.style).collapsed !== true;
    const count = membersOf(h.items.values(), section.id).length;
    const saved = await commit(
      styleChange([section], { collapsed: collapse ? true : undefined }, 'collapse'),
    );
    if (saved) {
      h.announce(
        collapse
          ? t('canvas.section.collapsed', { title: itemTitle(section), count })
          : t('canvas.section.expanded', { title: itemTitle(section) }),
      );
    }
    return saved;
  };

  /** Arranges the cards of a section as a grid, list, row or mind map, as one undo step. */
  const arrangeSection = async (mode: ArrangeMode): Promise<boolean> => {
    const h = host();
    const section = targetSection();
    if (!section) {
      h.announce(t('canvas.arrange_need_section'));
      return false;
    }
    if (section.isLocked) {
      h.announce(t('canvas.arrange_locked_section'));
      return false;
    }
    const members = membersOf(h.items.values(), section.id);
    const root = selectedItems().find((i) => i.parentItemId === section.id);
    const result = arrange(mode, {
      section: { x: section.x, y: section.y, width: section.width, height: section.height },
      members: members.map((m) => ({
        id: m.id,
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
        locked: m.isLocked,
      })),
      links: [...h.connectors.values()].map((c) => ({ from: c.fromItemId, to: c.toItemId })),
      rootId: root?.id ?? null,
    });
    const title = itemTitle(section);
    if (result.status === 'no_connectors') {
      h.announce(t('canvas.arrange_no_connectors', { title }));
      return false;
    }
    if (result.status === 'empty') {
      h.announce(t('canvas.arrange_empty', { title }));
      return false;
    }
    const change = arrangeChange(section, members, result, mode);
    if (isEmptyChangeSet(change)) {
      h.announce(t('canvas.already_there'));
      return false;
    }
    if (!(await commit(change))) return false;
    const message = t('canvas.arranged', {
      title,
      mode: t(`canvas.arranged_mode.${mode}` as Parameters<typeof t>[0]),
      count: result.rects.size,
    });
    h.announce(
      result.locked.length > 0
        ? `${message} ${t('canvas.skipped_locked', { count: result.locked.length })}`
        : message,
    );
    return true;
  };

  /**
   * Accepts layout suggestions: each makes a section near its cards and moves them into it as a
   * grid. All of them are one step, so one undo takes them all back. A suggestion whose cards
   * have changed since it was made (moved into a section, locked, deleted) is skipped.
   */
  const acceptSuggestions = async (
    list: readonly Suggestion[],
  ): Promise<{ sections: number; cards: number }> => {
    const h = host();
    const moving = new Set(list.flatMap((s) => s.memberIds));
    const taken: Rect[] = live()
      .filter((i) => !moving.has(i.id))
      .map((i) => displayRectOf(i));
    let key = topOrderKey();
    const nextKey = () => {
      key = FractionalIndex.midpoint(key, null);
      return key;
    };
    const rows: ChangeSet['items'] = [];
    let sections = 0;
    let cards = 0;
    let last: { title: string; count: number } | null = null;
    for (const suggestion of list) {
      const members = suggestion.memberIds.flatMap((id) => {
        const i = h.items.get(id);
        return i && !i.isLocked && !i.parentItemId && i.itemType !== 'section' ? [i] : [];
      });
      if (members.length < suggestion.memberIds.length) continue;
      const plan = planAccept(members, taken);
      if (!plan) continue;
      const title = suggestion.title ?? t('canvas.suggestion.default_section');
      const section = makeItem(
        'section',
        plan.section,
        { content: title, style: JSON.stringify({ layout: 'grid' }) },
        nextKey(),
      );
      rows.push({ id: section.id, before: null, after: section });
      for (const m of members) {
        const r = plan.rects.get(m.id) as Rect;
        rows.push({
          id: m.id,
          before: m,
          after: {
            ...m,
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            parentItemId: section.id,
          },
        });
      }
      taken.push(plan.section);
      sections += 1;
      cards += members.length;
      last = { title, count: members.length };
    }
    if (
      rows.length === 0 ||
      !(await commit({ label: 'suggestion', items: rows, connectors: [] }))
    ) {
      if (rows.length === 0) h.announce(t('canvas.suggestion.gone'));
      return { sections: 0, cards: 0 };
    }
    h.announce(
      sections === 1 && last
        ? t('canvas.suggestion.accepted', last)
        : t('canvas.suggestion.accepted_all', { sections, count: sections }),
    );
    return { sections, cards };
  };

  return {
    history,
    commit,
    undo,
    redo,
    createItem,
    dropSource,
    dropText,
    addAllHighlights,
    addImages,
    deleteSelection,
    copy,
    copyForEvent,
    cut,
    pasteFromEvent,
    pasteLast,
    duplicate,
    group,
    ungroup,
    setLocked,
    reorder,
    align,
    distribute,
    nudge,
    resizeSelected,
    selectAll,
    connect,
    updateConnector,
    reroute,
    deleteConnector,
    labelConnector,
    applyRects,
    targetSection,
    setSectionTitle,
    setSectionColour,
    toggleCollapse,
    arrangeSection,
    acceptSuggestions,
    resizeOne: (item: CanvasItem, rect: Rect) => commit(resizeChange(item, rect)),
    moveItems: (items: readonly CanvasItem[], dx: number, dy: number) =>
      commit(moveChange(items, dx, dy)),
    flush: () => queue,
  };
}

export type CanvasEdits = ReturnType<typeof createEdits>;

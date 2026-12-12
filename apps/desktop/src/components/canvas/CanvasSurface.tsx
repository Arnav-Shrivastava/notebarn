// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type ArrangeMode,
  anchorPoint,
  CANVAS_DROP_TYPES,
  type CanvasColor,
  type CanvasConnector,
  type CanvasContents,
  type CanvasItem,
  type CanvasItemSignals,
  type CanvasSettings,
  type CanvasSourceStatus,
  type ChangeSet,
  type ConnectorGeometry,
  carriedMembers,
  clampZoom,
  compareLayers,
  computeSnap,
  connectorEndRect,
  connectorGeometry,
  type Direction,
  displayRect,
  distanceToPath,
  easeInOut,
  fitViewport,
  GRID_SIZE,
  handlePoint,
  hiddenByCollapse,
  inSectionHeader,
  interpolateViewport,
  isCollapsedSection,
  LOW_DETAIL_ZOOM,
  nearestSide,
  normalizeWheelDelta,
  type Point,
  parseSettings,
  parseSnapshot,
  parseStyle,
  parseViewport,
  RESIZE_HANDLES,
  type Rect,
  type ResizeHandle,
  readingOrder,
  readSourceDrop,
  rectsIntersect,
  resizeRect,
  type Side,
  SNAP_THRESHOLD_PX,
  type SnapGuide,
  SOURCE_SIZES,
  SpatialIndex,
  type Suggestion,
  scaleRectsBetween,
  screenToWorld,
  scrollIntoView,
  sectionAt,
  selectInPolygon,
  selectInRect,
  selectionBounds,
  splitLocked,
  suggestLayouts,
  unionRects,
  type Viewport,
  visibleWorldRect,
  wheelZoomFactor,
  withGroupMembers,
  ZOOM_STEP,
  zoomAt,
} from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  LayoutGrid,
  toast,
} from '@notebarn/ui';
import {
  Download,
  Grid3x3,
  Lightbulb,
  List,
  Magnet,
  Map as MapIcon,
  Maximize,
  MessageSquareText,
  Presentation,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as React from 'react';
import { requestOpenCanvas } from '../../lib/canvasDirectory';
import { requestOpenSelectionView, takePendingReveal } from '../../lib/canvasSelectionViews';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { requestAskSources } from '../ai/chat/askEvents';
import { NoAiMenuButton } from '../ai/NoAiControl';
import { CanvasItemView, type CardActions } from './CanvasItemView';
import { BUTTON, CanvasTools, SelectionBar, type ShapeKind, type Tool } from './CanvasTools';
import { CardEditor } from './CardEditor';
import { ConnectorBar } from './ConnectorBar';
import { ConnectPicker } from './ConnectPicker';
import { type CanvasCommand, isCanvasCommand } from './canvasCommands';
import { type CanvasEdits, createEdits, type EditHost } from './canvasEdits';
import { registerOpenEdits } from './canvasHistory';
import {
  drawConnectors,
  drawGestureOverlay,
  drawGuides,
  drawLowDetailItems,
  fitCanvas,
  type GestureOverlay,
  type LayerTheme,
  type LowDetailItem,
  readTheme,
} from './connectorLayer';
import { ExportDialog } from './ExportDialog';
import { ItemsOutline } from './ItemsOutline';
import { Minimap, type MinimapHandle } from './Minimap';
import { PresentationDialog } from './PresentationDialog';
import { PresentationOverlay } from './PresentationOverlay';
import { isTextItem, itemTitle, itemTypeLabel } from './presentation';
import { SuggestionsPanel, type SuggestionsState } from './SuggestionsPanel';

/** Saved view is written this long after the last pan or zoom. */
const VIEWPORT_SAVE_MS = 500;
const FIT_ANIMATION_MS = 260;
/** Pointer travel, in screen pixels, before a press on a card becomes a drag. */
const DRAG_START_PX = 3;
/** Connectors closer than this (screen pixels) to a click are hit. */
const CONNECTOR_HIT_PX = 6;
/** New cards mounted per frame; the rest wait a frame or two as canvas placeholders. */
const MOUNTS_PER_FRAME = 24;
/** Outlines are drawn for each selected item up to this many; beyond it only the box is. */
const MAX_OUTLINES = 1500;
/** Resize handles, connect handles and end handles are this big in screen pixels. */
const HANDLE_HIT = 28;
/** Connect handles sit this far outside the item's edge, in screen pixels. */
const CONNECT_HANDLE_OFFSET = 26;
/** Lasso points closer than this (screen pixels) to the last are skipped. */
const LASSO_STEP_PX = 3;
/** The title strip of a section is at least this tall on screen, so it can always be hit. */
const SECTION_HEADER_MIN_PX = 28;

/** Where a highlight card's page chip goes: the PDF at that page with the annotation selected. */
export interface OpenPdfTarget {
  attachmentId: string;
  referenceId: string;
  title: string;
  pageNumber?: number;
  annotationId?: string;
}

export interface CanvasOpenHandlers {
  onOpenPdf?: (target: OpenPdfTarget) => void;
  onOpenTrash?: () => void;
  onOpenPage?: (pageId: string) => void;
  onOpenDatabase?: (databaseId: string) => void;
  onOpenReference?: (referenceId: string) => void;
}

interface CanvasSurfaceProps extends CanvasOpenHandlers {
  contents: CanvasContents;
}

type Gesture =
  | {
      kind: 'move';
      pointerId: number;
      startClient: Point;
      ids: Set<string>;
      origins: Map<string, Rect>;
      bounds: Rect;
      dx: number;
      dy: number;
      moved: boolean;
      skippedLocked: number;
      /** A plain click on one item of a multi-selection: released without a drag, it is the whole selection. */
      clickedId: string | null;
      /** Connectors with an end among the moved items, drawn live while the gesture runs. */
      connectors: Set<string>;
      /** Cards moving only because their section does; their membership is left alone. */
      carried: Set<string>;
      /** Locked cards of a moving section: they stay and leave the section. */
      left: CanvasItem[];
    }
  | {
      kind: 'resize';
      pointerId: number;
      startClient: Point;
      handle: ResizeHandle;
      bounds: Rect;
      origins: Map<string, Rect>;
      current: Map<string, Rect>;
      moved: boolean;
      connectors: Set<string>;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      start: Point;
      end: Point;
      base: string[];
      /** A connector was selected when the press began, so releasing on empty space clears it. */
      hadConnector: boolean;
      moved: boolean;
    }
  | {
      kind: 'lasso';
      pointerId: number;
      points: Point[];
      base: string[];
      lastScreen: Point;
    }
  | {
      kind: 'connect';
      pointerId: number;
      /** The item the connector starts at, or whose end is being moved. */
      fromId: string;
      fromSide: Side | 'auto';
      /** Set when an existing connector's end is being rerouted. */
      reroute: { connectorId: string; end: 'from' | 'to' } | null;
      pointer: Point;
      targetId: string | null;
    };

interface PanState {
  pointerId: number;
  last: Point;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/** Keeps pointer events coming to `el` while a gesture runs. A pointer that is already gone
 * (lifted, or synthetic) cannot be captured; the gesture then still works within `el`. */
function capturePointer(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Nothing to do: see above.
  }
}

/** Where an item is drawn and indexed (a collapsed section is a short strip). */
function presentationTitle(id: string | undefined, items: ReadonlyMap<string, CanvasItem>): string {
  const item = id ? items.get(id) : undefined;
  return item?.content?.trim() || t('canvas.new_section_title');
}

function rectOf(item: CanvasItem): Rect {
  return displayRect(item);
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** True for a field the person types in, where Ctrl+Z and friends belong to the field. */
function isTextField(el: HTMLElement): boolean {
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
}

/** Numbers the benchmark and the tests read without touching React. */
export interface CanvasDebugInfo {
  mounted: number;
  connectorsDrawn: number;
  frames: number;
  viewport: Viewport;
  selectedConnectorId: string | null;
  /** The ids of the selected items. */
  selection: string[];
  /** The tool in use: select, lasso, card, and so on. */
  tool: string;
}

declare global {
  interface Window {
    __notebarn_canvas_debug?: CanvasDebugInfo;
    /** Run a canvas command from a test or the console; the palette uses events instead. */
    __notebarn_canvas_edits?: CanvasEdits;
  }
}

/** Where the tool bar at the top of the canvas ends, with a gap. */
const TOOLS_BOTTOM = 52;

/**
 * The canvas: one transformed layer of DOM cards over one 2D canvas of connectors (spike S1,
 * approach B). The view lives in a ref and is applied in `requestAnimationFrame`; React state
 * changes only when the set of mounted cards changes, so panning re-renders nothing.
 *
 * Every edit goes through `createEdits`: a change set shown at once, written in one transaction
 * and recorded for undo. Gestures (move, resize, marquee, lasso, connect) keep their state in
 * refs and write once, when the pointer is released.
 */
export function CanvasSurface({
  contents,
  onOpenPdf,
  onOpenTrash,
  onOpenPage,
  onOpenDatabase,
  onOpenReference,
}: CanvasSurfaceProps) {
  const canvas = contents.canvas;
  const containerRef = React.useRef<HTMLDivElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const connectorCanvasRef = React.useRef<HTMLCanvasElement>(null);
  const guideCanvasRef = React.useRef<HTMLCanvasElement>(null);
  const selectionRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const minimapRef = React.useRef<MinimapHandle>(null);
  const handleRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const connectHandleRefs = React.useRef<Partial<Record<Side, HTMLDivElement | null>>>({});
  const endHandleRefs = React.useRef<Partial<Record<'from' | 'to', HTMLDivElement | null>>>({});
  const connectorBarRef = React.useRef<HTMLDivElement>(null);
  const labelInputRef = React.useRef<HTMLInputElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const helpId = React.useId();

  // --- Data: items, connectors and their indexes, built once per canvas ---
  const itemsRef = React.useRef(new Map<string, CanvasItem>());
  const connectorById = React.useRef(new Map<string, CanvasConnector>());
  const connectorsByItem = React.useRef(new Map<string, string[]>());
  /** Items hidden by a collapsed section, with the section that hides them. */
  const hiddenRef = React.useRef(new Map<string, string>());
  const geometryCache = React.useRef(new Map<string, ConnectorGeometry>());
  const [index] = React.useState(() => new SpatialIndex());
  const [connectorIndex] = React.useState(() => new SpatialIndex());
  const [itemsVersion, setItemsVersion] = React.useState(0);
  // Read while building connector geometry, so declared before the first build below.
  const gestureRef = React.useRef<Gesture | null>(null);
  const selectedConnectorIdRef = React.useRef<string | null>(null);

  /** Where an item is drawn right now: moved or resized by a gesture that has not been written. */
  const overrideRect = React.useCallback((item: CanvasItem): Rect | null => {
    const g = gestureRef.current;
    if (!g) return null;
    if (g.kind === 'move' && g.moved && g.ids.has(item.id)) {
      return { x: item.x + g.dx, y: item.y + g.dy, width: item.width, height: item.height };
    }
    if (g.kind === 'resize' && g.moved) return g.current.get(item.id) ?? null;
    return null;
  }, []);

  const geometryOf = React.useCallback(
    (c: CanvasConnector): ConnectorGeometry | null => {
      const cached = geometryCache.current.get(c.id);
      if (cached) return cached;
      const from = itemsRef.current.get(c.fromItemId);
      const to = itemsRef.current.get(c.toItemId);
      if (!from || !to) return null;
      // A card hidden by a collapsed section is drawn at the section's edge; a connector with
      // both ends in one collapsed section has nothing to show.
      const hidden = hiddenRef.current;
      const hiddenIn = hidden.get(from.id);
      if (hiddenIn && hiddenIn === hidden.get(to.id)) return null;
      const g = connectorGeometry(
        connectorEndRect(from, itemsRef.current, hidden, overrideRect),
        connectorEndRect(to, itemsRef.current, hidden, overrideRect),
        c.route,
        c.fromSide,
        c.toSide,
      );
      geometryCache.current.set(c.id, g);
      return g;
    },
    [overrideRect],
  );

  const reindexConnector = React.useCallback(
    (c: CanvasConnector) => {
      geometryCache.current.delete(c.id);
      const g = geometryOf(c);
      if (g) connectorIndex.upsert({ id: c.id, ...g.bounds });
      else connectorIndex.remove(c.id);
    },
    [connectorIndex, geometryOf],
  );

  const reindexConnectorsOf = React.useCallback(
    (itemId: string) => {
      for (const cid of connectorsByItem.current.get(itemId) ?? []) {
        const c = connectorById.current.get(cid);
        if (c) reindexConnector(c);
      }
    },
    [reindexConnector],
  );

  const linkConnector = React.useCallback((c: CanvasConnector) => {
    for (const end of [c.fromItemId, c.toItemId]) {
      const list = connectorsByItem.current.get(end);
      if (!list) connectorsByItem.current.set(end, [c.id]);
      else if (!list.includes(c.id)) list.push(c.id);
    }
  }, []);

  const unlinkConnector = React.useCallback((c: CanvasConnector) => {
    for (const end of [c.fromItemId, c.toItemId]) {
      const list = connectorsByItem.current.get(end);
      if (list) {
        const at = list.indexOf(c.id);
        if (at >= 0) list.splice(at, 1);
      }
    }
  }, []);

  // Build everything from the loaded contents (one call to `list_canvas_contents`).
  const loadStarted = React.useRef(performance.now());
  // biome-ignore lint/correctness/useExhaustiveDependencies: built once per canvas id
  React.useMemo(() => {
    const items = new Map<string, CanvasItem>();
    for (const item of contents.items) items.set(item.id, item);
    itemsRef.current = items;
    hiddenRef.current = hiddenByCollapse(items);
    index.load(
      contents.items
        .filter((i) => !hiddenRef.current.has(i.id))
        .map((i) => ({ id: i.id, ...rectOf(i) })),
    );
    connectorById.current = new Map(contents.connectors.map((c) => [c.id, c]));
    connectorsByItem.current = new Map();
    for (const c of contents.connectors) linkConnector(c);
    geometryCache.current.clear();
    const boxes = [];
    for (const c of contents.connectors) {
      const g = geometryOf(c);
      if (g) boxes.push({ id: c.id, ...g.bounds });
    }
    connectorIndex.load(boxes);
  }, [canvas.id]);

  // --- View state ---
  const viewportRef = React.useRef<Viewport>(
    parseViewport(canvas.viewport) ?? { x: 0, y: 0, zoom: 1 },
  );
  const hadSavedView = React.useRef(parseViewport(canvas.viewport) !== null);
  const sizeRef = React.useRef({ width: 0, height: 0 });
  const [mounted, setMounted] = React.useState<string[]>([]);
  const mountedRef = React.useRef<string[]>([]);
  const [lowDetail, setLowDetail] = React.useState(viewportRef.current.zoom < LOW_DETAIL_ZOOM);
  const lowDetailRef = React.useRef(lowDetail);
  const [zoomPercent, setZoomPercent] = React.useState(Math.round(viewportRef.current.zoom * 100));
  // The selection is a list of ids held in a ref; React state only says it changed.
  const selectionIdsRef = React.useRef<string[]>([]);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  /** The item the keyboard and the action bar refer to: the last one selected. */
  const selectedRef = React.useRef<string | null>(null);
  const [selectedConnectorId, setSelectedConnectorId] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const editingRef = React.useRef<string | null>(null);
  editingRef.current = editingId;
  const [labelEditingId, setLabelEditingId] = React.useState<string | null>(null);
  const [tool, setToolState] = React.useState<Tool>('select');
  const toolRef = React.useRef<Tool>('select');
  const [shape, setShape] = React.useState<ShapeKind>('rectangle');
  const shapeRef = React.useRef<ShapeKind>('rectangle');
  /** The "Connect to…" list, open to draw a connector or to move one end of the selected one. */
  const [picker, setPicker] = React.useState<
    { kind: 'connect' } | { kind: 'reroute'; connectorId: string; end: 'from' | 'to' } | null
  >(null);
  const hoverRef = React.useRef<string | null>(null);
  /** Where a card would land if the drag in progress were dropped (world coordinates). */
  const dropPreviewRef = React.useRef<Point | null>(null);
  const pointerRef = React.useRef<Point | null>(null);
  /** Low-detail drawing data per item, rebuilt only when the item changes. */
  const lowDetailCache = React.useRef(
    new Map<string, { item: CanvasItem; status: string | undefined; d: LowDetailItem }>(),
  );
  const [settings, setSettings] = React.useState<CanvasSettings>(() => ({
    snap: true,
    grid: false,
    minimap: true,
    minimapSize: 'small',
    ...parseSettings(canvas.settings),
  }));
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const [outlineOpen, setOutlineOpen] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [presentDialogOpen, setPresentDialogOpen] = React.useState(false);
  /** The running presentation: section ids in order and the slide shown. */
  const [presenting, setPresenting] = React.useState<{ order: string[]; index: number } | null>(
    null,
  );
  const presentingRef = React.useRef(presenting);
  presentingRef.current = presenting;
  const overlayRef = React.useRef<HTMLDivElement>(null);
  /** What a presentation put back on exit: the view, the selection, and a section opened for a slide. */
  const presentSaved = React.useRef<{
    viewport: Viewport;
    selection: string[];
    expandedId: string | null;
    original: CanvasItem | null;
  } | null>(null);
  const [titleEditingId, setTitleEditingId] = React.useState<string | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = React.useState(false);
  const [signals, setSignals] = React.useState<CanvasItemSignals[] | null>(null);
  const [signalsFailed, setSignalsFailed] = React.useState(false);
  /** Cards outlined on the canvas while a suggestion has focus. */
  const suggestionFocusRef = React.useRef<readonly string[] | null>(null);
  /** The question "keep the cards or delete them too?" while it is open. */
  const [sectionDelete, setSectionDelete] = React.useState<{
    title: string;
    count: number;
    resolve: (answer: 'keep' | 'delete' | 'cancel') => void;
  } | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [statuses, setStatuses] = React.useState<Map<string, CanvasSourceStatus>>(new Map());
  const statusesRef = React.useRef(statuses);
  statusesRef.current = statuses;
  const themeRef = React.useRef<LayerTheme | null>(null);
  const guidesRef = React.useRef<SnapGuide[]>([]);
  const panRef = React.useRef<PanState | null>(null);
  const spaceDown = React.useRef(false);
  const animationRef = React.useRef<number | null>(null);
  const frameRequested = React.useRef(false);
  const viewportDirty = React.useRef(false);
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const debug = React.useRef<CanvasDebugInfo>({
    mounted: 0,
    connectorsDrawn: 0,
    frames: 0,
    viewport: viewportRef.current,
    selectedConnectorId: null,
    selection: [],
    tool: 'select',
  });

  const announce = React.useCallback((message: string) => {
    // A changed string is announced even when it repeats.
    setAnnouncement((prev) => (prev === message ? `${message} ` : message));
  }, []);

  // --- Saving the view ---
  const saveViewport = React.useCallback(() => {
    // The view of a slide is not the person's view: it is never saved.
    if (presentingRef.current) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!viewportDirty.current) return;
    viewportDirty.current = false;
    const v = viewportRef.current;
    ipc
      .updateCanvas(canvas.id, {
        viewport: JSON.stringify({ x: v.x, y: v.y, zoom: v.zoom }),
      })
      .catch((err) => console.error('Failed to save the canvas view:', err));
  }, [canvas.id]);

  const saveSettings = React.useCallback(
    (next: CanvasSettings) => {
      setSettings(next);
      const stored = { ...parseSettings(canvas.settings), ...next };
      ipc
        .updateCanvas(canvas.id, { settings: JSON.stringify(stored) })
        .catch((err) => console.error('Failed to save canvas settings:', err));
    },
    [canvas.id, canvas.settings],
  );

  // --- The frame: apply the view, mount what is visible, draw connectors, guides, minimap ---
  const frame = React.useCallback(() => {
    frameRequested.current = false;
    const layer = layerRef.current;
    const { width, height } = sizeRef.current;
    if (!layer || width === 0) return;
    const v = viewportRef.current;
    layer.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.zoom})`;
    const gesture = gestureRef.current;

    const visible = visibleWorldRect(v, width, height);
    const items = itemsRef.current;
    const lowZoom = v.zoom < LOW_DETAIL_ZOOM;
    // Far out, cards are drawn on the 2D canvas and nothing is mounted, except a card being
    // edited, which keeps its editor.
    const wanted = lowZoom
      ? editingRef.current && items.has(editingRef.current)
        ? [editingRef.current]
        : []
      : index.search(visible);
    // Cards that leave the view unmount at once. Cards that enter it mount a few per frame,
    // nearest the middle of the screen first, so crossing the low-detail zoom or a fast pan
    // never mounts hundreds of cards in one frame. Until a card mounts it is drawn on the
    // connector canvas as a placeholder.
    const current = new Set(mountedRef.current);
    const wantedSet = new Set(wanted);
    const ids = mountedRef.current.filter((id) => wantedSet.has(id));
    const entering = wanted.filter((id) => !current.has(id));
    let pending: string[] = [];
    if (entering.length > MOUNTS_PER_FRAME) {
      const centre = screenToWorld(v, { x: width / 2, y: height / 2 });
      const distance = (id: string) => {
        const it = items.get(id) as CanvasItem;
        return Math.abs(it.x + it.width / 2 - centre.x) + Math.abs(it.y + it.height / 2 - centre.y);
      };
      entering.sort((a, b) => distance(a) - distance(b));
      pending = entering.slice(MOUNTS_PER_FRAME);
      ids.push(...entering.slice(0, MOUNTS_PER_FRAME));
    } else {
      ids.push(...entering);
    }
    ids.sort((a, b) => compareLayers(items.get(a) as CanvasItem, items.get(b) as CanvasItem));
    if (!sameIds(ids, mountedRef.current)) {
      mountedRef.current = ids;
      setMounted(ids);
    }
    if (pending.length > 0 && !frameRequested.current) {
      // More cards to mount: come back next frame.
      frameRequested.current = true;
      requestAnimationFrame(() => frameRef.current());
    }
    const low = v.zoom < LOW_DETAIL_ZOOM;
    if (low !== lowDetailRef.current) {
      lowDetailRef.current = low;
      setLowDetail(low);
    }

    // A moved or resized card is positioned by the gesture, not yet by its stored place.
    if (gesture && (gesture.kind === 'move' || gesture.kind === 'resize') && gesture.moved) {
      for (const id of mountedRef.current) {
        const item = items.get(id);
        const r = item ? overrideRect(item) : null;
        if (!item || !r) continue;
        const el = layer.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`);
        if (!el) continue;
        el.style.left = `${r.x}px`;
        el.style.top = `${r.y}px`;
        el.style.width = `${r.width}px`;
        el.style.height = `${r.height}px`;
      }
    }

    const theme = themeRef.current;
    const connectorCanvas = connectorCanvasRef.current;
    if (theme && connectorCanvas) {
      const ctx = fitCanvas(connectorCanvas, width, height);
      if (ctx) {
        const onScreen = visibleWorldRect(v, width, height, 40);
        const live =
          gesture && (gesture.kind === 'move' || gesture.kind === 'resize') && gesture.moved
            ? gesture.connectors
            : null;
        const visibleConnectors: CanvasConnector[] = [];
        for (const id of connectorIndex.search(onScreen)) {
          if (live?.has(id)) continue;
          const c = connectorById.current.get(id);
          if (c) visibleConnectors.push(c);
        }
        if (live) {
          // The index still holds the old places of connectors that move with the gesture, so
          // they are checked against where their ends are now.
          for (const id of live) {
            const c = connectorById.current.get(id);
            const from = c ? items.get(c.fromItemId) : undefined;
            const to = c ? items.get(c.toItemId) : undefined;
            if (!c || !from || !to) continue;
            const a = overrideRect(from) ?? rectOf(from);
            const b = overrideRect(to) ?? rectOf(to);
            const box = {
              x: Math.min(a.x, b.x),
              y: Math.min(a.y, b.y),
              width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x),
              height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y),
            };
            if (rectsIntersect(box, onScreen)) visibleConnectors.push(c);
          }
        }
        debug.current.connectorsDrawn = drawConnectors({
          ctx,
          width,
          height,
          viewport: v,
          theme,
          connectors: visibleConnectors,
          geometry: geometryOf,
          selectedId: selectedConnectorIdRef.current,
          grid: settingsRef.current.grid === true,
          visible: onScreen,
        });
        if (lowZoom || pending.length > 0) {
          const drawn: LowDetailItem[] = [];
          const pendingSet = new Set(pending);
          const ordered = (lowZoom ? index.search(onScreen) : pending)
            .filter((id) => lowZoom || pendingSet.has(id))
            .map((id) => items.get(id))
            .filter((i): i is CanvasItem => Boolean(i))
            .sort(compareLayers);
          for (const item of ordered) {
            if (item.id === editingRef.current) continue;
            const status = statusesRef.current.get(item.id);
            let entry = lowDetailCache.current.get(item.id);
            if (!entry || entry.item !== item || entry.status !== status) {
              const color =
                parseStyle(item.style).color ?? (item.itemType === 'sticky' ? 'yellow' : null);
              entry = {
                item,
                status,
                d: {
                  id: item.id,
                  ...displayRect(item),
                  color,
                  title: itemTitle(item),
                  note:
                    status === 'missing'
                      ? t('canvas.source_missing')
                      : status === 'in_trash'
                        ? t('canvas.source_in_trash')
                        : null,
                  outlineOnly: ['section', 'text', 'shape'].includes(item.itemType),
                },
              };
              lowDetailCache.current.set(item.id, entry);
            }
            const over = overrideRect(item);
            drawn.push(over ? { ...entry.d, ...over } : entry.d);
          }
          drawLowDetailItems(ctx, v.zoom, theme, drawn);
        }
      }
    }

    // --- Selection: the box, its handles, the outlines and the bars, in screen space ---
    const selection = selectionIdsRef.current;
    const showing = selection.length > 0 && !editingRef.current;
    let box: Rect | null = null;
    if (showing) {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const id of selection) {
        const item = items.get(id);
        if (!item) continue;
        const r = overrideRect(item) ?? rectOf(item);
        if (r.x < minX) minX = r.x;
        if (r.y < minY) minY = r.y;
        if (r.x + r.width > maxX) maxX = r.x + r.width;
        if (r.y + r.height > maxY) maxY = r.y + r.height;
      }
      if (minX !== Number.POSITIVE_INFINITY) {
        box = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
      }
    }
    const ring = selectionRef.current;
    const actions = actionsRef.current;
    if (ring) {
      if (box) {
        ring.hidden = false;
        ring.style.transform = `translate(${box.x * v.zoom + v.x - 3}px, ${box.y * v.zoom + v.y - 3}px)`;
        ring.style.width = `${box.width * v.zoom + 6}px`;
        ring.style.height = `${box.height * v.zoom + 6}px`;
        if (actions) {
          const top = box.y * v.zoom + v.y;
          const above = top - 40;
          // Above the selection, unless that would put it under the tools along the top.
          const y =
            above >= TOOLS_BOTTOM
              ? above
              : Math.max(
                  TOOLS_BOTTOM,
                  Math.min(top + box.height * v.zoom + 12, sizeRef.current.height - 40),
                );
          actions.style.transform = `translate(${box.x * v.zoom + v.x}px, ${y}px)`;
        }
      } else {
        ring.hidden = true;
      }
    }
    // Eight resize handles round the box. Drawn at 28 px at every zoom.
    const anyEditable = selection.some((id) => {
      const it = items.get(id);
      return it && !it.isLocked;
    });
    const showHandles =
      Boolean(box) &&
      anyEditable &&
      toolRef.current === 'select' &&
      (!gesture || gesture.kind === 'resize');
    RESIZE_HANDLES.forEach((h, i) => {
      const el = handleRefs.current[i];
      if (!el) return;
      if (!showHandles || !box) {
        el.style.display = 'none';
        return;
      }
      const p = handlePoint(box, h);
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x * v.zoom + v.x - HANDLE_HIT / 2}px, ${p.y * v.zoom + v.y - HANDLE_HIT / 2}px)`;
    });
    // Four connect handles on the hovered item, or on the one selected item.
    const single = selection.length === 1 ? (selection[0] as string) : null;
    const connectTargetId =
      !gesture &&
      !editingRef.current &&
      (toolRef.current === 'select' || toolRef.current === 'connector')
        ? (hoverRef.current ?? single)
        : null;
    const connectItem = connectTargetId ? items.get(connectTargetId) : undefined;
    for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
      const el = connectHandleRefs.current[side];
      if (!el) continue;
      if (!connectItem) {
        el.style.display = 'none';
        continue;
      }
      const p = anchorPoint(overrideRect(connectItem) ?? rectOf(connectItem), side);
      // Set just outside the edge so it never sits on a resize handle.
      const out = CONNECT_HANDLE_OFFSET;
      const dx = side === 'left' ? -out : side === 'right' ? out : 0;
      const dy = side === 'top' ? -out : side === 'bottom' ? out : 0;
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x * v.zoom + v.x + dx - HANDLE_HIT / 2}px, ${p.y * v.zoom + v.y + dy - HANDLE_HIT / 2}px)`;
    }
    // The selected connector: its two end handles, its options bar and its label box.
    const connector = selectedConnectorIdRef.current
      ? connectorById.current.get(selectedConnectorIdRef.current)
      : undefined;
    const connGeometry = connector ? geometryOf(connector) : null;
    for (const end of ['from', 'to'] as const) {
      const el = endHandleRefs.current[end];
      if (!el) continue;
      if (!connGeometry || gesture) {
        el.style.display = 'none';
        continue;
      }
      const p = end === 'from' ? connGeometry.start : connGeometry.end;
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x * v.zoom + v.x - HANDLE_HIT / 2}px, ${p.y * v.zoom + v.y - HANDLE_HIT / 2}px)`;
    }
    const bar = connectorBarRef.current;
    if (bar && connGeometry) {
      const mx = connGeometry.mid.x * v.zoom + v.x;
      const my = connGeometry.mid.y * v.zoom + v.y;
      bar.style.transform = `translate(${Math.max(4, mx - bar.offsetWidth / 2)}px, ${my + 16}px)`;
    }
    const labelBox = labelInputRef.current;
    if (labelBox && connGeometry) {
      labelBox.style.transform = `translate(${connGeometry.mid.x * v.zoom + v.x - 80}px, ${connGeometry.mid.y * v.zoom + v.y - 14}px)`;
    }

    const guideCanvas = guideCanvasRef.current;
    if (theme && guideCanvas) {
      const gctx = fitCanvas(guideCanvas, width, height);
      if (gctx) {
        drawGuides(gctx, width, height, v, theme, guidesRef.current);
        const overlay: GestureOverlay = { outlines: [] };
        if (showing && selection.length > 1 && selection.length <= MAX_OUTLINES) {
          for (const id of selection) {
            const item = items.get(id);
            if (item) overlay.outlines.push(overrideRect(item) ?? rectOf(item));
          }
        }
        const focused = suggestionFocusRef.current;
        if (focused) {
          for (const id of focused) {
            const item = items.get(id);
            if (item && !hiddenRef.current.has(id)) overlay.outlines.push(rectOf(item));
          }
        }
        if (gesture?.kind === 'marquee' && gesture.moved) {
          overlay.marquee = {
            x: Math.min(gesture.start.x, gesture.end.x),
            y: Math.min(gesture.start.y, gesture.end.y),
            width: Math.abs(gesture.end.x - gesture.start.x),
            height: Math.abs(gesture.end.y - gesture.start.y),
          };
        } else if (gesture?.kind === 'lasso') {
          overlay.lasso = gesture.points;
        } else if (gesture?.kind === 'connect') {
          const from = items.get(gesture.fromId);
          const fromRect = from ? rectOf(from) : null;
          if (fromRect) {
            const origin = gesture.reroute
              ? (() => {
                  const c = connectorById.current.get(gesture.reroute.connectorId);
                  const other = c
                    ? items.get(gesture.reroute.end === 'from' ? c.toItemId : c.fromItemId)
                    : undefined;
                  return other
                    ? anchorPoint(rectOf(other), 'right')
                    : anchorPoint(fromRect, 'right');
                })()
              : gesture.fromSide === 'auto'
                ? anchorPoint(fromRect, nearestSide(fromRect, gesture.pointer))
                : anchorPoint(fromRect, gesture.fromSide);
            overlay.line = { from: origin, to: gesture.pointer };
          }
          const target = gesture.targetId ? items.get(gesture.targetId) : undefined;
          if (target) overlay.target = rectOf(target);
        }
        const preview = dropPreviewRef.current;
        if (preview) {
          const size = SOURCE_SIZES.highlight;
          overlay.target = {
            x: preview.x - size.width / 2,
            y: preview.y - size.height / 2,
            width: size.width,
            height: size.height,
          };
        }
        drawGestureOverlay(gctx, width, height, v, theme, overlay);
      }
    }

    minimapRef.current?.draw(v, width, height);
    debug.current.mounted = ids.length;
    debug.current.frames += 1;
    debug.current.viewport = v;
    debug.current.selectedConnectorId = selectedConnectorIdRef.current;
    debug.current.selection = selection;
    debug.current.tool = toolRef.current;
    window.__notebarn_canvas_debug = debug.current;
  }, [index, connectorIndex, geometryOf, overrideRect]);

  selectedConnectorIdRef.current = selectedConnectorId;

  const frameRef = React.useRef(frame);
  frameRef.current = frame;

  const requestFrame = React.useCallback(() => {
    if (frameRequested.current) return;
    frameRequested.current = true;
    requestAnimationFrame(frame);
  }, [frame]);

  const setViewport = React.useCallback(
    (next: Viewport) => {
      const v = { x: next.x, y: next.y, zoom: clampZoom(next.zoom) };
      viewportRef.current = v;
      viewportDirty.current = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(saveViewport, VIEWPORT_SAVE_MS);
      const pct = Math.round(v.zoom * 100);
      setZoomPercent((prev) => (prev === pct ? prev : pct));
      requestFrame();
    },
    [requestFrame, saveViewport],
  );

  const stopAnimation = React.useCallback(() => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
  }, []);

  /** Moves to `target`, animated unless the person asked for reduced motion. */
  const animateTo = React.useCallback(
    (target: Viewport) => {
      stopAnimation();
      const { width, height } = sizeRef.current;
      if (prefersReducedMotion() || width === 0) {
        setViewport(target);
        return;
      }
      const from = viewportRef.current;
      const start = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / FIT_ANIMATION_MS);
        setViewport(interpolateViewport(from, target, easeInOut(p), width, height));
        animationRef.current = p < 1 ? requestAnimationFrame(step) : null;
      };
      animationRef.current = requestAnimationFrame(step);
    },
    [setViewport, stopAnimation],
  );

  const fitAll = React.useCallback(
    (quiet = false) => {
      const bounds = index.bounds();
      const { width, height } = sizeRef.current;
      if (!bounds || width === 0) {
        if (!quiet) announce(t('canvas.no_items_to_fit'));
        return;
      }
      animateTo(fitViewport(bounds, width, height));
      if (!quiet) announce(t('canvas.fitted', { total: index.size.toLocaleString() }));
    },
    [index, animateTo, announce],
  );

  const fitSelection = React.useCallback(() => {
    const box = selectionBounds(itemsRef.current, selectionIdsRef.current);
    const { width, height } = sizeRef.current;
    if (!box) {
      announce(t('canvas.nothing_selected'));
      return;
    }
    animateTo(fitViewport(box, width, height, 96, 2));
  }, [animateTo, announce]);

  const zoomBy = React.useCallback(
    (factor: number) => {
      const { width, height } = sizeRef.current;
      const v = viewportRef.current;
      const next = zoomAt(v, { x: width / 2, y: height / 2 }, v.zoom * factor);
      setViewport(next);
      announce(t('canvas.zoomed', { percent: Math.round(next.zoom * 100) }));
    },
    [setViewport, announce],
  );

  const resetZoom = React.useCallback(() => {
    const { width, height } = sizeRef.current;
    const next = zoomAt(viewportRef.current, { x: width / 2, y: height / 2 }, 1);
    setViewport(next);
    announce(t('canvas.zoomed', { percent: 100 }));
  }, [setViewport, announce]);

  // --- Selection ---
  const orderedItems = React.useMemo(() => {
    void itemsVersion;
    return readingOrder(
      [...itemsRef.current.values()]
        .filter((i) => !hiddenRef.current.has(i.id))
        .map((i) => ({ ...rectOf(i), id: i.id, item: i })),
    ).map((r) => r.item);
  }, [itemsVersion]);

  /** How many cards each section holds, for its badge. One pass over the items. */
  const memberCounts = React.useMemo(() => {
    void itemsVersion;
    const counts = new Map<string, number>();
    for (const i of itemsRef.current.values()) {
      if (i.parentItemId) counts.set(i.parentItemId, (counts.get(i.parentItemId) ?? 0) + 1);
    }
    return counts;
  }, [itemsVersion]);

  /** Sets the selection: `ids` (a whole group at once unless `groups` is false) or one connector. */
  const setSelection = React.useCallback(
    (ids: string[], connectorId: string | null = null, groups = true) => {
      const live = ids.filter((id) => itemsRef.current.has(id) && !hiddenRef.current.has(id));
      const next = groups ? withGroupMembers(itemsRef.current, live) : live;
      selectionIdsRef.current = next;
      selectedRef.current =
        live.length > 0 ? (live[live.length - 1] as string) : (next.at(-1) ?? null);
      setSelectedIds((prev) => (sameIds(prev, next) ? prev : next));
      setSelectedConnectorId(connectorId);
      if (connectorId === null) setLabelEditingId(null);
      requestFrame();
    },
    [requestFrame],
  );

  const select = React.useCallback(
    (id: string | null, reveal = false) => {
      setSelection(id ? [id] : []);
      if (id) {
        const item = itemsRef.current.get(id);
        if (item) {
          if (reveal) {
            const { width, height } = sizeRef.current;
            const next = scrollIntoView(viewportRef.current, rectOf(item), width, height);
            if (next !== viewportRef.current) setViewport(next);
          }
          const position = orderedItems.findIndex((i) => i.id === id) + 1;
          announce(
            t('canvas.selected', {
              type: itemTypeLabel(item.itemType),
              title: itemTitle(item),
              position: position.toLocaleString(),
              total: orderedItems.length.toLocaleString(),
            }),
          );
        }
      }
    },
    [orderedItems, announce, setSelection, setViewport],
  );

  const navigate = React.useCallback(
    (direction: Direction) => {
      const current = selectedRef.current ? index.get(selectedRef.current) : null;
      if (!current) {
        // Start from the item nearest the middle of the screen.
        const { width, height } = sizeRef.current;
        const centre = screenToWorld(viewportRef.current, { x: width / 2, y: height / 2 });
        const near = index.searchRects(visibleWorldRect(viewportRef.current, width, height, 0));
        let best: string | null = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const r of near) {
          const d = Math.hypot(r.x + r.width / 2 - centre.x, r.y + r.height / 2 - centre.y);
          if (d < bestDist) {
            bestDist = d;
            best = r.id;
          }
        }
        const first = best ?? orderedItems[0]?.id ?? null;
        if (first) select(first, true);
        return;
      }
      const next = index.nearestInDirection(current, direction);
      if (next) select(next, true);
    },
    [index, orderedItems, select],
  );

  // --- Opening and editing ---
  const startEditing = React.useCallback(
    (id: string) => {
      const item = itemsRef.current.get(id);
      if (!item || !isTextItem(item.itemType)) return;
      if (item.isLocked) {
        announce(t('canvas.is_locked'));
        return;
      }
      setEditingId(id);
    },
    [announce],
  );

  /** Puts the cursor in the title of a section. */
  const startTitleEditing = React.useCallback(
    (id: string) => {
      const item = itemsRef.current.get(id);
      if (item?.itemType !== 'section') return;
      if (item.isLocked) {
        announce(t('canvas.is_locked'));
        return;
      }
      setTitleEditingId(id);
    },
    [announce],
  );

  /** Opens the PDF a highlight card came from, at its page, with the annotation selected. */
  const openPdfAt = React.useCallback(
    (item: CanvasItem) => {
      const snap = parseSnapshot(item.sourceSnapshot);
      if (!snap.attachmentId) return;
      const open = (title: string) =>
        onOpenPdf?.({
          attachmentId: snap.attachmentId as string,
          referenceId: snap.referenceId ?? '',
          title,
          pageNumber: snap.pageNumber,
          annotationId: item.itemType === 'highlight' ? (item.sourceId ?? undefined) : undefined,
        });
      if (snap.title || !snap.referenceId) {
        open(snap.title ?? snap.citationKey ?? '');
        return;
      }
      // The card keeps the quote, not the paper's title, so the tab is named from the paper.
      ipc
        .getItem(snap.referenceId)
        .then((detail) => open(detail.reference.title))
        .catch(() => open(snap.citationKey ?? ''));
    },
    [onOpenPdf],
  );

  const openItem = React.useCallback(
    (item: CanvasItem) => {
      if (isTextItem(item.itemType)) {
        startEditing(item.id);
        return;
      }
      if (item.itemType === 'section') {
        startTitleEditing(item.id);
        return;
      }
      if (item.itemType === 'highlight') {
        openPdfAt(item);
        return;
      }
      if (!item.sourceId) return;
      if (item.itemType === 'canvas') requestOpenCanvas(item.sourceId);
      else if (item.itemType === 'note') onOpenPage?.(item.sourceId);
      else if (item.itemType === 'database_view') onOpenDatabase?.(item.sourceId);
      else if (item.itemType === 'reference') onOpenReference?.(item.sourceId);
    },
    [onOpenPage, onOpenDatabase, onOpenReference, startEditing, startTitleEditing, openPdfAt],
  );

  const stopEditing = React.useCallback(() => {
    setEditingId(null);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  /** Shows a change set: rows, indexes, connector geometry and the selection. */
  const applyLocal = React.useCallback(
    (change: ChangeSet) => {
      const items = itemsRef.current;
      const sectionsChanged = new Set<string>();
      for (const row of change.items) {
        if (row.after) {
          items.set(row.id, row.after);
        } else {
          items.delete(row.id);
          lowDetailCache.current.delete(row.id);
        }
        if ((row.after ?? row.before)?.itemType === 'section') sectionsChanged.add(row.id);
      }
      // A section opening or closing, or a card joining or leaving one, changes what is hidden.
      const before = hiddenRef.current;
      const hidden = hiddenByCollapse(items);
      hiddenRef.current = hidden;
      for (const row of change.items) {
        if (row.after && !hidden.has(row.id)) index.upsert({ id: row.id, ...rectOf(row.after) });
        else index.remove(row.id);
        reindexConnectorsOf(row.id);
      }
      for (const id of hidden.keys()) {
        if (before.has(id)) continue;
        index.remove(id);
        reindexConnectorsOf(id);
      }
      for (const id of before.keys()) {
        const item = items.get(id);
        if (hidden.has(id) || !item) continue;
        index.upsert({ id, ...rectOf(item) });
        reindexConnectorsOf(id);
      }
      // A section that moved or changed size moves the connector ends of the cards it hides.
      if (sectionsChanged.size > 0) {
        for (const [id, sectionId] of hidden) {
          if (sectionsChanged.has(sectionId)) reindexConnectorsOf(id);
        }
      }
      for (const row of change.connectors) {
        const old = connectorById.current.get(row.id);
        if (old) unlinkConnector(old);
        if (row.after) {
          connectorById.current.set(row.id, row.after);
          linkConnector(row.after);
          reindexConnector(row.after);
        } else {
          connectorById.current.delete(row.id);
          geometryCache.current.delete(row.id);
          connectorIndex.remove(row.id);
        }
      }
      // What is no longer on the canvas, or is hidden, is no longer selected.
      const kept = selectionIdsRef.current.filter((id) => items.has(id) && !hidden.has(id));
      if (kept.length !== selectionIdsRef.current.length) setSelection(kept, null, false);
      const picked = selectedConnectorIdRef.current;
      if (picked) {
        const c = connectorById.current.get(picked);
        if (!c || !items.has(c.fromItemId) || !items.has(c.toItemId)) setSelection(kept);
      }
      setItemsVersion((v) => v + 1);
      requestFrame();
    },
    [
      index,
      connectorIndex,
      reindexConnector,
      reindexConnectorsOf,
      requestFrame,
      setSelection,
      linkConnector,
      unlinkConnector,
    ],
  );

  const onCardText = React.useCallback((id: string, text: string) => {
    const item = itemsRef.current.get(id);
    if (item) itemsRef.current.set(id, { ...item, textPreview: text });
  }, []);

  // --- Edits: every change goes through one change set, one write, one undo step ---
  const host: EditHost = {
    canvasId: canvas.id,
    workspaceId: canvas.workspaceId,
    items: itemsRef.current,
    connectors: connectorById.current,
    applyLocal,
    getSelection: () => selectionIdsRef.current,
    getSelectedConnector: () => selectedConnectorIdRef.current,
    setSelection: (ids, connectorId) => setSelection(ids, connectorId ?? null),
    announce,
    showError: setError,
    toastUndo: (message, undo) =>
      toast({
        title: message,
        action: (
          <button
            type="button"
            onClick={undo}
            className="rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-hover transition-colors"
          >
            {t('action.undo')}
          </button>
        ),
      }),
    anchorWorld: () => {
      const { width, height } = sizeRef.current;
      const p = pointerRef.current ?? { x: width / 2, y: height / 2 };
      return screenToWorld(viewportRef.current, p);
    },
    startEditing,
    findSection: (point, ignore) => sectionAt(itemsRef.current, index.hit(point), ignore),
    isHidden: (id) => hiddenRef.current.has(id),
    confirmSectionDelete: (title, count) =>
      new Promise((resolve) => setSectionDelete({ title, count, resolve })),
  };
  const hostRef = React.useRef(host);
  host.items = itemsRef.current;
  host.connectors = connectorById.current;
  hostRef.current = host;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one set of edits per canvas
  const edits = React.useMemo(() => createEdits(hostRef), [canvas.id]);
  const cardActions = React.useMemo<CardActions>(
    () => ({
      openPdf: openPdfAt,
      openReference: (referenceId) => onOpenReference?.(referenceId),
      openTrash: () => onOpenTrash?.(),
      toggleCollapse: (sectionId) => void edits.toggleCollapse(sectionId),
      finishTitle: (sectionId, title) => {
        setTitleEditingId((current) => (current === sectionId ? null : current));
        containerRef.current?.focus({ preventScroll: true });
        if (title !== null) void edits.setSectionTitle(sectionId, title);
      },
    }),
    [openPdfAt, onOpenReference, onOpenTrash, edits],
  );
  const [historyDepth, setHistoryDepth] = React.useState({ undo: 0, redo: 0 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the depths are read when a step is added
  React.useEffect(() => {
    setHistoryDepth({ undo: edits.history.undoDepth, redo: edits.history.redoDepth });
  }, [edits, itemsVersion]);
  React.useEffect(() => {
    window.__notebarn_canvas_edits = edits;
    const unregister = registerOpenEdits(canvas.id, edits);
    return () => {
      unregister();
      if (window.__notebarn_canvas_edits === edits) window.__notebarn_canvas_edits = undefined;
    };
  }, [edits, canvas.id]);

  const setTool = React.useCallback(
    (next: Tool, nextShape?: ShapeKind) => {
      toolRef.current = next;
      setToolState(next);
      if (nextShape) {
        shapeRef.current = nextShape;
        setShape(nextShape);
      }
      if (next === 'select') announce(t('canvas.tool_select'));
      else if (next === 'lasso') announce(t('canvas.tool_lasso'));
      else if (next === 'connector') announce(t('canvas.tool_connector'));
      else
        announce(
          t('canvas.tool_active', {
            tool: t(`canvas.tool.${next}` as Parameters<typeof t>[0]),
          }),
        );
      requestFrame();
    },
    [announce, requestFrame],
  );

  /** Answers the question about the cards of a section being deleted. */
  const answerSectionDelete = React.useCallback((answer: 'keep' | 'delete' | 'cancel') => {
    setSectionDelete((open) => {
      open?.resolve(answer);
      return null;
    });
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  // --- Layout suggestions: signals from the sources, then a local, deterministic grouping ---
  React.useEffect(() => {
    if (!suggestionsOpen) return;
    let cancelled = false;
    const load = () => {
      ipc
        .getCanvasItemSignals(canvas.id)
        .then((found) => {
          if (cancelled) return;
          setSignals(found);
          setSignalsFailed(false);
        })
        .catch((err) => {
          console.error('Failed to read card signals:', err);
          if (!cancelled) setSignalsFailed(true);
        });
    };
    load();
    const events = ['notebarn:references-changed', 'notebarn:canvases-changed'];
    for (const e of events) window.addEventListener(e, load);
    return () => {
      cancelled = true;
      for (const e of events) window.removeEventListener(e, load);
    };
  }, [suggestionsOpen, canvas.id]);

  const suggestionResult = React.useMemo(() => {
    void itemsVersion;
    if (!suggestionsOpen || !signals) return null;
    return suggestLayouts({
      items: [...itemsRef.current.values()],
      connectors: [...connectorById.current.values()],
      signals,
      dismissed: new Set(settings.dismissed ?? []),
    });
  }, [suggestionsOpen, signals, itemsVersion, settings.dismissed]);
  const suggestionsState: SuggestionsState = signalsFailed
    ? 'failed'
    : suggestionResult
      ? 'ready'
      : 'loading';

  const focusSuggestion = React.useCallback(
    (ids: readonly string[] | null) => {
      suggestionFocusRef.current = ids;
      requestFrame();
    },
    [requestFrame],
  );

  const setDismissed = (ids: string[]) => saveSettings({ ...settings, dismissed: ids });

  // --- Source status: one batched call on open, on focus and when sources change ---
  React.useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      ipc
        .resolveCanvasItemSources(canvas.id)
        .then((states) => {
          if (cancelled) return;
          const next = new Map<string, CanvasSourceStatus>();
          let changedItems = false;
          for (const s of states) {
            next.set(s.itemId, s.status);
            if (s.snapshotRefreshed) {
              const item = itemsRef.current.get(s.itemId);
              if (item) {
                itemsRef.current.set(s.itemId, { ...item, sourceSnapshot: s.sourceSnapshot });
                changedItems = true;
              }
            }
          }
          setStatuses(next);
          if (changedItems) setItemsVersion((v) => v + 1);
        })
        .catch((err) => console.error('Failed to check card sources:', err));
    };
    refresh();
    const events = [
      'focus',
      'notebarn:references-changed',
      'notebarn:annotations-changed',
      'notebarn:canvases-changed',
    ];
    for (const e of events) window.addEventListener(e, refresh);
    return () => {
      cancelled = true;
      for (const e of events) window.removeEventListener(e, refresh);
    };
  }, [canvas.id]);

  // --- Size, theme, first view, and saving on close ---
  React.useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    themeRef.current = readTheme(el);
    const measure = () => {
      const box = el.getBoundingClientRect();
      const first = sizeRef.current.width === 0;
      sizeRef.current = { width: box.width, height: box.height };
      if (first && !hadSavedView.current && index.size > 0) {
        const bounds = index.bounds();
        if (bounds) viewportRef.current = fitViewport(bounds, box.width, box.height);
        setZoomPercent(Math.round(viewportRef.current.zoom * 100));
      }
      requestFrame();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Theme changes (light and dark) recolour the connector layer.
    const themeObserver = new MutationObserver(() => {
      themeRef.current = readTheme(el);
      requestFrame();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      observer.disconnect();
      themeObserver.disconnect();
    };
  }, [index, requestFrame]);

  React.useEffect(() => {
    const flush = () => saveViewport();
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    const loadMs = performance.now() - loadStarted.current;
    window.dispatchEvent(new CustomEvent('notebarn:canvas-ready', { detail: { loadMs } }));
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      stopAnimation();
      // Closing the tab or switching away saves the view straight away.
      flush();
    };
  }, [saveViewport, stopAnimation]);

  // Redraw when anything the frame reads from React state changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each listed value is a redraw trigger
  React.useEffect(() => {
    requestFrame();
  }, [
    requestFrame,
    selectedIds,
    selectedConnectorId,
    settings,
    itemsVersion,
    mounted,
    tool,
    editingId,
    labelEditingId,
  ]);

  // --- Wheel and gestures (non-passive, so the page never scrolls instead) ---
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-testid="canvas-card-editor"], [data-testid="canvas-outline"]'))
        return;
      e.preventDefault();
      stopAnimation();
      const box = el.getBoundingClientRect();
      const dx = normalizeWheelDelta(e.deltaX, e.deltaMode, box.width);
      const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, box.height);
      const v = viewportRef.current;
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+wheel, and the pinch of a Windows precision touchpad, zoom about the cursor.
        setViewport(
          zoomAt(
            v,
            { x: e.clientX - box.left, y: e.clientY - box.top },
            v.zoom * wheelZoomFactor(dy),
          ),
        );
      } else if (e.shiftKey && dx === 0) {
        setViewport({ ...v, x: v.x - dy });
      } else {
        setViewport({ ...v, x: v.x - dx, y: v.y - dy });
      }
    };
    // macOS WebKit reports trackpad pinches as gesture events with a scale, not as wheel events.
    let gestureStartZoom = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStartZoom = viewportRef.current.zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      const box = el.getBoundingClientRect();
      setViewport(
        zoomAt(
          viewportRef.current,
          { x: g.clientX - box.left, y: g.clientY - box.top },
          gestureStartZoom * g.scale,
        ),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    el.addEventListener('gestureend', onGestureStart);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureStart);
    };
  }, [setViewport, stopAnimation]);

  // --- Pointer: pan, select, marquee, lasso, move, resize, connect ---
  const worldOf = (e: { clientX: number; clientY: number }, box: DOMRect): Point =>
    screenToWorld(viewportRef.current, { x: e.clientX - box.left, y: e.clientY - box.top });

  /** The topmost item under a world point, from the index (works when cards are not mounted). */
  const itemAtWorld = (world: Point): string | null => {
    let top: CanvasItem | null = null;
    // An open section is only hit on its title strip, so the space inside it is empty space.
    const strip = SECTION_HEADER_MIN_PX / viewportRef.current.zoom;
    for (const id of index.hit(world)) {
      const item = itemsRef.current.get(id);
      if (!item) continue;
      if (item.itemType === 'section' && !inSectionHeader(item, world, strip)) continue;
      if (!top || compareLayers(item, top) > 0) top = item;
    }
    return top?.id ?? null;
  };

  /** A marquee or lasso picks a section only when it holds the whole section. */
  const withoutPartialSections = (ids: string[], box: Rect): string[] =>
    ids.filter((id) => {
      const item = itemsRef.current.get(id);
      if (item?.itemType !== 'section') return true;
      const r = rectOf(item);
      return (
        r.x >= box.x &&
        r.y >= box.y &&
        r.x + r.width <= box.x + box.width &&
        r.y + r.height <= box.y + box.height
      );
    });

  const connectorAtWorld = (world: Point): string | null => {
    const reach = CONNECTOR_HIT_PX / viewportRef.current.zoom;
    let hit: string | null = null;
    let best = reach;
    for (const id of connectorIndex.search({
      x: world.x - reach,
      y: world.y - reach,
      width: reach * 2,
      height: reach * 2,
    })) {
      const c = connectorById.current.get(id);
      const g = c ? geometryOf(c) : null;
      if (!g) continue;
      const d = distanceToPath(g.path, world);
      if (d <= best) {
        best = d;
        hit = id;
      }
    }
    return hit;
  };

  /** Restores the cards a cancelled gesture had moved or resized on screen. */
  const resetCardElements = React.useCallback((ids: Iterable<string>) => {
    for (const id of ids) {
      const item = itemsRef.current.get(id);
      const el = layerRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`);
      if (item && el) {
        el.style.left = `${item.x}px`;
        el.style.top = `${item.y}px`;
        el.style.width = `${item.width}px`;
        el.style.height = `${item.height}px`;
      }
    }
  }, []);

  const connectorsOf = (ids: Iterable<string>): Set<string> => {
    const out = new Set<string>();
    for (const id of ids) for (const cid of connectorsByItem.current.get(id) ?? []) out.add(cid);
    return out;
  };

  const cancelGesture = React.useCallback(
    (quiet = false) => {
      const g = gestureRef.current;
      if (!g) return;
      gestureRef.current = null;
      guidesRef.current = [];
      if (g.kind === 'move' || g.kind === 'resize') {
        resetCardElements(g.kind === 'move' ? g.ids : g.origins.keys());
        for (const cid of g.connectors) geometryCache.current.delete(cid);
        if (g.moved && !quiet) announce(t('canvas.gesture_cancelled'));
      } else if (g.kind === 'marquee' || g.kind === 'lasso') {
        selectionIdsRef.current = g.base;
        setSelection(g.base, null, false);
        if (!quiet) announce(t('canvas.gesture_cancelled'));
      } else if (g.kind === 'connect' && !quiet) {
        announce(t('canvas.gesture_cancelled'));
      }
      requestFrame();
    },
    [announce, requestFrame, setSelection, resetCardElements],
  );

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    guidesRef.current = [];
    const items = itemsRef.current;
    if (g.kind === 'move') {
      if (!g.moved) {
        // A click, not a drag, on one item of a multi-selection picks just that item.
        if (g.clickedId && !e.shiftKey && !e.ctrlKey && !e.metaKey) select(g.clickedId);
        requestFrame();
        return;
      }
      const moving = [...g.ids].flatMap((id) => {
        const it = items.get(id);
        return it ? [it] : [];
      });
      const rects = new Map<string, Rect>();
      for (const it of moving) {
        rects.set(it.id, { x: it.x + g.dx, y: it.y + g.dy, width: it.width, height: it.height });
      }
      for (const cid of g.connectors) geometryCache.current.delete(cid);
      const movedText =
        moving.length === 1
          ? t('canvas.moved', { title: itemTitle(moving[0] as CanvasItem) })
          : t('canvas.nudged', { count: moving.length });
      announce(
        g.skippedLocked > 0
          ? `${movedText} ${t('canvas.skipped_locked', { count: g.skippedLocked })}`
          : movedText,
      );
      const movedIds = moving.map((i) => i.id);
      void edits
        .applyRects(moving, rects, 'move', { carried: g.carried, left: g.left })
        .finally(() => resetCardElements(movedIds));
    } else if (g.kind === 'resize') {
      if (!g.moved) {
        requestFrame();
        return;
      }
      const resizing = [...g.origins.keys()].flatMap((id) => {
        const it = items.get(id);
        return it ? [it] : [];
      });
      for (const cid of g.connectors) geometryCache.current.delete(cid);
      const resizedIds = resizing.map((i) => i.id);
      void edits
        .applyRects(resizing, g.current, 'resize')
        .finally(() => resetCardElements(resizedIds));
    } else if (g.kind === 'marquee' || g.kind === 'lasso') {
      const ids = selectionIdsRef.current;
      setSelection(ids, null, false);
      if (g.kind === 'marquee' && !g.moved) {
        // A click on empty space clears the selection.
        if ((g.base.length > 0 || g.hadConnector) && !e.shiftKey) {
          setSelection([]);
          announce(t('canvas.selection_cleared'));
        }
      } else if (ids.length === 0) {
        announce(t('canvas.nothing_selected'));
      } else {
        announce(t('canvas.selected_count', { count: ids.length }));
      }
      if (g.kind === 'lasso' && toolRef.current === 'lasso') setTool('select');
    } else if (g.kind === 'connect') {
      const box = e.currentTarget.getBoundingClientRect();
      const world = worldOf(e, box);
      const targetId = itemAtWorld(world);
      const target = targetId ? items.get(targetId) : undefined;
      if (!targetId || !target) {
        announce(t('canvas.connect_cancelled'));
      } else {
        const side = nearestSide(rectOf(target), world);
        if (g.reroute) {
          void edits.reroute(g.reroute.connectorId, g.reroute.end, targetId, side);
        } else if (targetId !== g.fromId) {
          void edits.connect(g.fromId, targetId, {
            fromSide: g.fromSide === 'auto' ? undefined : g.fromSide,
            toSide: side,
          });
        } else {
          announce(t('canvas.connect_two_items'));
        }
        if (toolRef.current === 'connector') setTool('select');
      }
    }
    requestFrame();
  };

  const beginMove = (e: React.PointerEvent<HTMLDivElement>, clickedId: string | null = null) => {
    const items = itemsRef.current;
    const { editable, locked } = splitLocked(items, selectionIdsRef.current);
    if (editable.length === 0) return;
    // The cards of a moving section go with it; locked ones stay and leave the section.
    const { carried, left } = carriedMembers(items.values(), editable);
    const origins = new Map([...editable, ...carried].map((i) => [i.id, rectOf(i)]));
    const box = unionRects(editable.map(rectOf));
    if (!box) return;
    gestureRef.current = {
      kind: 'move',
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      ids: new Set(origins.keys()),
      origins,
      bounds: box,
      dx: 0,
      dy: 0,
      moved: false,
      skippedLocked: locked.length,
      clickedId,
      connectors: connectorsOf(origins.keys()),
      carried: new Set(carried.map((c) => c.id)),
      left,
    };
    capturePointer(e.currentTarget, e.pointerId);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (presentingRef.current) return;
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target)) return;
    if (
      target.closest(
        '[data-testid="canvas-card-editor"], [data-testid="canvas-actions"], [data-testid="canvas-minimap"], [data-testid="canvas-outline"], [data-testid="canvas-connector-bar"], [data-testid="canvas-label-input"], [data-card-chip]',
      )
    ) {
      return;
    }
    containerRef.current?.focus({ preventScroll: true });
    stopAnimation();
    if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
      e.preventDefault();
      panRef.current = { pointerId: e.pointerId, last: { x: e.clientX, y: e.clientY } };
      capturePointer(e.currentTarget, e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const world = worldOf(e, box);
    const activeTool = toolRef.current;

    // A handle: resize, start a connector, or move the end of a selected connector.
    const handle = target.closest<HTMLElement>(
      '[data-resize-handle], [data-connect-handle], [data-end-handle]',
    );
    if (handle) {
      e.preventDefault();
      const items = itemsRef.current;
      if (handle.dataset.resizeHandle) {
        // A collapsed section is a strip; its stored size is changed by opening it first.
        const editable = splitLocked(items, selectionIdsRef.current).editable.filter(
          (i) => !isCollapsedSection(i),
        );
        const origins = new Map(editable.map((i) => [i.id, rectOf(i)]));
        const bounds = unionRects(editable.map(rectOf));
        if (bounds) {
          gestureRef.current = {
            kind: 'resize',
            pointerId: e.pointerId,
            startClient: { x: e.clientX, y: e.clientY },
            handle: handle.dataset.resizeHandle as ResizeHandle,
            bounds,
            origins,
            current: new Map(origins),
            moved: false,
            connectors: connectorsOf(origins.keys()),
          };
          capturePointer(e.currentTarget, e.pointerId);
        }
      } else if (handle.dataset.connectHandle) {
        const fromId = hoverRef.current ?? selectedRef.current;
        if (fromId) {
          gestureRef.current = {
            kind: 'connect',
            pointerId: e.pointerId,
            fromId,
            fromSide: handle.dataset.connectHandle as Side,
            reroute: null,
            pointer: world,
            targetId: null,
          };
          capturePointer(e.currentTarget, e.pointerId);
        }
      } else if (handle.dataset.endHandle) {
        const connectorId = selectedConnectorIdRef.current;
        const c = connectorId ? connectorById.current.get(connectorId) : undefined;
        if (connectorId && c) {
          const end = handle.dataset.endHandle as 'from' | 'to';
          gestureRef.current = {
            kind: 'connect',
            pointerId: e.pointerId,
            fromId: end === 'from' ? c.fromItemId : c.toItemId,
            fromSide: 'auto',
            reroute: { connectorId, end },
            pointer: world,
            targetId: null,
          };
          capturePointer(e.currentTarget, e.pointerId);
        }
      }
      return;
    }

    const card = target.closest<HTMLElement>('[data-item-id]');
    const itemId = card?.dataset.itemId ?? itemAtWorld(world);

    // A creation tool places its item where the pointer is, once.
    if (
      activeTool === 'card' ||
      activeTool === 'sticky' ||
      activeTool === 'text' ||
      activeTool === 'shape' ||
      activeTool === 'section'
    ) {
      e.preventDefault();
      setTool('select');
      void edits.createItem(activeTool, world, shapeRef.current);
      return;
    }
    if (activeTool === 'connector') {
      if (itemId) {
        const item = itemsRef.current.get(itemId);
        gestureRef.current = {
          kind: 'connect',
          pointerId: e.pointerId,
          fromId: itemId,
          fromSide: item ? nearestSide(rectOf(item), world) : 'auto',
          reroute: null,
          pointer: world,
          targetId: null,
        };
        capturePointer(e.currentTarget, e.pointerId);
      }
      return;
    }
    if (activeTool === 'lasso' || (e.altKey && !itemId)) {
      gestureRef.current = {
        kind: 'lasso',
        pointerId: e.pointerId,
        points: [world],
        base: e.shiftKey ? selectionIdsRef.current : [],
        lastScreen: { x: e.clientX, y: e.clientY },
      };
      capturePointer(e.currentTarget, e.pointerId);
      return;
    }

    if (itemId) {
      if (editingId && editingId !== itemId) setEditingId(null);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (additive) {
        // Toggle the item (and its group) in or out of the selection; no drag starts.
        const members = withGroupMembers(itemsRef.current, [itemId]);
        const has = selectionIdsRef.current.includes(itemId);
        const next = has
          ? selectionIdsRef.current.filter((id) => !members.includes(id))
          : [
              ...selectionIdsRef.current,
              ...members.filter((m) => !selectionIdsRef.current.includes(m)),
            ];
        setSelection(next, null, false);
        announce(t('canvas.selected_count', { count: next.length }));
        return;
      }
      if (!selectionIdsRef.current.includes(itemId)) {
        const item = itemsRef.current.get(itemId);
        setSelection([itemId]);
        if (item && selectionIdsRef.current.length === 1) {
          announce(
            t('canvas.selected', {
              type: itemTypeLabel(item.itemType),
              title: itemTitle(item),
              position: (orderedItems.findIndex((i) => i.id === itemId) + 1).toLocaleString(),
              total: orderedItems.length.toLocaleString(),
            }),
          );
        } else {
          announce(t('canvas.selected_count', { count: selectionIdsRef.current.length }));
        }
      } else {
        selectedRef.current = itemId;
      }
      const inMultiple = selectionIdsRef.current.length > 1;
      if (editingId !== itemId) beginMove(e, inMultiple ? itemId : null);
      return;
    }

    // Empty space: a connector under the pointer is selected, else a marquee starts.
    if (editingId) setEditingId(null);
    const hit = connectorAtWorld(world);
    const picked = hit ? connectorById.current.get(hit) : undefined;
    if (hit && picked) {
      setSelection([], hit);
      const from = itemsRef.current.get(picked.fromItemId);
      const to = itemsRef.current.get(picked.toItemId);
      announce(
        t('canvas.selected_connector', {
          from: from ? itemTitle(from) : '',
          to: to ? itemTitle(to) : '',
        }),
      );
      requestFrame();
      return;
    }
    const hadConnector = Boolean(selectedConnectorId);
    if (hadConnector) setSelectedConnectorId(null);
    gestureRef.current = {
      kind: 'marquee',
      pointerId: e.pointerId,
      start: world,
      end: world,
      base: selectionIdsRef.current,
      hadConnector,
      moved: false,
    };
    capturePointer(e.currentTarget, e.pointerId);
    requestFrame();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.target as Node)) return;
    const box = e.currentTarget.getBoundingClientRect();
    pointerRef.current = { x: e.clientX - box.left, y: e.clientY - box.top };
    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      const v = viewportRef.current;
      setViewport({ ...v, x: v.x + e.clientX - pan.last.x, y: v.y + e.clientY - pan.last.y });
      pan.last = { x: e.clientX, y: e.clientY };
      return;
    }
    const g = gestureRef.current;
    if (!g) {
      // Hovering an item shows its connect handles.
      const over = itemAtWorld(worldOf(e, box));
      const handleOver = (e.target as HTMLElement).closest('[data-connect-handle]');
      const next = handleOver ? hoverRef.current : over;
      if (next !== hoverRef.current) {
        hoverRef.current = next;
        requestFrame();
      }
      return;
    }
    if (g.pointerId !== e.pointerId) return;
    const world = worldOf(e, box);
    const zoom = viewportRef.current.zoom;
    const s = settingsRef.current;

    if (g.kind === 'move') {
      const dxScreen = e.clientX - g.startClient.x;
      const dyScreen = e.clientY - g.startClient.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < DRAG_START_PX) return;
      g.moved = true;
      let dx = dxScreen / zoom;
      let dy = dyScreen / zoom;
      guidesRef.current = [];
      // Holding Alt moves freely. The box around the whole selection snaps, not each item.
      if (!e.altKey && (s.snap !== false || s.grid)) {
        const moving = {
          x: g.bounds.x + dx,
          y: g.bounds.y + dy,
          width: g.bounds.width,
          height: g.bounds.height,
        };
        const threshold = SNAP_THRESHOLD_PX / zoom;
        const others = s.snap !== false ? index.neighbours(moving, 400, g.ids) : [];
        const snap = computeSnap(moving, others, threshold, s.grid ? GRID_SIZE : null);
        dx += snap.dx;
        dy += snap.dy;
        guidesRef.current = snap.guides;
      }
      g.dx = dx;
      g.dy = dy;
      for (const cid of g.connectors) geometryCache.current.delete(cid);
      requestFrame();
    } else if (g.kind === 'resize') {
      const dxScreen = e.clientX - g.startClient.x;
      const dyScreen = e.clientY - g.startClient.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < DRAG_START_PX) return;
      g.moved = true;
      let dx = dxScreen / zoom;
      let dy = dyScreen / zoom;
      guidesRef.current = [];
      let next = resizeRect(g.bounds, g.handle, dx, dy, { keepAspect: e.shiftKey });
      if (!e.altKey && (s.snap !== false || s.grid) && !e.shiftKey) {
        const threshold = SNAP_THRESHOLD_PX / zoom;
        const others =
          s.snap !== false ? index.neighbours(next, 400, new Set(g.origins.keys())) : [];
        const snap = computeSnap(next, others, threshold, s.grid ? GRID_SIZE : null);
        // Only the edges being dragged follow the snap.
        if (g.handle.includes('e')) dx += snap.dx;
        else if (g.handle.includes('w')) dx += snap.dx;
        if (g.handle.includes('s')) dy += snap.dy;
        else if (g.handle.includes('n')) dy += snap.dy;
        next = resizeRect(g.bounds, g.handle, dx, dy, {});
        guidesRef.current = snap.guides;
      }
      g.current =
        g.origins.size === 1
          ? new Map([[[...g.origins.keys()][0] as string, next]])
          : scaleRectsBetween(g.origins, g.bounds, next);
      for (const cid of g.connectors) geometryCache.current.delete(cid);
      requestFrame();
    } else if (g.kind === 'marquee') {
      g.end = world;
      const distance = Math.hypot(world.x - g.start.x, world.y - g.start.y) * zoom;
      if (!g.moved && distance < DRAG_START_PX) return;
      g.moved = true;
      const rect = {
        x: Math.min(g.start.x, world.x),
        y: Math.min(g.start.y, world.y),
        width: Math.abs(world.x - g.start.x),
        height: Math.abs(world.y - g.start.y),
      };
      const found = withGroupMembers(
        itemsRef.current,
        withoutPartialSections(selectInRect(index, rect), rect),
      );
      selectionIdsRef.current = e.shiftKey ? [...new Set([...g.base, ...found])] : found;
      requestFrame();
    } else if (g.kind === 'lasso') {
      const moved = Math.hypot(e.clientX - g.lastScreen.x, e.clientY - g.lastScreen.y);
      if (moved < LASSO_STEP_PX) return;
      g.lastScreen = { x: e.clientX, y: e.clientY };
      g.points.push(world);
      const xs = g.points.map((pt) => pt.x);
      const ys = g.points.map((pt) => pt.y);
      const bounds = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
      const found = withGroupMembers(
        itemsRef.current,
        withoutPartialSections(selectInPolygon(index, g.points), bounds),
      );
      selectionIdsRef.current = e.shiftKey ? [...new Set([...g.base, ...found])] : found;
      requestFrame();
    } else if (g.kind === 'connect') {
      g.pointer = world;
      const over = itemAtWorld(world);
      g.targetId = over && over !== g.fromId ? over : g.reroute && over ? over : null;
      requestFrame();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current?.pointerId === e.pointerId) {
      panRef.current = null;
      return;
    }
    finishGesture(e);
  };

  // --- Keyboard ---
  /** `K` opens the list: to connect the selected item, or (with a connector selected) to move
   * its end (`Shift+K` its start). */
  const pickConnector = (end: 'from' | 'to' = 'to'): void => {
    const connectorId = selectedConnectorIdRef.current;
    if (connectorId && selectionIdsRef.current.length === 0) {
      setPicker({ kind: 'reroute', connectorId, end });
      return;
    }
    const from = selectedRef.current;
    if (!from || !itemsRef.current.has(from)) {
      announce(t('canvas.nothing_selected'));
      return;
    }
    setPicker({ kind: 'connect' });
  };

  /** Opens the selected items as a table or a graph in a new tab. They stay as they are now. */
  const openSelectionView = (kind: 'table' | 'graph'): void => {
    const ids = selectionIdsRef.current;
    if (ids.length === 0) {
      announce(t('canvas.nothing_selected'));
      return;
    }
    requestOpenSelectionView({
      kind,
      canvasId: canvas.id,
      canvasName: canvas.name,
      itemIds: [...ids],
    });
    announce(t('canvas.selection_view_opened', { count: ids.length, kind: kind }));
  };

  // --- Presentation: the sections as slides (prompt 4.8) ---

  const presentationSections = React.useMemo(() => {
    void itemsVersion;
    const sections = [...itemsRef.current.values()].filter((i) => i.itemType === 'section');
    const saved = settings.presentation ?? [];
    const rank = new Map(
      readingOrder(sections.map((s) => ({ ...rectOf(s), id: s.id }))).map((r, n) => [r.id, n]),
    );
    const at = (id: string) => {
      const i = saved.indexOf(id);
      return i >= 0 ? i : saved.length + (rank.get(id) ?? 0);
    };
    return sections
      .sort((a, b) => at(a.id) - at(b.id))
      .map((s) => ({ id: s.id, title: s.content?.trim() || t('canvas.new_section_title') }));
  }, [itemsVersion, settings.presentation]);

  /** Puts a section opened only for a slide back as it was stored. Writes nothing. */
  const closeSlideSection = React.useCallback(() => {
    const saved = presentSaved.current;
    if (!saved?.expandedId || !saved.original) return;
    const current = itemsRef.current.get(saved.expandedId);
    if (current) {
      applyLocal({
        label: 'collapse',
        items: [{ id: saved.expandedId, before: current, after: saved.original }],
        connectors: [],
      });
    }
    saved.expandedId = null;
    saved.original = null;
  }, [applyLocal]);

  const showSlide = React.useCallback(
    (order: string[], index: number, lead = '') => {
      const saved = presentSaved.current;
      const id = order[index];
      const section = id ? itemsRef.current.get(id) : undefined;
      if (!saved || !section) return;
      closeSlideSection();
      // A collapsed section is shown open for its slide, on screen only; it is not written.
      const fresh = itemsRef.current.get(section.id) as CanvasItem;
      if (isCollapsedSection(fresh)) {
        const style = { ...parseStyle(fresh.style) };
        style.collapsed = undefined;
        const open: CanvasItem = {
          ...fresh,
          style: JSON.stringify(style, (_k, v) => (v === undefined ? undefined : v)),
        };
        saved.expandedId = fresh.id;
        saved.original = fresh;
        applyLocal({
          label: 'collapse',
          items: [{ id: fresh.id, before: fresh, after: open }],
          connectors: [],
        });
      }
      const shown = itemsRef.current.get(section.id) as CanvasItem;
      const { width, height } = sizeRef.current;
      animateTo(fitViewport(rectOf(shown), width, height, 56, 2));
      setPresenting({ order, index });
      announce(
        `${lead}${t('canvas.present.slide', {
          n: index + 1,
          total: order.length,
          title: shown.content?.trim() || t('canvas.new_section_title'),
        })}`,
      );
    },
    [animateTo, announce, applyLocal, closeSlideSection],
  );

  const startPresentation = (order: string[]): void => {
    if (order.length === 0) return;
    setPresentDialogOpen(false);
    saveSettings({ ...settings, presentation: order });
    presentSaved.current = {
      viewport: viewportRef.current,
      selection: [...selectionIdsRef.current],
      expandedId: null,
      original: null,
    };
    setSelection([]);
    setEditingId(null);
    presentingRef.current = { order, index: 0 };
    showSlide(order, 0, `${t('canvas.present.started')} `);
  };

  const exitPresentation = React.useCallback(() => {
    const saved = presentSaved.current;
    closeSlideSection();
    presentingRef.current = null;
    setPresenting(null);
    if (saved) {
      stopAnimation();
      setViewport(saved.viewport);
      setSelection(saved.selection);
    }
    presentSaved.current = null;
    containerRef.current?.focus({ preventScroll: true });
    announce(t('canvas.present.ended'));
  }, [announce, closeSlideSection, setSelection, setViewport, stopAnimation]);

  // Focus moves into the presentation when it starts.
  const presentingNow = presenting !== null;
  React.useEffect(() => {
    if (presentingNow) overlayRef.current?.focus({ preventScroll: true });
  }, [presentingNow]);

  /** Opens or closes the suggestions panel. It shares the right edge with the items list. */
  const toggleSuggestions = (): void => {
    if (suggestionsOpen) suggestionFocusRef.current = null;
    else setOutlineOpen(false);
    setSuggestionsOpen(!suggestionsOpen);
  };

  const runCommand = (command: CanvasCommand): void => {
    // While presenting, the canvas cannot be edited and no other command runs.
    if (presentingRef.current) return;
    switch (command) {
      case 'fit-all':
        fitAll();
        break;
      case 'fit-selection':
        fitSelection();
        break;
      case 'toggle-minimap':
        saveSettings({ ...settingsRef.current, minimap: !settingsRef.current.minimap });
        break;
      case 'toggle-outline':
        if (!outlineOpen) setSuggestionsOpen(false);
        setOutlineOpen(!outlineOpen);
        break;
      case 'tool-select':
        setTool('select');
        break;
      case 'tool-lasso':
        setTool('lasso');
        break;
      case 'tool-card':
      case 'tool-sticky':
      case 'tool-text':
      case 'tool-section':
      case 'tool-connector':
        setTool(command.slice(5) as Tool);
        break;
      case 'tool-shape-rectangle':
      case 'tool-shape-rounded':
      case 'tool-shape-ellipse':
      case 'tool-shape-diamond':
        setTool('shape', command.slice(11) as ShapeKind);
        break;
      case 'tool-image':
        fileInputRef.current?.click();
        break;
      case 'select-all':
        edits.selectAll();
        break;
      case 'copy':
        edits.copy();
        break;
      case 'cut':
        void edits.cut();
        break;
      case 'paste':
        void edits.pasteLast();
        break;
      case 'duplicate':
        void edits.duplicate();
        break;
      case 'delete':
        if (selectedConnectorIdRef.current && selectionIdsRef.current.length === 0) {
          void edits.deleteConnector(selectedConnectorIdRef.current);
        } else {
          void edits.deleteSelection();
        }
        break;
      case 'group':
        void edits.group();
        break;
      case 'ungroup':
        void edits.ungroup();
        break;
      case 'lock':
        void edits.setLocked(true);
        break;
      case 'unlock':
        void edits.setLocked(false);
        break;
      case 'order-front':
        void edits.reorder('front');
        break;
      case 'order-forward':
        void edits.reorder('forward');
        break;
      case 'order-backward':
        void edits.reorder('backward');
        break;
      case 'order-back':
        void edits.reorder('back');
        break;
      case 'align-left':
      case 'align-centre':
      case 'align-right':
      case 'align-top':
      case 'align-middle':
      case 'align-bottom':
        void edits.align(command.slice(6) as Parameters<CanvasEdits['align']>[0]);
        break;
      case 'distribute-horizontal':
        void edits.distribute('horizontal');
        break;
      case 'distribute-vertical':
        void edits.distribute('vertical');
        break;
      case 'connect-to':
      case 'reroute-end':
        pickConnector('to');
        break;
      case 'reroute-start':
        pickConnector('from');
        break;
      case 'undo':
        void edits.undo();
        break;
      case 'redo':
        void edits.redo();
        break;
      case 'toggle-collapse':
        void edits.toggleCollapse();
        break;
      case 'rename-section': {
        const picked = selectedRef.current ? itemsRef.current.get(selectedRef.current) : undefined;
        if (picked?.itemType === 'section') startTitleEditing(picked.id);
        else announce(t('canvas.section.not_a_section'));
        break;
      }
      case 'arrange-grid':
      case 'arrange-list':
      case 'arrange-row':
      case 'arrange-mindmap':
        void edits.arrangeSection(command.slice(8) as ArrangeMode);
        break;
      case 'toggle-suggestions':
        toggleSuggestions();
        break;
      case 'export':
        setExportOpen(true);
        break;
      case 'present':
        setPresentDialogOpen(true);
        break;
      case 'open-selection-table':
        openSelectionView('table');
        break;
      case 'open-selection-graph':
        openSelectionView('graph');
        break;
      case 'section-colour-none':
        void edits.setSectionColour(null);
        break;
      case 'section-colour-gray':
      case 'section-colour-brown':
      case 'section-colour-orange':
      case 'section-colour-yellow':
      case 'section-colour-green':
      case 'section-colour-blue':
      case 'section-colour-purple':
      case 'section-colour-pink':
      case 'section-colour-red':
        void edits.setSectionColour(command.slice(15) as CanvasColor);
        break;
    }
  };
  const runCommandRef = React.useRef(runCommand);
  runCommandRef.current = runCommand;

  /** Undo and redo work wherever focus is on the canvas, except inside a text field. */
  const onSectionKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (presentingRef.current) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-testid="canvas-card-editor"]') || isTextField(target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && !e.altKey && key === 'z') {
      e.preventDefault();
      void (e.shiftKey ? edits.redo() : edits.undo());
    } else if (mod && !e.altKey && !e.shiftKey && key === 'y') {
      e.preventDefault();
      void edits.redo();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const mod = e.ctrlKey || e.metaKey;
    const arrows: Record<string, Direction> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const direction = arrows[e.key];
    if (direction) {
      if (!mod && !e.altKey) {
        e.preventDefault();
        navigate(direction);
      } else if (e.altKey && e.shiftKey) {
        // Alt+Shift+arrow resizes by 4; with Ctrl or Cmd as well, by 40.
        e.preventDefault();
        void edits.resizeSelected(direction, mod);
      } else if (mod) {
        // Ctrl+arrow moves the selection 4 units, with Shift 40, with Alt 1.
        e.preventDefault();
        void edits.nudge(direction, { shift: e.shiftKey, alt: e.altKey });
      }
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      spaceDown.current = true;
      containerRef.current?.setAttribute('data-panning', 'true');
      return;
    }
    if (e.key === 'Escape') {
      if (gestureRef.current) cancelGesture();
      else if (toolRef.current !== 'select') setTool('select');
      else if (selectionIdsRef.current.length > 0 || selectedConnectorId) {
        select(null);
        announce(t('canvas.selection_cleared'));
      }
      return;
    }
    if (e.key === 'Enter') {
      if (selectedConnectorId && selectionIdsRef.current.length === 0) {
        e.preventDefault();
        setLabelEditingId(selectedConnectorId);
        return;
      }
      const item = selectedRef.current ? itemsRef.current.get(selectedRef.current) : null;
      if (item) {
        e.preventDefault();
        openItem(item);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      runCommand('delete');
      return;
    }
    if (mod && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        runCommand('select-all');
      } else if (key === 'd') {
        e.preventDefault();
        runCommand('duplicate');
      } else if (key === 'g') {
        e.preventDefault();
        runCommand(e.shiftKey ? 'ungroup' : 'group');
      } else if (key === 'l' && e.shiftKey) {
        e.preventDefault();
        const free = selectionIdsRef.current
          .map((id) => itemsRef.current.get(id))
          .filter((i): i is CanvasItem => Boolean(i));
        runCommand(free.length > 0 && free.every((i) => i.isLocked) ? 'unlock' : 'lock');
      }
      return;
    }
    if (e.altKey) return;
    // [ and ] change the stacking order; Shift sends to the very front or back. (Ctrl+[ and
    // Ctrl+] are the app's tab history.)
    if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
      e.preventDefault();
      const forward = e.code === 'BracketRight';
      runCommand(
        forward
          ? e.shiftKey
            ? 'order-front'
            : 'order-forward'
          : e.shiftKey
            ? 'order-back'
            : 'order-backward',
      );
      return;
    }
    if (e.shiftKey && e.code === 'Digit1') {
      e.preventDefault();
      fitAll();
    } else if (e.shiftKey && e.code === 'Digit2') {
      e.preventDefault();
      fitSelection();
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomBy(1 / ZOOM_STEP);
    } else if (e.key === '0') {
      e.preventDefault();
      resetZoom();
    } else if (e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      runCommand('reroute-start');
    } else if (e.shiftKey && e.code === 'KeyE') {
      e.preventDefault();
      runCommand('toggle-collapse');
    } else if (e.shiftKey && e.code === 'KeyP') {
      e.preventDefault();
      runCommand('present');
    } else if (!e.shiftKey) {
      // One-key tools.
      const tools: Record<string, CanvasCommand> = {
        v: 'tool-select',
        l: 'tool-lasso',
        n: 'tool-card',
        s: 'tool-sticky',
        t: 'tool-text',
        r: 'tool-shape-rectangle',
        e: 'tool-section',
        i: 'tool-image',
        c: 'tool-connector',
        k: 'connect-to',
      };
      const command = tools[e.key.toLowerCase()];
      if (command) {
        e.preventDefault();
        runCommand(command);
      }
    }
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') {
      spaceDown.current = false;
      containerRef.current?.removeAttribute('data-panning');
    }
  };

  // Escape cancels a gesture even when focus moved; losing focus cancels it too.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gestureRef.current) cancelGesture();
    };
    const onBlur = () => {
      if (gestureRef.current) cancelGesture();
      spaceDown.current = false;
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [cancelGesture]);

  // A table row or a graph node asks to see an item here. An item hidden by a collapsed section
  // shows its section instead; one that is gone says so.
  const revealItem = React.useCallback(
    (itemId: string) => {
      const item = itemsRef.current.get(itemId);
      if (!item) {
        announce(t('canvas.reveal_gone'));
        return;
      }
      const hider = hiddenRef.current.get(itemId);
      if (hider) {
        announce(t('canvas.reveal_hidden', { title: itemTitle(item) }));
        select(hider, true);
        return;
      }
      select(itemId, true);
      announce(t('canvas.revealed', { title: itemTitle(item) }));
    },
    [announce, select],
  );
  const revealRef = React.useRef(revealItem);
  revealRef.current = revealItem;
  React.useEffect(() => {
    const pending = takePendingReveal(canvas.id);
    if (pending) revealRef.current(pending);
    const onReveal = (event: Event) => {
      const detail = (event as CustomEvent<{ canvasId: string; itemId: string }>).detail;
      if (detail?.canvasId !== canvas.id) return;
      takePendingReveal(canvas.id);
      revealRef.current(detail.itemId);
    };
    window.addEventListener('notebarn:reveal-canvas-item', onReveal);
    return () => window.removeEventListener('notebarn:reveal-canvas-item', onReveal);
  }, [canvas.id]);

  // Commands from the palette reach the open canvas as events.
  React.useEffect(() => {
    const onCommand = (event: Event) => {
      const command = (event as CustomEvent<{ command: string }>).detail?.command;
      if (isCanvasCommand(command)) runCommandRef.current(command);
    };
    window.addEventListener('notebarn:canvas-command', onCommand);
    return () => window.removeEventListener('notebarn:canvas-command', onCommand);
  }, []);

  const selectedItem =
    selectedIds.length > 0 && selectedRef.current
      ? (itemsRef.current.get(selectedRef.current) ?? null)
      : null;
  const selectedItems = selectedIds.flatMap((id) => {
    const i = itemsRef.current.get(id);
    return i ? [i] : [];
  });
  const selectedConnector = selectedConnectorId
    ? (connectorById.current.get(selectedConnectorId) ?? null)
    : null;
  const items = itemsRef.current;
  const isEmpty = items.size === 0;

  const primaryAction = (() => {
    if (!selectedItem || selectedItems.length !== 1) return null;
    if (isTextItem(selectedItem.itemType)) {
      return { kind: 'edit' as const, onRun: () => startEditing(selectedItem.id) };
    }
    if (
      selectedItem.sourceId &&
      ['canvas', 'note', 'database_view', 'reference', 'highlight'].includes(selectedItem.itemType)
    ) {
      return { kind: 'open' as const, onRun: () => openItem(selectedItem) };
    }
    return null;
  })();

  return (
    <section
      data-presenting={presenting ? 'true' : undefined}
      className="relative flex h-full w-full flex-col"
      aria-label={canvas.name}
      data-testid="canvas-view"
      data-low-detail={lowDetail ? 'true' : 'false'}
      onKeyDown={onSectionKeyDown}
      onCopy={(e) => {
        if (presentingRef.current || isTextField(e.target as HTMLElement)) return;
        const data = edits.copyForEvent();
        if (!data) return;
        e.clipboardData.setData('application/x-notebarn-canvas', data.json);
        e.clipboardData.setData('text/plain', data.text);
        e.preventDefault();
      }}
      onCut={(e) => {
        if (presentingRef.current || isTextField(e.target as HTMLElement)) return;
        const data = edits.copyForEvent();
        if (!data) return;
        e.clipboardData.setData('application/x-notebarn-canvas', data.json);
        e.clipboardData.setData('text/plain', data.text);
        e.preventDefault();
        void edits.deleteSelection();
      }}
      onPaste={(e) => {
        if (presentingRef.current || isTextField(e.target as HTMLElement)) return;
        if (edits.pasteFromEvent(e.clipboardData)) e.preventDefault();
      }}
    >
      <div
        role="toolbar"
        aria-label={t('canvas.toolbar')}
        data-chrome
        data-testid="canvas-toolbar"
        className="absolute left-3 top-3 z-20 flex items-center gap-0.5 rounded-md border border-border bg-[var(--bg-elevated)] p-0.5 shadow-sm"
      >
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.zoom_out')}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        >
          <ZoomOut className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`${BUTTON} w-14 tabular-nums`}
          aria-label={t('canvas.zoom_reset', { percent: zoomPercent })}
          data-testid="canvas-zoom-level"
          onClick={resetZoom}
        >
          {zoomPercent} %
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.zoom_in')}
          onClick={() => zoomBy(ZOOM_STEP)}
        >
          <ZoomIn className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.fit_all')}
          title={t('canvasSurface.shift_1')}
          onClick={() => fitAll()}
        >
          <Maximize className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.fit_selection')}
          title={t('canvasSurface.shift_2')}
          onClick={fitSelection}
        >
          <Scan className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.snap')}
          aria-pressed={settings.snap !== false}
          onClick={() => saveSettings({ ...settings, snap: settings.snap === false })}
        >
          <Magnet className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.grid')}
          aria-pressed={settings.grid === true}
          onClick={() => saveSettings({ ...settings, grid: !settings.grid })}
        >
          <Grid3x3 className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.minimap')}
          aria-pressed={settings.minimap !== false}
          onClick={() => saveSettings({ ...settings, minimap: settings.minimap === false })}
        >
          <MapIcon className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.outline')}
          aria-pressed={outlineOpen}
          onClick={() => {
            if (!outlineOpen) setSuggestionsOpen(false);
            setOutlineOpen((o) => !o);
          }}
        >
          <List className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.suggestions')}
          aria-pressed={suggestionsOpen}
          data-testid="canvas-suggestions-toggle"
          onClick={toggleSuggestions}
        >
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        role="toolbar"
        aria-label={t('canvas.present_export.toolbar')}
        data-chrome
        data-testid="canvas-share-toolbar"
        className="absolute right-3 top-3 z-20 flex items-center gap-0.5 rounded-md border border-border bg-[var(--bg-elevated)] p-0.5 shadow-sm"
      >
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.present.button')}
          title={t('canvasSurface.shift_p')}
          data-testid="canvas-present-open"
          onClick={() => setPresentDialogOpen(true)}
        >
          <Presentation className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('canvas.export.button')}
          data-testid="canvas-export-open"
          onClick={() => setExportOpen(true)}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-label={t('chat.open_canvas')}
          title={t('chat.open_canvas')}
          data-testid="canvas-ask-sources"
          onClick={() => requestAskSources({ scopeType: 'canvas', scopeId: canvas.id })}
        >
          <MessageSquareText className="h-4 w-4" aria-hidden="true" />
        </button>
        <NoAiMenuButton
          workspaceId={canvas.workspaceId}
          entityType="canvas"
          entityId={canvas.id}
          name={canvas.name}
          className={BUTTON}
        />
      </div>

      <CanvasTools
        tool={tool}
        shape={shape}
        canUndo={historyDepth.undo > 0}
        canRedo={historyDepth.redo > 0}
        onTool={(next, nextShape) => {
          setTool(next, nextShape);
          containerRef.current?.focus({ preventScroll: true });
        }}
        onImage={() => fileInputRef.current?.click()}
        onUndo={() => void edits.undo()}
        onRedo={() => void edits.redo()}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('canvas.tool.image')}
        data-testid="canvas-image-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) void edits.addImages(files);
        }}
      />

      <div
        ref={containerRef}
        role="application"
        aria-roledescription={t('canvas.roledescription')}
        aria-label={t('canvas.region_label', { name: canvas.name })}
        aria-describedby={helpId}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas is one focusable application region with its own keyboard model; its items are not focus stops because most are not mounted (docs/canvas-engine.md)
        tabIndex={0}
        data-testid="canvas-surface"
        data-tool={tool}
        className="relative flex-1 overflow-hidden bg-page outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--focus-ring)] data-[panning=true]:cursor-grab data-[tool=card]:cursor-crosshair data-[tool=sticky]:cursor-crosshair data-[tool=text]:cursor-crosshair data-[tool=shape]:cursor-crosshair data-[tool=section]:cursor-crosshair data-[tool=connector]:cursor-crosshair data-[tool=lasso]:cursor-crosshair"
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          pointerRef.current = null;
          if (hoverRef.current && !gestureRef.current) {
            hoverRef.current = null;
            requestFrame();
          }
        }}
        onPointerCancel={() => {
          panRef.current = null;
          cancelGesture();
        }}
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement;
          if (!e.currentTarget.contains(target)) return;
          if (
            target.closest(
              '[data-resize-handle], [data-connect-handle], [data-end-handle], [data-testid="canvas-connector-bar"]',
            )
          )
            return;
          const box = e.currentTarget.getBoundingClientRect();
          const world = worldOf(e, box);
          const card = target.closest<HTMLElement>('[data-item-id]');
          const id = card?.dataset.itemId ?? itemAtWorld(world);
          const item = id ? itemsRef.current.get(id) : null;
          if (item) {
            if (item.groupId && selectionIdsRef.current.length > 1) {
              // Double-click inside a group picks that one member.
              setSelection([item.id], null, false);
              return;
            }
            if (isTextItem(item.itemType)) startEditing(item.id);
            else if (item.itemType === 'section') startTitleEditing(item.id);
            return;
          }
          const hit = connectorAtWorld(world);
          if (hit) {
            setSelection([], hit);
            setLabelEditingId(hit);
            return;
          }
          // Double-click on empty space makes a card there and puts the cursor in it.
          void edits.createItem('card', world);
        }}
        onDragOver={(e) => {
          const types = [...e.dataTransfer.types];
          const wanted =
            types.some((type) => CANVAS_DROP_TYPES.includes(type)) ||
            types.includes('Files') ||
            types.includes('text/uri-list') ||
            types.includes('text/plain');
          if (!wanted) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          dropPreviewRef.current = worldOf(e, e.currentTarget.getBoundingClientRect());
          requestFrame();
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          dropPreviewRef.current = null;
          requestFrame();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (presentingRef.current) return;
          dropPreviewRef.current = null;
          requestFrame();
          const data = e.dataTransfer;
          const at = worldOf(e, e.currentTarget.getBoundingClientRect());
          // A highlight, a paper or a page: one card, one undo step.
          const source = readSourceDrop((mime) => data.getData(mime));
          if (source) {
            void edits.dropSource(source, at);
            return;
          }
          const images = [...data.files].filter((f) => f.type.startsWith('image/'));
          if (images.length > 0) {
            void edits.addImages(images, at);
            return;
          }
          const text = data.getData('text/uri-list') || data.getData('text/plain');
          if (text) void edits.dropText(text, at);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        <canvas ref={connectorCanvasRef} className="pointer-events-none absolute left-0 top-0" />
        <div
          ref={layerRef}
          className="absolute left-0 top-0 origin-top-left will-change-transform"
          data-testid="canvas-layer"
        >
          {mounted.map((id) => {
            const item = items.get(id);
            if (!item) return null;
            return (
              <CanvasItemView
                key={id}
                item={item}
                status={statuses.get(id)}
                actions={cardActions}
                memberCount={item.itemType === 'section' ? (memberCounts.get(id) ?? 0) : undefined}
                titleEditing={titleEditingId === id}
                editor={
                  editingId === id ? (
                    <CardEditor
                      workspaceId={item.workspaceId}
                      itemId={id}
                      initialText={item.textPreview ?? ''}
                      label={`${itemTypeLabel(item.itemType)}: ${itemTitle(item)}`}
                      onTextChange={(text) => onCardText(id, text)}
                      onDone={stopEditing}
                    />
                  ) : undefined
                }
              />
            );
          })}
        </div>
        <canvas ref={guideCanvasRef} className="pointer-events-none absolute left-0 top-0" />
        <div
          ref={selectionRef}
          hidden
          data-testid="canvas-selection"
          className="pointer-events-none absolute left-0 top-0 rounded-md"
          style={{ boxShadow: '0 0 0 2px var(--focus-ring)' }}
        />
        {RESIZE_HANDLES.map((h, i) => (
          <div
            key={h}
            ref={(el) => {
              handleRefs.current[i] = el;
            }}
            aria-hidden="true"
            data-resize-handle={h}
            data-testid={`canvas-handle-${h}`}
            className="absolute left-0 top-0 z-10 h-7 w-7 items-center justify-center"
            style={{ display: 'none', cursor: `${h}-resize`, touchAction: 'none' }}
          >
            <span className="block h-2.5 w-2.5 rounded-sm border-2 border-[var(--focus-ring)] bg-[var(--bg-elevated)]" />
          </div>
        ))}
        {(['top', 'right', 'bottom', 'left'] as Side[]).map((side) => (
          <div
            key={side}
            ref={(el) => {
              connectHandleRefs.current[side] = el;
            }}
            aria-hidden="true"
            data-connect-handle={side}
            data-testid={`canvas-connect-${side}`}
            className="absolute left-0 top-0 z-10 h-7 w-7 cursor-crosshair items-center justify-center"
            style={{ display: 'none', touchAction: 'none' }}
          >
            <span className="block h-3 w-3 rounded-full border-2 border-[var(--focus-ring)] bg-[var(--bg-elevated)]" />
          </div>
        ))}
        {(['from', 'to'] as const).map((end) => (
          <div
            key={end}
            ref={(el) => {
              endHandleRefs.current[end] = el;
            }}
            aria-hidden="true"
            data-end-handle={end}
            data-testid={`canvas-end-${end}`}
            className="absolute left-0 top-0 z-10 h-7 w-7 cursor-grab items-center justify-center"
            style={{ display: 'none', touchAction: 'none' }}
          >
            <span className="block h-3 w-3 rounded-full border-2 border-[var(--focus-ring)] bg-[var(--focus-ring)]" />
          </div>
        ))}
        {selectedItem && selectedItems.length > 0 && !editingId ? (
          <div
            ref={actionsRef}
            data-chrome
            data-testid="canvas-actions"
            className="absolute left-0 top-0 z-10"
          >
            <SelectionBar
              count={selectedItems.length}
              primary={primaryAction}
              anyLocked={selectedItems.some((i) => i.isLocked)}
              allLocked={selectedItems.every((i) => i.isLocked)}
              anyGrouped={selectedItems.some((i) => i.groupId)}
              onDuplicate={() => runCommand('duplicate')}
              onGroup={() => runCommand('group')}
              onUngroup={() => runCommand('ungroup')}
              onLock={(locked) => runCommand(locked ? 'lock' : 'unlock')}
              onDelete={() => runCommand('delete')}
              onOrder={(c) => void edits.reorder(c)}
              onAlign={(m) => void edits.align(m)}
              onDistribute={(a) => void edits.distribute(a)}
              section={
                selectedItems.length === 1 && selectedItem?.itemType === 'section'
                  ? {
                      collapsed: isCollapsedSection(selectedItem),
                      color: parseStyle(selectedItem.style).color ?? null,
                      onToggleCollapse: () => void edits.toggleCollapse(selectedItem.id),
                      onRename: () => startTitleEditing(selectedItem.id),
                      onColour: (c) => void edits.setSectionColour(c),
                    }
                  : undefined
              }
              canArrange={edits.targetSection() !== null}
              onArrange={(mode) => void edits.arrangeSection(mode)}
              onOpenTable={() => openSelectionView('table')}
              onOpenGraph={() => openSelectionView('graph')}
            />
          </div>
        ) : null}
        {selectedConnector ? (
          <ConnectorBar
            connector={selectedConnector}
            barRef={connectorBarRef}
            onChange={(patch) => void edits.updateConnector(selectedConnector.id, patch)}
            onEditLabel={() => setLabelEditingId(selectedConnector.id)}
            onDelete={() => void edits.deleteConnector(selectedConnector.id)}
          />
        ) : null}
        {labelEditingId && connectorById.current.get(labelEditingId) ? (
          <input
            ref={(el) => {
              labelInputRef.current = el;
              el?.focus();
            }}
            type="text"
            data-testid="canvas-label-input"
            aria-label={t('canvas.connector.label_input')}
            defaultValue={connectorById.current.get(labelEditingId)?.label ?? ''}
            className="absolute left-0 top-0 z-20 h-7 w-40 rounded border border-[var(--focus-ring)] bg-[var(--bg-elevated)] px-2 text-xs text-text-primary outline-none"
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                const id = labelEditingId;
                void edits.labelConnector(id, e.currentTarget.value);
                setLabelEditingId(null);
                containerRef.current?.focus({ preventScroll: true });
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setLabelEditingId(null);
                containerRef.current?.focus({ preventScroll: true });
              }
            }}
            onBlur={(e) => {
              if (labelEditingId) void edits.labelConnector(labelEditingId, e.currentTarget.value);
              setLabelEditingId(null);
            }}
          />
        ) : null}
        {editingId ? (
          <div className="absolute right-24 top-3 z-20">
            <button
              type="button"
              className="inline-flex h-7 items-center rounded-md border border-border bg-[var(--bg-elevated)] px-2 text-xs shadow-sm"
              onClick={stopEditing}
            >
              {t('canvas.done_editing')}
            </button>
          </div>
        ) : null}
        {isEmpty ? (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
            data-testid="canvas-empty"
          >
            <EmptyState
              icon={<LayoutGrid className="h-8 w-8 text-text-tertiary" aria-hidden="true" />}
              title={t('canvas.empty_title')}
              description={t('canvas.empty_desc')}
              action={
                <Button
                  size="sm"
                  variant="primary"
                  className="pointer-events-auto"
                  data-testid="canvas-empty-action"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setTool('card');
                    containerRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {t('canvas.empty_action')}
                </Button>
              }
            />
          </div>
        ) : null}
      </div>

      {settings.minimap !== false && !isEmpty ? (
        <Minimap
          ref={minimapRef}
          index={index}
          itemsVersion={itemsVersion}
          size={settings.minimapSize === 'large' ? 'large' : 'small'}
          onCentre={(world) => {
            const { width, height } = sizeRef.current;
            const v = viewportRef.current;
            setViewport({
              ...v,
              x: width / 2 - world.x * v.zoom,
              y: height / 2 - world.y * v.zoom,
            });
          }}
          onNudge={(fx, fy) => {
            const { width, height } = sizeRef.current;
            const v = viewportRef.current;
            setViewport({ ...v, x: v.x - fx * width, y: v.y - fy * height });
          }}
        />
      ) : null}
      {outlineOpen ? (
        <ItemsOutline
          items={orderedItems}
          selectedId={selectedRef.current}
          onSelect={(id) => {
            select(id, true);
          }}
        />
      ) : null}

      {suggestionsOpen ? (
        <SuggestionsPanel
          state={suggestionsState}
          open={suggestionResult?.open ?? []}
          rejected={suggestionResult?.rejected ?? []}
          onFocusMembers={focusSuggestion}
          onAccept={(suggestion: Suggestion) => {
            focusSuggestion(null);
            void edits.acceptSuggestions([suggestion]);
          }}
          onReject={(suggestion: Suggestion) => {
            focusSuggestion(null);
            setDismissed([...(settings.dismissed ?? []), suggestion.id]);
            announce(t('canvas.suggestion.rejected'));
          }}
          onRestore={(suggestion: Suggestion) => {
            setDismissed((settings.dismissed ?? []).filter((id) => id !== suggestion.id));
            announce(t('canvas.suggestion.restored'));
          }}
          onAcceptAll={() => {
            focusSuggestion(null);
            void edits.acceptSuggestions(suggestionResult?.open ?? []);
          }}
          onRejectAll={() => {
            const open = suggestionResult?.open ?? [];
            focusSuggestion(null);
            setDismissed([...new Set([...(settings.dismissed ?? []), ...open.map((x) => x.id)])]);
            announce(t('canvas.suggestion.rejected_all', { count: open.length }));
          }}
        />
      ) : null}

      <Dialog
        open={sectionDelete !== null}
        onOpenChange={(open) => {
          if (!open) answerSectionDelete('cancel');
        }}
      >
        <DialogContent
          className="max-w-md"
          data-testid="canvas-section-delete"
          onCloseAutoFocus={(e) => {
            // Focus goes back to the canvas, so Ctrl+Z works straight after the answer.
            e.preventDefault();
            containerRef.current?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {t('canvas.section.delete_title', { title: sectionDelete?.title ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t('canvas.section.delete_desc', { count: sectionDelete?.count ?? 0 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              data-testid="canvas-section-delete-cancel"
              onClick={() => answerSectionDelete('cancel')}
            >
              {t('action.cancel')}
            </Button>
            <Button
              variant="danger"
              data-testid="canvas-section-delete-cards"
              onClick={() => answerSectionDelete('delete')}
            >
              {t('canvas.section.delete_cards')}
            </Button>
            <Button
              variant="primary"
              autoFocus
              data-testid="canvas-section-delete-keep"
              onClick={() => answerSectionDelete('keep')}
            >
              {t('canvas.section.keep_cards')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {presenting ? (
        <PresentationOverlay
          ref={overlayRef}
          index={presenting.index}
          total={presenting.order.length}
          title={presentationTitle(presenting.order[presenting.index], itemsRef.current)}
          onGo={(index) => showSlide(presenting.order, index)}
          onExit={exitPresentation}
        />
      ) : null}
      <PresentationDialog
        open={presentDialogOpen}
        sections={presentationSections}
        onStart={startPresentation}
        onCreateSection={() => {
          setPresentDialogOpen(false);
          void edits.createItem('section');
        }}
        onClose={() => {
          setPresentDialogOpen(false);
          containerRef.current?.focus({ preventScroll: true });
        }}
      />
      <ExportDialog
        open={exportOpen}
        onClose={() => {
          setExportOpen(false);
          containerRef.current?.focus({ preventScroll: true });
        }}
        getSource={() => ({
          canvasName: canvas.name,
          items: [...itemsRef.current.values()],
          connectors: [...connectorById.current.values()],
          selection: [...selectionIdsRef.current],
          viewRect: visibleWorldRect(
            viewportRef.current,
            sizeRef.current.width,
            sizeRef.current.height,
            0,
          ),
          statuses: statusesRef.current,
        })}
      />

      <ConnectPicker
        open={picker !== null}
        title={
          picker?.kind === 'reroute'
            ? t(picker.end === 'to' ? 'canvas.reroute_end_to' : 'canvas.reroute_start_to')
            : t('canvas.connect_to')
        }
        candidates={orderedItems.filter((i) => {
          if (picker?.kind === 'reroute') {
            const c = connectorById.current.get(picker.connectorId);
            return c ? i.id !== (picker.end === 'to' ? c.fromItemId : c.toItemId) : true;
          }
          return i.id !== selectedRef.current;
        })}
        onClose={() => {
          setPicker(null);
          containerRef.current?.focus({ preventScroll: true });
        }}
        onPick={(toId) => {
          const mode = picker;
          setPicker(null);
          containerRef.current?.focus({ preventScroll: true });
          if (mode?.kind === 'reroute') {
            void edits.reroute(mode.connectorId, mode.end, toId);
          } else {
            const fromId = selectedRef.current;
            if (fromId) void edits.connect(fromId, toId);
          }
        }}
      />

      <p id={helpId} className="sr-only">
        {t('canvas.region_help')}
      </p>
      <div role="status" aria-live="polite" className="sr-only" data-testid="canvas-live">
        {announcement}
      </div>
      {error ? (
        <div
          role="alert"
          className="absolute bottom-3 left-3 z-30 flex items-center gap-2 rounded-md border border-[var(--danger)] bg-[var(--bg-elevated)] px-3 py-2 text-xs shadow-md"
        >
          <span>{error}</span>
          <button type="button" className="underline" onClick={() => setError(null)}>
            {t('canvasSurface.dismiss')}
          </button>
        </div>
      ) : null}
    </section>
  );
}

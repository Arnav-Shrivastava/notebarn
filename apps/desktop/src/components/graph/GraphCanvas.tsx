// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ForceLayout, type GraphEdge, type GraphNode } from '@notebarn/core';
import * as React from 'react';
import { t } from '../../lib/i18n';

export interface GraphCanvasHandle {
  /** Zooms and pans so every node is in view. */
  fit: () => void;
  /** Moves the view to centre a node. */
  centerOn: (nodeId: string) => void;
}

interface GraphCanvasProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** The selected node, drawn with a ring and a label. */
  focusId?: string | null;
  className?: string;
  ariaLabel: string;
  onOpenNode: (node: GraphNode) => void;
  onHoverNode?: (node: GraphNode | null, clientX: number, clientY: number) => void;
}

const TYPE_COLORS: Record<string, string> = {
  page: '#b4372e',
  reference: '#2563eb',
  highlight_card: '#d97706',
};

const EDGE_TYPES = ['link', 'citation', 'quote', 'relation'] as const;

/**
 * Discovery graphs tell their nodes apart by shape and outline, not colour alone: the paper a
 * graph started from is a diamond, a paper of the library a square, every other work a circle.
 */
const SHAPE_CIRCLE = 0;
const SHAPE_SQUARE = 1;
const SHAPE_DIAMOND = 2;
const SHAPE_BY_TYPE: Record<string, number> = {
  discovery_held: SHAPE_SQUARE,
  discovery_seed: SHAPE_DIAMOND,
};
const EDGE_COLORS: Record<string, string> = {
  link: 'rgba(120,120,130,0.45)',
  citation: 'rgba(37,99,235,0.45)',
  quote: 'rgba(217,119,6,0.5)',
  relation: 'rgba(22,163,74,0.5)',
};

const LAYOUT_BUDGET_MS = 7;
/** With reduced motion the layout is worked out in one go, for at most this long. */
const CALM_LAYOUT_BUDGET_MS = 1200;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 12;
const CLICK_MOVE_TOLERANCE_PX = 4;
const MAX_LABELS = 120;
/** After this long without input the cached picture is re-rendered at full sharpness. */
const GESTURE_IDLE_MS = 140;

function hashHue(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash % 360;
}

/** Colour by entity type, with references tinted by their collection. */
export function nodeColor(node: GraphNode): string {
  if (node.nodeType === 'reference' && node.group) {
    return `hsl(${hashHue(node.group)} 62% 46%)`;
  }
  if (node.nodeType === 'canvas_item' && node.group) {
    // Canvas items are coloured by what they are: a card, a paper, a highlight.
    return `hsl(${hashHue(node.group)} 55% 44%)`;
  }
  return TYPE_COLORS[node.nodeType] ?? '#6b7280';
}

function nodeRadius(node: GraphNode): number {
  return 3 + Math.min(Math.sqrt(node.degree) * 1.4, 9);
}

interface View {
  x: number;
  y: number;
  zoom: number;
}

interface SceneCache {
  canvas: HTMLCanvasElement;
  /** The view (in on-screen CSS pixels) the cache was rendered for. */
  view: View;
  width: number;
  height: number;
}

/** Everything the painter needs, rebuilt only when the visible data changes. */
interface SceneData {
  nodes: GraphNode[];
  pairs: Array<[number, number]>;
  /** Edge indices per edge type, so drawing never re-scans every edge for every type. */
  edgesByType: Map<string, number[]>;
  colors: string[];
  radii: Float32Array;
  /** `SHAPE_*` per node; any other node type is a circle. */
  shapes: Uint8Array;
  /** Node indices ordered by connection count, for choosing which labels to show. */
  byDegree: number[];
}

const EMPTY_SCENE: SceneData = {
  nodes: [],
  pairs: [],
  edgesByType: new Map(),
  colors: [],
  radii: new Float32Array(0),
  shapes: new Uint8Array(0),
  byDegree: [],
};

function buildScene(
  nodes: GraphNode[],
  pairs: Array<[number, number]>,
  types: string[],
): SceneData {
  const edgesByType = new Map<string, number[]>();
  for (let e = 0; e < pairs.length; e += 1) {
    const type = types[e] as string;
    const list = edgesByType.get(type);
    if (list) list.push(e);
    else edgesByType.set(type, [e]);
  }
  return {
    nodes,
    pairs,
    edgesByType,
    colors: nodes.map(nodeColor),
    radii: Float32Array.from(nodes.map(nodeRadius)),
    shapes: Uint8Array.from(nodes.map((n) => SHAPE_BY_TYPE[n.nodeType] ?? SHAPE_CIRCLE)),
    byDegree: nodes
      .map((_, i) => i)
      .sort((a, b) => (nodes[b]?.degree ?? 0) - (nodes[a]?.degree ?? 0)),
  };
}

/**
 * Paints edges, nodes and the labels of well-connected nodes. Used both for the live canvas
 * (while the layout moves) and for the cached picture reused during pan and zoom.
 */
function paintScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneData,
  positions: Float32Array,
  view: View,
  width: number,
  height: number,
  dpr: number,
  textColor: string,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.zoom, view.zoom);

  const { zoom } = view;
  const minX = -view.x / zoom;
  const minY = -view.y / zoom;
  const maxX = (width - view.x) / zoom;
  const maxY = (height - view.y) / zoom;
  const margin = 24 / zoom;
  const visible = (i: number) => {
    const x = positions[i * 2] as number;
    const y = positions[i * 2 + 1] as number;
    return x > minX - margin && x < maxX + margin && y > minY - margin && y < maxY + margin;
  };

  ctx.lineWidth = Math.max(0.6 / zoom, 0.35);
  for (const type of EDGE_TYPES) {
    const list = scene.edgesByType.get(type);
    if (!list) continue;
    ctx.beginPath();
    let any = false;
    for (const e of list) {
      const pair = scene.pairs[e] as [number, number];
      if (!visible(pair[0]) && !visible(pair[1])) continue;
      ctx.moveTo(positions[pair[0] * 2] as number, positions[pair[0] * 2 + 1] as number);
      ctx.lineTo(positions[pair[1] * 2] as number, positions[pair[1] * 2 + 1] as number);
      any = true;
    }
    if (any) {
      ctx.strokeStyle = EDGE_COLORS[type] as string;
      ctx.stroke();
    }
  }

  // Nodes grouped by colour so each colour is a single fill.
  const byColor = new Map<string, number[]>();
  for (let i = 0; i < scene.nodes.length; i += 1) {
    if (!visible(i)) continue;
    const color = scene.colors[i] as string;
    const list = byColor.get(color);
    if (list) list.push(i);
    else byColor.set(color, [i]);
  }
  for (const [color, list] of byColor) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const i of list) {
      const r = scene.radii[i] as number;
      const x = positions[i * 2] as number;
      const y = positions[i * 2 + 1] as number;
      const shape = scene.shapes[i];
      if (shape === SHAPE_DIAMOND) {
        const d = r * 1.5;
        ctx.moveTo(x, y - d);
        ctx.lineTo(x + d, y);
        ctx.lineTo(x, y + d);
        ctx.lineTo(x - d, y);
        ctx.closePath();
      } else if (shape === SHAPE_SQUARE || r * zoom < 1.6) {
        ctx.rect(x - r, y - r, r * 2, r * 2);
      } else {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  // A thick outline on the shaped nodes, so the difference never depends on colour.
  ctx.lineWidth = Math.max(2.4 / zoom, 0.9);
  ctx.strokeStyle = textColor;
  ctx.beginPath();
  let outlined = false;
  for (let i = 0; i < scene.nodes.length; i += 1) {
    const shape = scene.shapes[i];
    if (shape === SHAPE_CIRCLE || shape === undefined || !visible(i)) continue;
    const r = scene.radii[i] as number;
    const x = positions[i * 2] as number;
    const y = positions[i * 2 + 1] as number;
    if (shape === SHAPE_DIAMOND) {
      const d = r * 1.5;
      ctx.moveTo(x, y - d);
      ctx.lineTo(x + d, y);
      ctx.lineTo(x, y + d);
      ctx.lineTo(x - d, y);
      ctx.closePath();
    } else {
      ctx.rect(x - r, y - r, r * 2, r * 2);
    }
    outlined = true;
  }
  if (outlined) ctx.stroke();

  if (zoom > 0.9) {
    ctx.font = `${12 / zoom}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    let drawn = 0;
    for (const i of scene.byDegree) {
      if (drawn >= MAX_LABELS) break;
      if (!visible(i)) continue;
      const node = scene.nodes[i] as GraphNode;
      const r = scene.radii[i] as number;
      const label = node.label.length > 40 ? `${node.label.slice(0, 39)}…` : node.label;
      ctx.fillText(
        label,
        (positions[i * 2] as number) + r + 4 / zoom,
        positions[i * 2 + 1] as number,
      );
      drawn += 1;
    }
  }
  ctx.restore();
}

export const GraphCanvas = React.forwardRef<GraphCanvasHandle, GraphCanvasProps>(
  function GraphCanvas(
    { nodes, edges, focusId = null, className, ariaLabel, onOpenNode, onHoverNode },
    ref,
  ) {
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const layoutRef = React.useRef<ForceLayout | null>(null);
    const sceneRef = React.useRef<SceneData>(EMPTY_SCENE);
    const cacheRef = React.useRef<SceneCache | null>(null);
    const viewRef = React.useRef<View>({ x: 0, y: 0, zoom: 1 });
    const sizeRef = React.useRef({ width: 300, height: 200, dpr: 1 });
    const hoverRef = React.useRef<number>(-1);
    const lastInputAt = React.useRef(0);
    const idleTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const frameRef = React.useRef<number | null>(null);
    const framesDrawn = React.useRef(0);
    const knownPositions = React.useRef(new Map<string, [number, number]>());
    const needsFit = React.useRef(true);
    const indexRef = React.useRef(new Map<string, number>());
    const textColor = React.useRef('#111111');
    const pageColor = React.useRef('#ffffff');
    const propsRef = React.useRef({ nodes, focusId, onOpenNode, onHoverNode });
    propsRef.current = { nodes, focusId, onOpenNode, onHoverNode };

    // The frame callback is read through a ref so scheduling and drawing can refer to each other.
    const drawRef = React.useRef<() => void>(() => {});
    const scheduleFrame = React.useCallback(() => {
      if (frameRef.current !== null) return;
      frameRef.current = requestAnimationFrame(() => drawRef.current());
    }, []);

    /** Marks a user gesture; the cached picture is refreshed shortly after it stops. */
    const noteInput = React.useCallback(() => {
      lastInputAt.current = performance.now();
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(scheduleFrame, GESTURE_IDLE_MS + 20);
    }, [scheduleFrame]);

    const fit = React.useCallback(() => {
      const layout = layoutRef.current;
      const { width, height } = sizeRef.current;
      if (!layout || layout.nodeCount === 0) return;
      const b = layout.bounds();
      const pad = 36;
      const w = Math.max(b.maxX - b.minX, 1);
      const h = Math.max(b.maxY - b.minY, 1);
      const zoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Math.min((width - pad * 2) / w, (height - pad * 2) / h)),
      );
      viewRef.current = {
        zoom,
        x: width / 2 - ((b.minX + b.maxX) / 2) * zoom,
        y: height / 2 - ((b.minY + b.maxY) / 2) * zoom,
      };
      cacheRef.current = null;
      scheduleFrame();
    }, [scheduleFrame]);

    const centerOn = React.useCallback(
      (nodeId: string) => {
        const layout = layoutRef.current;
        const index = indexRef.current.get(nodeId);
        if (!layout || index === undefined) return;
        const { width, height } = sizeRef.current;
        const zoom = Math.max(viewRef.current.zoom, 1.4);
        viewRef.current = {
          zoom,
          x: width / 2 - (layout.positions[index * 2] as number) * zoom,
          y: height / 2 - (layout.positions[index * 2 + 1] as number) * zoom,
        };
        cacheRef.current = null;
        scheduleFrame();
      },
      [scheduleFrame],
    );

    React.useImperativeHandle(ref, () => ({ fit, centerOn }), [fit, centerOn]);

    /** Rings and labels for the hovered and selected nodes, drawn live on top of the picture. */
    const paintEmphasis = (ctx: CanvasRenderingContext2D, positions: Float32Array) => {
      const { zoom, x, y } = viewRef.current;
      const { dpr } = sizeRef.current;
      const scene = sceneRef.current;
      const focusIndex = propsRef.current.focusId
        ? (indexRef.current.get(propsRef.current.focusId) ?? -1)
        : -1;
      const marked = [focusIndex, hoverRef.current].filter(
        (i, k, all) => i >= 0 && all.indexOf(i) === k,
      );
      if (marked.length === 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(zoom, zoom);
      ctx.font = `${12 / zoom}px sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2 / zoom;
      ctx.strokeStyle = textColor.current;
      ctx.fillStyle = textColor.current;
      for (const i of marked) {
        const node = scene.nodes[i];
        if (!node) continue;
        const r = scene.radii[i] as number;
        const px = positions[i * 2] as number;
        const py = positions[i * 2 + 1] as number;
        ctx.beginPath();
        ctx.arc(px, py, r + 3 / zoom, 0, Math.PI * 2);
        ctx.stroke();
        const label = node.label.length > 40 ? `${node.label.slice(0, 39)}…` : node.label;
        // The cached picture already drew this label. Paint over it on the page colour before
        // drawing it again, or the two copies, a pixel or two apart, look smeared.
        const lx = px + r + 4 / zoom;
        const pad = 2 / zoom;
        ctx.fillStyle = pageColor.current;
        ctx.fillRect(lx - pad, py - 8 / zoom, ctx.measureText(label).width + pad * 2, 16 / zoom);
        ctx.fillStyle = textColor.current;
        ctx.fillText(label, lx, py);
      }
      ctx.restore();
    };

    const renderCache = (positions: Float32Array) => {
      const { width, height, dpr } = sizeRef.current;
      let cache = cacheRef.current;
      const cw = Math.round(width * 2 * dpr);
      const ch = Math.round(height * 2 * dpr);
      if (!cache || cache.canvas.width !== cw || cache.canvas.height !== ch) {
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        cache = { canvas, view: viewRef.current, width, height };
      }
      const view = viewRef.current;
      const ctx = cache.canvas.getContext('2d');
      if (!ctx) return;
      // The cached picture covers half a screen of extra room on every side for panning.
      paintScene(
        ctx,
        sceneRef.current,
        positions,
        { zoom: view.zoom, x: view.x + width / 2, y: view.y + height / 2 },
        width * 2,
        height * 2,
        dpr,
        textColor.current,
      );
      cache.view = { ...view };
      cache.width = width;
      cache.height = height;
      cacheRef.current = cache;
    };

    const draw = () => {
      frameRef.current = null;
      const canvas = canvasRef.current;
      const layout = layoutRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !layout) return;

      // Advance the layout in small slices so panning stays responsive while it settles.
      if (!layout.settled) {
        layout.run(LAYOUT_BUDGET_MS);
        cacheRef.current = null;
        if (needsFit.current && layout.alpha < 0.6) fit();
        if (layout.settled && needsFit.current) {
          needsFit.current = false;
          fit();
        }
      }

      const { width, height, dpr } = sizeRef.current;
      const positions = layout.positions;
      const view = viewRef.current;
      const settled = layout.settled;

      if (!settled) {
        // The layout is still moving, so the picture changes every frame.
        paintScene(ctx, sceneRef.current, positions, view, width, height, dpr, textColor.current);
      } else {
        const interacting = performance.now() - lastInputAt.current < GESTURE_IDLE_MS;
        const cache = cacheRef.current;
        const stale =
          !cache ||
          (!interacting &&
            (cache.view.zoom !== view.zoom || cache.view.x !== view.x || cache.view.y !== view.y));
        if (stale) renderCache(positions);
        const cached = cacheRef.current;
        if (cached) {
          // Map the cached picture onto the current view; during a gesture this is just one
          // scaled image draw, however many nodes there are.
          const s = view.zoom / cached.view.zoom;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(
            cached.canvas,
            s * (-cached.width / 2) + (view.x - s * cached.view.x),
            s * (-cached.height / 2) + (view.y - s * cached.view.y),
            cached.width * 2 * s,
            cached.height * 2 * s,
          );
        }
      }
      paintEmphasis(ctx, positions);

      framesDrawn.current += 1;
      canvas.dataset.frames = String(framesDrawn.current);
      canvas.dataset.settled = settled ? 'true' : 'false';
      if (!settled) scheduleFrame();
    };

    // Always point the frame callback at the latest draw function.
    React.useEffect(() => {
      drawRef.current = draw;
    });

    // Rebuild the layout whenever the visible nodes or edges change, keeping positions of nodes
    // that were already placed so filtering does not make the picture jump.
    // biome-ignore lint/correctness/useExhaustiveDependencies: rebuilt only when data changes
    React.useEffect(() => {
      const previous = layoutRef.current;
      if (previous) {
        const old = new Map<string, [number, number]>();
        for (const [id, i] of indexRef.current) {
          old.set(id, [
            previous.positions[i * 2] as number,
            previous.positions[i * 2 + 1] as number,
          ]);
        }
        knownPositions.current = old;
      }

      const index = new Map<string, number>();
      for (let i = 0; i < nodes.length; i += 1) index.set((nodes[i] as GraphNode).id, i);
      indexRef.current = index;
      const pairs: Array<[number, number]> = [];
      const types: string[] = [];
      for (const edge of edges) {
        const a = index.get(edge.source);
        const b = index.get(edge.target);
        if (a === undefined || b === undefined) continue;
        pairs.push([a, b]);
        types.push(edge.edgeType);
      }

      const layout = new ForceLayout(nodes.length, pairs);
      let reused = 0;
      for (let i = 0; i < nodes.length; i += 1) {
        const at = knownPositions.current.get((nodes[i] as GraphNode).id);
        if (at) {
          layout.positions[i * 2] = at[0];
          layout.positions[i * 2 + 1] = at[1];
          reused += 1;
        }
      }
      layout.alpha = reused > nodes.length / 2 ? 0.25 : 1;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        // No animated layout: place everything now and draw the result once.
        layout.run(CALM_LAYOUT_BUDGET_MS);
        layout.alpha = 0;
      }
      layoutRef.current = layout;
      sceneRef.current = buildScene(nodes, pairs, types);
      cacheRef.current = null;
      needsFit.current = reused <= nodes.length / 2;
      hoverRef.current = -1;
      scheduleFrame();
    }, [nodes, edges]);

    // Keep the canvas matched to its box, the device pixel ratio and the current text colour.
    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const readTextColor = () => {
        textColor.current = getComputedStyle(canvas).color || '#111111';
        pageColor.current =
          getComputedStyle(document.documentElement).getPropertyValue('--bg-page').trim() ||
          '#ffffff';
        cacheRef.current = null;
        scheduleFrame();
      };
      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        sizeRef.current = { width: rect.width, height: rect.height, dpr };
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
        cacheRef.current = null;
        if (needsFit.current) fit();
        scheduleFrame();
      };
      readTextColor();
      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(canvas);
      const themeObserver = new MutationObserver(readTextColor);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
      return () => {
        observer.disconnect();
        themeObserver.disconnect();
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
        if (idleTimer.current) clearTimeout(idleTimer.current);
      };
    }, [fit, scheduleFrame]);

    // Focus changes only need the live ring redrawn, not the whole picture.
    // biome-ignore lint/correctness/useExhaustiveDependencies: focusId drives a redraw
    React.useEffect(() => {
      scheduleFrame();
    }, [focusId, scheduleFrame]);

    const toWorld = (clientX: number, clientY: number): [number, number] => {
      const rect = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect();
      const { x, y, zoom } = viewRef.current;
      return [(clientX - rect.left - x) / zoom, (clientY - rect.top - y) / zoom];
    };

    const nodeAt = (clientX: number, clientY: number): number => {
      const layout = layoutRef.current;
      if (!layout) return -1;
      const [wx, wy] = toWorld(clientX, clientY);
      const { zoom } = viewRef.current;
      const radii = sceneRef.current.radii;
      let best = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < layout.nodeCount; i += 1) {
        const dx = (layout.positions[i * 2] as number) - wx;
        const dy = (layout.positions[i * 2 + 1] as number) - wy;
        const reach = (radii[i] as number) + 3 / zoom;
        const d = dx * dx + dy * dy;
        if (d <= reach * reach && d < bestDist) {
          best = i;
          bestDist = d;
        }
      }
      return best;
    };

    const drag = React.useRef<
      | {
          kind: 'pan';
          startX: number;
          startY: number;
          viewX: number;
          viewY: number;
          moved: boolean;
        }
      | { kind: 'node'; index: number; startX: number; startY: number; moved: boolean }
      | null
    >(null);

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Capture is a convenience; dragging still works without it.
      }
      e.currentTarget.focus();
      const hit = nodeAt(e.clientX, e.clientY);
      if (hit >= 0) {
        drag.current = {
          kind: 'node',
          index: hit,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
      } else {
        const { x, y } = viewRef.current;
        drag.current = {
          kind: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          viewX: x,
          viewY: y,
          moved: false,
        };
      }
    };

    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const state = drag.current;
      if (state) {
        const dx = e.clientX - state.startX;
        const dy = e.clientY - state.startY;
        if (Math.hypot(dx, dy) > CLICK_MOVE_TOLERANCE_PX) state.moved = true;
        if (state.kind === 'pan') {
          viewRef.current = { ...viewRef.current, x: state.viewX + dx, y: state.viewY + dy };
          noteInput();
          scheduleFrame();
        } else if (state.moved) {
          const layout = layoutRef.current;
          if (layout) {
            const [wx, wy] = toWorld(e.clientX, e.clientY);
            layout.pin(state.index, wx, wy);
            layout.reheat(0.3);
            cacheRef.current = null;
            scheduleFrame();
          }
        }
        return;
      }
      const hit = nodeAt(e.clientX, e.clientY);
      if (hit !== hoverRef.current) {
        hoverRef.current = hit;
        propsRef.current.onHoverNode?.(
          hit >= 0 ? (propsRef.current.nodes[hit] ?? null) : null,
          e.clientX,
          e.clientY,
        );
        scheduleFrame();
      }
    };

    const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const state = drag.current;
      drag.current = null;
      if (!state) return;
      if (state.kind === 'node') {
        layoutRef.current?.unpin(state.index);
        if (!state.moved) {
          const node = propsRef.current.nodes[state.index];
          if (node) propsRef.current.onOpenNode(node);
        }
      }
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Nothing was captured.
      }
    };

    const onPointerLeave = () => {
      if (hoverRef.current !== -1) {
        hoverRef.current = -1;
        propsRef.current.onHoverNode?.(null, 0, 0);
        scheduleFrame();
      }
    };

    const zoomAt = React.useCallback(
      (clientX: number, clientY: number, factor: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const { x, y, zoom } = viewRef.current;
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
        const px = clientX - rect.left;
        const py = clientY - rect.top;
        viewRef.current = {
          zoom: nextZoom,
          x: px - ((px - x) / zoom) * nextZoom,
          y: py - ((py - y) / zoom) * nextZoom,
        };
        noteInput();
        scheduleFrame();
      },
      [scheduleFrame, noteInput],
    );

    // Wheel handlers must be non-passive to stop the page from scrolling while zooming.
    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
      };
      canvas.addEventListener('wheel', onWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onWheel);
    }, [zoomAt]);

    const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      const step = 60;
      const rect = e.currentTarget.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      switch (e.key) {
        case 'ArrowLeft':
          viewRef.current = { ...viewRef.current, x: viewRef.current.x + step };
          break;
        case 'ArrowRight':
          viewRef.current = { ...viewRef.current, x: viewRef.current.x - step };
          break;
        case 'ArrowUp':
          viewRef.current = { ...viewRef.current, y: viewRef.current.y + step };
          break;
        case 'ArrowDown':
          viewRef.current = { ...viewRef.current, y: viewRef.current.y - step };
          break;
        case '+':
        case '=':
          zoomAt(cx, cy, 1.25);
          return;
        case '-':
          zoomAt(cx, cy, 0.8);
          return;
        case '0':
          fit();
          return;
        default:
          return;
      }
      e.preventDefault();
      noteInput();
      scheduleFrame();
    };

    return (
      <canvas
        ref={canvasRef}
        data-testid="graph-canvas"
        data-node-count={nodes.length}
        data-edge-count={edges.length}
        aria-label={t('graphCanvas.nodes_arrow_keys_pan_plus_and', {
          ariaLabel,
          count: nodes.length,
        })}
        tabIndex={0}
        className={`block touch-none text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${className ?? ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
      />
    );
  },
);

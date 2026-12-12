// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import {
  ArrowUpRight,
  Circle,
  Eraser,
  PenLine,
  Square,
  Type as TypeIcon,
  Undo2,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

export type Shape =
  | { kind: 'pen'; points: Array<[number, number]>; color: string }
  | {
      kind: 'rect' | 'ellipse' | 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    }
  | { kind: 'text'; x: number; y: number; text: string; color: string };

type Tool = Shape['kind'];

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 360;
const COLORS = [
  { id: 'currentColor', label: t('drawingBlock.ink') },
  { id: 'var(--accent, #b4372e)', label: t('drawingBlock.accent') },
  { id: '#2563eb', label: t('drawingBlock.blue') },
  { id: '#15803d', label: t('drawingBlock.green') },
];

const TOOLS: Array<{ id: Tool; label: string; icon: React.ReactNode }> = [
  {
    id: 'pen',
    label: t('drawingBlock.pen'),
    icon: <PenLine className="h-3.5 w-3.5" aria-hidden />,
  },
  {
    id: 'rect',
    label: t('drawingBlock.rectangle'),
    icon: <Square className="h-3.5 w-3.5" aria-hidden />,
  },
  {
    id: 'ellipse',
    label: t('drawingBlock.circle'),
    icon: <Circle className="h-3.5 w-3.5" aria-hidden />,
  },
  {
    id: 'arrow',
    label: t('drawingBlock.arrow'),
    icon: <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />,
  },
  {
    id: 'text',
    label: t('drawingBlock.text'),
    icon: <TypeIcon className="h-3.5 w-3.5" aria-hidden />,
  },
];

/** Reads saved drawing data defensively; malformed data renders as an empty canvas. */
export function parseShapes(raw: unknown): Shape[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Shape[]) : [];
  } catch {
    return [];
  }
}

function ShapeView({ shape }: { shape: Shape }) {
  if (shape.kind === 'text') {
    return (
      <text x={shape.x} y={shape.y} fill={shape.color} fontSize={18} fontFamily="inherit">
        {shape.text}
      </text>
    );
  }
  const common = {
    stroke: shape.color,
    strokeWidth: 2.5,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  if (shape.kind === 'pen') {
    const d = shape.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
    return <path d={d} {...common} />;
  }
  if (shape.kind === 'rect') {
    return (
      <rect
        x={Math.min(shape.x1, shape.x2)}
        y={Math.min(shape.y1, shape.y2)}
        width={Math.abs(shape.x2 - shape.x1)}
        height={Math.abs(shape.y2 - shape.y1)}
        rx={3}
        {...common}
      />
    );
  }
  if (shape.kind === 'ellipse') {
    return (
      <ellipse
        cx={(shape.x1 + shape.x2) / 2}
        cy={(shape.y1 + shape.y2) / 2}
        rx={Math.abs(shape.x2 - shape.x1) / 2}
        ry={Math.abs(shape.y2 - shape.y1) / 2}
        {...common}
      />
    );
  }
  if (shape.kind === 'arrow') {
    const angle = Math.atan2(shape.y2 - shape.y1, shape.x2 - shape.x1);
    const head = 12;
    const left = [
      shape.x2 - head * Math.cos(angle - Math.PI / 7),
      shape.y2 - head * Math.sin(angle - Math.PI / 7),
    ];
    const right = [
      shape.x2 - head * Math.cos(angle + Math.PI / 7),
      shape.y2 - head * Math.sin(angle + Math.PI / 7),
    ];
    return (
      <path
        d={`M${shape.x1} ${shape.y1} L${shape.x2} ${shape.y2} M${left[0]} ${left[1]} L${shape.x2} ${shape.y2} L${right[0]} ${right[1]}`}
        {...common}
      />
    );
  }
  return null;
}

function DrawingView({ node, editor, updateAttributes }: NodeViewProps) {
  const shapes = React.useMemo(() => parseShapes(node.attrs.data), [node.attrs.data]);
  const [tool, setTool] = React.useState<Tool>('pen');
  const [color, setColor] = React.useState(COLORS[0]?.id ?? 'currentColor');
  const [draft, setDraft] = React.useState<Shape | null>(null);
  const [textDraft, setTextDraft] = React.useState<{ x: number; y: number; value: string } | null>(
    null,
  );
  const svgRef = React.useRef<SVGSVGElement>(null);
  const editable = editor.isEditable;

  const commit = (next: Shape[]) => updateAttributes({ data: JSON.stringify(next) });

  const toPoint = (e: React.PointerEvent): [number, number] => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return [0, 0];
    return [
      Math.round(((e.clientX - rect.left) / rect.width) * VIEW_WIDTH),
      Math.round(((e.clientY - rect.top) / rect.height) * VIEW_HEIGHT),
    ];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editable) return;
    const [x, y] = toPoint(e);
    if (tool === 'text') {
      setTextDraft({ x, y, value: '' });
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDraft(
      tool === 'pen'
        ? { kind: 'pen', points: [[x, y]], color }
        : { kind: tool, x1: x, y1: y, x2: x, y2: y, color },
    );
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!draft) return;
    const [x, y] = toPoint(e);
    if (draft.kind === 'pen') setDraft({ ...draft, points: [...draft.points, [x, y]] });
    else if (draft.kind !== 'text') setDraft({ ...draft, x2: x, y2: y });
  };

  const onPointerUp = () => {
    if (!draft) return;
    const tooSmall =
      draft.kind === 'pen'
        ? draft.points.length < 2
        : draft.kind !== 'text' &&
          Math.abs(draft.x2 - draft.x1) < 3 &&
          Math.abs(draft.y2 - draft.y1) < 3;
    if (!tooSmall) commit([...shapes, draft]);
    setDraft(null);
  };

  // Keyboard users add a default-sized shape in the middle of the canvas with Enter.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!editable || e.key !== 'Enter') return;
    e.preventDefault();
    const cx = VIEW_WIDTH / 2;
    const cy = VIEW_HEIGHT / 2;
    if (tool === 'text') {
      setTextDraft({ x: cx, y: cy, value: '' });
    } else if (tool === 'pen') {
      commit([
        ...shapes,
        {
          kind: 'pen',
          points: [
            [cx - 60, cy],
            [cx, cy - 40],
            [cx + 60, cy],
          ],
          color,
        },
      ]);
    } else {
      commit([
        ...shapes,
        { kind: tool, x1: cx - 70, y1: cy - 40, x2: cx + 70, y2: cy + 40, color },
      ]);
    }
  };

  const commitText = () => {
    if (textDraft?.value.trim()) {
      commit([
        ...shapes,
        { kind: 'text', x: textDraft.x, y: textDraft.y, text: textDraft.value.trim(), color },
      ]);
    }
    setTextDraft(null);
  };

  return (
    <NodeViewWrapper
      data-testid="drawing-block"
      className="drawing-block my-3 rounded-md border border-border bg-surface/40 p-2"
    >
      <div contentEditable={false}>
        {editable && (
          <div
            role="toolbar"
            aria-label={t('drawingBlock.drawing_tools')}
            className="mb-2 flex flex-wrap items-center gap-1 text-xs"
          >
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`drawing-tool-${t.id}`}
                aria-pressed={tool === t.id}
                onClick={() => setTool(t.id)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                  tool === t.id
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border text-text-secondary hover:bg-hover'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-border" aria-hidden />
            {COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={t('drawingBlock.color', { label: c.label })}
                aria-pressed={color === c.id}
                onClick={() => setColor(c.id)}
                className={`h-5 w-5 rounded-full border ${
                  color === c.id ? 'ring-2 ring-accent ring-offset-1' : 'border-border'
                }`}
                style={{
                  background: c.id === 'currentColor' ? 'var(--text-primary, #111)' : c.id,
                }}
              />
            ))}
            <span className="ml-auto flex gap-1">
              <button
                type="button"
                data-testid="drawing-undo"
                onClick={() => commit(shapes.slice(0, -1))}
                disabled={shapes.length === 0}
                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-text-secondary hover:bg-hover disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden /> {t('drawingBlock.undo')}
              </button>
              <button
                type="button"
                data-testid="drawing-clear"
                onClick={() => commit([])}
                disabled={shapes.length === 0}
                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-text-secondary hover:bg-hover disabled:opacity-50"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden /> {t('drawingBlock.clear')}
              </button>
            </span>
          </div>
        )}
        <div className="relative">
          <svg
            ref={svgRef}
            data-testid="drawing-canvas"
            data-shape-count={shapes.length}
            role="img"
            aria-label={t('drawing.label', { count: shapes.length, tool })}
            tabIndex={editable ? 0 : -1}
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            className="block h-auto w-full touch-none rounded bg-page text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            style={{ cursor: editable ? 'crosshair' : 'default' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onKeyDown={onKeyDown}
          >
            {shapes.map((shape, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: shapes have no ids and are append-only
              <ShapeView key={i} shape={shape} />
            ))}
            {draft && <ShapeView shape={draft} />}
          </svg>
          {textDraft && (
            <input
              // biome-ignore lint/a11y/noAutofocus: the text tool opens an input at the clicked point
              autoFocus
              aria-label={t('drawingBlock.text_to_add_to_the_drawing')}
              data-testid="drawing-text-input"
              value={textDraft.value}
              onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitText();
                } else if (e.key === 'Escape') {
                  setTextDraft(null);
                }
              }}
              className="absolute rounded border border-accent bg-page px-1 text-sm"
              style={{
                left: `${(textDraft.x / VIEW_WIDTH) * 100}%`,
                top: `${(textDraft.y / VIEW_HEIGHT) * 100}%`,
              }}
            />
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const DrawingBlock = Node.create({
  name: 'drawingBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      data: {
        default: '[]',
        parseHTML: (el) => el.getAttribute('data-shapes') ?? '[]',
        renderHTML: (attrs) => ({ 'data-shapes': attrs.data }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="drawing-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'drawing-block' })];
  },

  renderText() {
    return '[Drawing]';
  },

  addNodeView() {
    return ReactNodeViewRenderer(DrawingView);
  },
});

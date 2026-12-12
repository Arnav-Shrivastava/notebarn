// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Canvas model rules shared by the app and the browser preview. The Rust side
 * (`apps/desktop/src-tauri/src/models/canvas.rs` and `db/canvas.rs`) enforces the same rules;
 * a Rust test reads this file and fails if the lists drift apart.
 */

export const CANVAS_ITEM_TYPES = [
  'card',
  'note',
  'reference',
  'highlight',
  'image',
  'database_view',
  'section',
  'sticky',
  'shape',
  'text',
  'canvas',
] as const;
export type CanvasItemType = (typeof CANVAS_ITEM_TYPES)[number];

export const CANVAS_SOURCE_TYPES = [
  'reference',
  'annotation',
  'page',
  'database',
  'canvas',
  'blob',
] as const;
export type CanvasSourceType = (typeof CANVAS_SOURCE_TYPES)[number];

/** The nine colour names of the `--hl-*` design tokens. */
export const CANVAS_COLORS = [
  'gray',
  'brown',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'red',
] as const;
export type CanvasColor = (typeof CANVAS_COLORS)[number];

export const CANVAS_SHAPES = ['rectangle', 'rounded', 'ellipse', 'diamond'] as const;
export const CANVAS_SECTION_LAYOUTS = ['free', 'grid', 'list', 'mindmap'] as const;
export const CANVAS_TEXT_SIZES = ['small', 'medium', 'large', 'heading'] as const;

export const CONNECTOR_SIDES = ['auto', 'top', 'right', 'bottom', 'left'] as const;
export const CONNECTOR_ROUTES = ['curve', 'straight', 'elbow'] as const;
export const CONNECTOR_ARROWS = ['none', 'arrow', 'dot'] as const;
export const CONNECTOR_LINE_STYLES = ['solid', 'dashed'] as const;
export type ConnectorSide = (typeof CONNECTOR_SIDES)[number];
export type ConnectorRoute = (typeof CONNECTOR_ROUTES)[number];
export type ConnectorArrow = (typeof CONNECTOR_ARROWS)[number];

/** Longest plain-text preview kept for an unmounted card, in characters. */
export const TEXT_PREVIEW_MAX_CHARS = 2000;

/** Whether a linked item's source can be shown. Computed on read, never stored. */
export type CanvasSourceStatus = 'ok' | 'in_trash' | 'missing';

export interface CanvasItemStyle {
  color?: CanvasColor;
  collapsed?: boolean;
  layout?: (typeof CANVAS_SECTION_LAYOUTS)[number];
  shape?: (typeof CANVAS_SHAPES)[number];
  textSize?: (typeof CANVAS_TEXT_SIZES)[number];
}

/** What a card copies from its source so it stays readable when the source is gone. */
export interface CanvasSourceSnapshot {
  title?: string;
  quote?: string;
  authors?: string;
  year?: string;
  citationKey?: string;
  pageNumber?: number;
  color?: string;
  referenceId?: string;
  attachmentId?: string;
  annotationType?: string;
}

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasSettings {
  snap?: boolean;
  grid?: boolean;
  minimap?: boolean;
  minimapSize?: 'small' | 'large';
  /** Ids of layout suggestions the person rejected (`suggestionId`). */
  dismissed?: string[];
  /** Section ids in the order a presentation shows them. */
  presentation?: string[];
}

export class CanvasValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanvasValidationError';
  }
}

function oneOf(value: unknown, allowed: readonly string[], what: string): void {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new CanvasValidationError(
      `'${String(value)}' is not a valid ${what}. Choose one of: ${allowed.join(', ')}.`,
    );
  }
}

export function isCanvasItemType(value: string): value is CanvasItemType {
  return (CANVAS_ITEM_TYPES as readonly string[]).includes(value);
}

export function validateItemType(itemType: string): void {
  if (!isCanvasItemType(itemType)) {
    throw new CanvasValidationError(
      `Unknown canvas item type '${itemType}'. Choose one of: ${CANVAS_ITEM_TYPES.join(', ')}.`,
    );
  }
}

/** The source type an item type must link to, if it links to one. */
export function requiredSourceType(itemType: string): CanvasSourceType | null {
  switch (itemType) {
    case 'note':
      return 'page';
    case 'reference':
      return 'reference';
    case 'highlight':
      return 'annotation';
    case 'image':
      return 'blob';
    case 'database_view':
      return 'database';
    case 'canvas':
      return 'canvas';
    default:
      return null;
  }
}

export function validateSource(
  itemType: string,
  sourceType: string | null | undefined,
  sourceId: string | null | undefined,
): void {
  if (sourceType != null && !(CANVAS_SOURCE_TYPES as readonly string[]).includes(sourceType)) {
    throw new CanvasValidationError(
      `Unknown source type '${sourceType}'. Choose one of: ${CANVAS_SOURCE_TYPES.join(', ')}.`,
    );
  }
  const hasId = typeof sourceId === 'string' && sourceId.trim() !== '';
  if ((sourceType != null) !== hasId) {
    throw new CanvasValidationError('A source needs both a type and an id, or neither.');
  }
  const expected = requiredSourceType(itemType);
  if (expected) {
    if (sourceType !== expected) {
      throw new CanvasValidationError(`A ${itemType} item must link to a ${expected}.`);
    }
    return;
  }
  const allowed = itemType === 'card' && (sourceType == null || sourceType === 'annotation');
  if (!allowed && sourceType != null) {
    throw new CanvasValidationError(`A ${itemType} item cannot link to a source.`);
  }
}

/** `style` is a JSON object whose keys depend on the item type. Unknown keys are refused. */
export function validateStyle(itemType: string, style: string | null | undefined): void {
  if (style == null) return;
  let value: unknown;
  try {
    value = JSON.parse(style);
  } catch {
    throw new CanvasValidationError('The item style is not valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CanvasValidationError('The item style must be a JSON object.');
  }
  for (const [key, v] of Object.entries(value)) {
    if (key === 'color') oneOf(v, CANVAS_COLORS, 'colour');
    else if (itemType === 'section' && key === 'collapsed') {
      if (typeof v !== 'boolean') {
        throw new CanvasValidationError("Style 'collapsed' must be true or false.");
      }
    } else if (itemType === 'section' && key === 'layout')
      oneOf(v, CANVAS_SECTION_LAYOUTS, 'section layout');
    else if (itemType === 'shape' && key === 'shape') oneOf(v, CANVAS_SHAPES, 'shape');
    else if (itemType === 'text' && key === 'textSize') oneOf(v, CANVAS_TEXT_SIZES, 'text size');
    else {
      throw new CanvasValidationError(`A ${itemType} item has no style setting called '${key}'.`);
    }
  }
}

export function validateGeometry(x: number, y: number, width: number, height: number): void {
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new CanvasValidationError('Item position and size must be numbers.');
  }
  if (width <= 0 || height <= 0) {
    throw new CanvasValidationError('Item width and height must be greater than zero.');
  }
}

export function validateConnector(fields: {
  fromSide: string;
  toSide: string;
  route: string;
  arrowStart: string;
  arrowEnd: string;
  lineStyle: string;
  color: string | null;
}): void {
  oneOf(fields.fromSide, CONNECTOR_SIDES, 'connector side');
  oneOf(fields.toSide, CONNECTOR_SIDES, 'connector side');
  oneOf(fields.route, CONNECTOR_ROUTES, 'connector route');
  oneOf(fields.arrowStart, CONNECTOR_ARROWS, 'arrow end');
  oneOf(fields.arrowEnd, CONNECTOR_ARROWS, 'arrow end');
  oneOf(fields.lineStyle, CONNECTOR_LINE_STYLES, 'line style');
  if (fields.color != null) oneOf(fields.color, CANVAS_COLORS, 'colour');
}

export function validateViewport(raw: string): CanvasViewport {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new CanvasValidationError('The saved view is not valid JSON.');
  }
  const v = value as Partial<CanvasViewport> | null;
  const ok =
    v !== null &&
    typeof v === 'object' &&
    Number.isFinite(v.x) &&
    Number.isFinite(v.y) &&
    Number.isFinite(v.zoom) &&
    (v.zoom as number) > 0;
  if (!ok) {
    throw new CanvasValidationError('The saved view needs numbers for x, y and a zoom above zero.');
  }
  return { x: v.x as number, y: v.y as number, zoom: v.zoom as number };
}

/** The saved viewport, or `null` when none is stored or it cannot be read. */
export function parseViewport(raw: string | null | undefined): CanvasViewport | null {
  if (!raw) return null;
  try {
    return validateViewport(raw);
  } catch {
    return null;
  }
}

export function parseSettings(raw: string | null | undefined): CanvasSettings {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as CanvasSettings) : {};
  } catch {
    return {};
  }
}

export function parseStyle(raw: string | null | undefined): CanvasItemStyle {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as CanvasItemStyle) : {};
  } catch {
    return {};
  }
}

export function parseSnapshot(raw: string | null | undefined): CanvasSourceSnapshot {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as CanvasSourceSnapshot)
      : {};
  } catch {
    return {};
  }
}

export function capPreview(text: string | null | undefined): string | null {
  if (text == null) return null;
  const chars = Array.from(text);
  return chars.length > TEXT_PREVIEW_MAX_CHARS
    ? chars.slice(0, TEXT_PREVIEW_MAX_CHARS).join('')
    : text;
}

/** Compares items the way the canvas stacks them: `order_key`, then `id`. */
export function compareZOrder(
  a: { orderKey: string; id: string },
  b: { orderKey: string; id: string },
): number {
  if (a.orderKey < b.orderKey) return -1;
  if (a.orderKey > b.orderKey) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

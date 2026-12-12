// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from '../../lib/i18n';
export interface NormalizedRect {
  x: number; // 0..1 relative to page viewport width
  y: number; // 0..1 relative to page viewport height
  width: number; // 0..1 relative to page viewport width
  height: number; // 0..1 relative to page viewport height
}

export interface TextAnchor {
  exact: string; // Target highlighted string
  prefix: string; // Preceding context window (up to 32 characters)
  suffix: string; // Following context window (up to 32 characters)
}

export interface InkPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface InkStroke {
  points: InkPoint[];
  color: string;
  width: number;
}

export interface AnnotationPositionData {
  normalizedRects?: NormalizedRect[];
  textAnchor?: TextAnchor;
  boundingRect?: NormalizedRect;
  strokes?: InkStroke[];
  notePosition?: { x: number; y: number };
}

export type AnnotationColor = 'yellow' | 'green' | 'blue' | 'purple' | 'red';

export type AnnotationType = 'highlight' | 'underline' | 'note' | 'area' | 'ink';

export type ReaderTheme = 'default' | 'dark' | 'sepia';

export type ReaderTool = 'select' | 'highlight' | 'underline' | 'note' | 'area' | 'ink';

export interface PdfOutlineItem {
  title: string;
  pageNumber?: number;
  dest?: unknown;
  children?: PdfOutlineItem[];
}

export interface SearchMatch {
  pageNumber: number;
  matchIndex: number;
  snippet: string;
}

export const ANNOTATION_COLORS: Record<
  AnnotationColor,
  { name: string; bg: string; border: string; pdfBg: string; text: string; hex: string }
> = {
  yellow: {
    name: t('types.yellow'),
    bg: 'var(--hl-yellow-bg, #fbf1c7)',
    border: 'var(--hl-yellow-text, #8a6a05)',
    pdfBg: 'rgba(250, 204, 21, 0.38)',
    text: '#8a6a05',
    hex: '#eab308',
  },
  green: {
    name: t('types.green'),
    bg: 'var(--hl-green-bg, #e3f2e8)',
    border: 'var(--hl-green-text, #2f6b47)',
    pdfBg: 'rgba(74, 222, 128, 0.38)',
    text: '#2f6b47',
    hex: '#22c55e',
  },
  blue: {
    name: t('types.blue'),
    bg: 'var(--hl-blue-bg, #e1edf8)',
    border: 'var(--hl-blue-text, #2b5f94)',
    pdfBg: 'rgba(96, 165, 250, 0.38)',
    text: '#2b5f94',
    hex: '#3b82f6',
  },
  purple: {
    name: t('types.purple'),
    bg: 'var(--hl-purple-bg, #ebe5f6)',
    border: 'var(--hl-purple-text, #5f4a8f)',
    pdfBg: 'rgba(192, 132, 252, 0.38)',
    text: '#5f4a8f',
    hex: '#a855f7',
  },
  red: {
    name: t('types.red'),
    bg: 'var(--hl-red-bg, #f9e2df)',
    border: 'var(--hl-red-text, #a33a33)',
    pdfBg: 'rgba(248, 113, 113, 0.38)',
    text: '#a33a33',
    hex: '#ef4444',
  },
};

export function parsePositionData(raw: string | null | undefined): AnnotationPositionData {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

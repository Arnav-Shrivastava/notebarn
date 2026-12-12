// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type CanvasItem, parseSnapshot, parseStyle } from '@notebarn/core';
import { t } from '../../lib/i18n';

/** "Card", "Highlight", … for announcements and the items list. */
export function itemTypeLabel(itemType: string): string {
  const key = `canvas.type.${itemType}`;
  const label = t(key as Parameters<typeof t>[0]);
  return label === key ? itemType : label;
}

/** A short title for an item: its source's title, its own text, or "Untitled". */
export function itemTitle(item: CanvasItem): string {
  const snap = parseSnapshot(item.sourceSnapshot);
  const own = (item.content ?? item.textPreview ?? '').trim();
  const raw =
    item.itemType === 'highlight'
      ? (snap.quote ?? own)
      : item.itemType === 'section'
        ? own
        : (snap.title ?? own);
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return t('canvas.untitled_item');
  return clean.length > 80 ? `${clean.slice(0, 79)}…` : clean;
}

/** The background of an item from its colour, or the plain surface. */
export function itemBackground(item: CanvasItem): string {
  const color = parseStyle(item.style).color;
  if (color) return `var(--hl-${color}-bg)`;
  if (item.itemType === 'sticky') return 'var(--hl-yellow-bg)';
  return 'var(--bg-elevated)';
}

/** Types whose text is edited in place with the card editor. */
export function isTextItem(itemType: string): boolean {
  return itemType === 'card' || itemType === 'sticky' || itemType === 'text';
}

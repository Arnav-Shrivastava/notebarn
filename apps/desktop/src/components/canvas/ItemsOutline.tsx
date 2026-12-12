// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasItem } from '@notebarn/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { itemTitle, itemTypeLabel } from './presentation';

interface ItemsOutlineProps {
  /** Every item, already in reading order. */
  items: readonly CanvasItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const ROW = 32;

/**
 * Every item as a flat list in reading order (top to bottom, then left to right), for keyboard
 * and screen-reader use. It is a listbox: Up and Down move, Home and End jump, Enter selects
 * the item on the canvas. Rows are virtualised; each says its position out of the total.
 */
export function ItemsOutline({ items, selectedId, onSelect }: ItemsOutlineProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState(() =>
    Math.max(
      0,
      items.findIndex((i) => i.id === selectedId),
    ),
  );
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 8,
  });

  // Follow a selection made on the canvas.
  React.useEffect(() => {
    const index = items.findIndex((i) => i.id === selectedId);
    if (index >= 0) {
      setActive(index);
      virtualizer.scrollToIndex(index, { align: 'auto' });
    }
  }, [selectedId, items, virtualizer]);

  const move = (next: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, next));
    setActive(clamped);
    virtualizer.scrollToIndex(clamped, { align: 'auto' });
  };

  const activeItem = items[active];
  return (
    <aside
      aria-label={t('canvas.outline_title')}
      data-chrome
      data-testid="canvas-outline"
      className="absolute right-3 top-14 z-20 flex max-h-[60%] w-72 flex-col rounded-md border border-border bg-[var(--bg-elevated)] shadow-md"
    >
      <h2 className="border-b border-border px-3 py-2 text-xs font-semibold text-text-primary">
        {t('canvas.outline_title')} ({items.length.toLocaleString()})
      </h2>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-xs text-text-secondary">{t('canvas.outline_empty')}</p>
      ) : (
        <div
          ref={scrollRef}
          role="listbox"
          tabIndex={0}
          aria-label={t('canvas.outline_help')}
          aria-activedescendant={activeItem ? `outline-${activeItem.id}` : undefined}
          data-testid="canvas-outline-list"
          className="min-h-0 flex-1 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') move(active + 1);
            else if (e.key === 'ArrowUp') move(active - 1);
            else if (e.key === 'Home') move(0);
            else if (e.key === 'End') move(items.length - 1);
            else if (e.key === 'PageDown') move(active + 10);
            else if (e.key === 'PageUp') move(active - 10);
            else if (e.key === 'Enter' || e.key === ' ') {
              if (activeItem) onSelect(activeItem.id);
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((row) => {
              const item = items[row.index] as CanvasItem;
              const isActive = row.index === active;
              const isSelected = item.id === selectedId;
              return (
                <div
                  key={item.id}
                  id={`outline-${item.id}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  aria-setsize={items.length}
                  aria-posinset={row.index + 1}
                  data-testid="canvas-outline-item"
                  onClick={() => {
                    setActive(row.index);
                    onSelect(item.id);
                  }}
                  onKeyDown={() => undefined}
                  className={`absolute left-0 right-0 flex cursor-pointer items-center gap-2 truncate px-3 text-xs ${
                    isActive ? 'bg-[var(--bg-hover)]' : ''
                  } ${isSelected ? 'font-semibold text-accent' : 'text-text-primary'}`}
                  style={{ top: row.start, height: ROW }}
                >
                  <span className="shrink-0 text-text-secondary">
                    {itemTypeLabel(item.itemType)}
                  </span>
                  <span className="truncate">{itemTitle(item)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasItem } from '@notebarn/core';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { itemTitle, itemTypeLabel } from './presentation';

/** Most matches listed at once; the search narrows the rest. */
const MAX_LISTED = 50;

interface ConnectPickerProps {
  open: boolean;
  /** "Connect to" to draw a connector, or the sentence for moving one end of one. */
  title: string;
  /** Every item the connector could end at (not the item it starts from). */
  candidates: readonly CanvasItem[];
  onPick: (itemId: string) => void;
  onClose: () => void;
}

/**
 * "Connect to…": a searchable list of the items on the canvas. The keyboard and screen-reader
 * way to draw a connector, because dragging from an edge handle is a pointer gesture.
 */
export function ConnectPicker({ open, title, candidates, onPick, onClose }: ConnectPickerProps) {
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listId = React.useId();

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = candidates.map((item) => ({
      item,
      title: itemTitle(item),
      type: itemTypeLabel(item.itemType),
    }));
    const found = q ? rows.filter((r) => `${r.title} ${r.type}`.toLowerCase().includes(q)) : rows;
    return found.slice(0, MAX_LISTED);
  }, [candidates, query]);

  const choose = (index: number) => {
    const row = matches[index];
    if (row) onPick(row.item.id);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md" data-testid="canvas-connect-picker">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('canvas.connect_to_desc')}</DialogDescription>
        </DialogHeader>
        <input
          type="text"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
          aria-label={t('canvas.connect_search')}
          placeholder={t('canvas.connect_search')}
          value={query}
          className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(matches.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(active);
            }
          }}
        />
        {matches.length === 0 ? (
          <p className="py-4 text-center text-sm text-text-secondary">
            {t('canvas.connect_empty')}
          </p>
        ) : (
          <div id={listId} role="listbox" aria-label={title} className="max-h-64 overflow-y-auto">
            {matches.map((row, i) => (
              <div
                key={row.item.id}
                tabIndex={-1}
                id={`${listId}-${i}`}
                onClick={() => choose(i)}
                onKeyDown={() => undefined}
                role="option"
                aria-selected={i === active}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm ${
                  i === active
                    ? 'bg-[var(--bg-selected)] text-accent'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate">{row.title}</span>
                <span className="shrink-0 text-xs text-text-secondary">{row.type}</span>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

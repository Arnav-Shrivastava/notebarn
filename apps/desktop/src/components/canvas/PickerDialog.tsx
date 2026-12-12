// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@notebarn/ui';
import * as React from 'react';

/** One thing to choose: its label, an optional kind shown at the right, and an id. */
export interface PickerOption {
  id: string;
  label: string;
  detail?: string;
}

interface PickerDialogProps {
  open: boolean;
  title: string;
  description: string;
  searchLabel: string;
  emptyText: string;
  options: readonly PickerOption[];
  onPick: (option: PickerOption) => void;
  onClose: () => void;
  testId?: string;
}

/**
 * A searchable list in a dialog, driven from the keyboard: type to filter, arrow keys move, Enter
 * chooses. "Open beside" and "Add to canvas" use it, so both work without a mouse.
 */
export function PickerDialog({
  open,
  title,
  description,
  searchLabel,
  emptyText,
  options,
  onPick,
  onClose,
  testId,
}: PickerDialogProps) {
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
    return (
      q ? options.filter((o) => `${o.label} ${o.detail ?? ''}`.toLowerCase().includes(q)) : options
    ).slice(0, 60);
  }, [options, query]);

  const choose = (index: number) => {
    const option = matches[index];
    if (option) onPick(option);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md" data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <input
          type="text"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
          aria-label={searchLabel}
          placeholder={searchLabel}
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
          <p className="py-4 text-center text-sm text-text-secondary">{emptyText}</p>
        ) : (
          <div id={listId} role="listbox" aria-label={title} className="max-h-64 overflow-y-auto">
            {matches.map((option, i) => (
              <div
                key={option.id}
                id={`${listId}-${i}`}
                tabIndex={-1}
                role="option"
                aria-selected={i === active}
                onClick={() => choose(i)}
                onKeyDown={() => undefined}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm ${
                  i === active
                    ? 'bg-[var(--bg-selected)] text-accent'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {option.detail ? (
                  <span className="shrink-0 text-xs text-text-secondary">{option.detail}</span>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

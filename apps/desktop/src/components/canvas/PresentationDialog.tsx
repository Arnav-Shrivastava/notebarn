// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import { ArrowDown, ArrowUp } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { BUTTON } from './CanvasTools';

export interface PresentationSection {
  id: string;
  title: string;
}

interface PresentationDialogProps {
  open: boolean;
  /** The sections in the order they would be shown. */
  sections: readonly PresentationSection[];
  onStart: (orderedIds: string[]) => void;
  onCreateSection: () => void;
  onClose: () => void;
}

/**
 * Before a presentation: the slides (the canvas's sections) in order, with buttons to move each one
 * up or down, and Start. A canvas with no sections says so and offers to make one.
 */
export function PresentationDialog({
  open,
  sections,
  onStart,
  onCreateSection,
  onClose,
}: PresentationDialogProps) {
  const [order, setOrder] = React.useState<PresentationSection[]>([...sections]);
  const [moved, setMoved] = React.useState('');
  React.useEffect(() => {
    if (open) {
      setOrder([...sections]);
      setMoved('');
    }
  }, [open, sections]);
  const move = (index: number, by: number) => {
    const to = index + by;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item as PresentationSection);
    setOrder(next);
    setMoved(t('canvas.present.moved', { title: (item as PresentationSection).title, n: to + 1 }));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md" data-testid="presentation-dialog">
        <DialogHeader>
          <DialogTitle>{t('canvas.present.title')}</DialogTitle>
          <DialogDescription>
            {order.length === 0 ? t('canvas.present.no_sections') : t('canvas.present.desc')}
          </DialogDescription>
        </DialogHeader>
        {order.length > 0 ? (
          <ol
            className="space-y-1"
            aria-label={t('canvas.present.order')}
            data-testid="presentation-order"
          >
            {order.map((s, i) => (
              <li
                key={s.id}
                className="flex items-center gap-1 rounded border border-border px-2 py-1 text-sm"
              >
                <span className="w-6 text-text-secondary">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={t('canvas.present.move_up', { title: s.title })}
                  disabled={i === 0}
                  data-testid="presentation-move-up"
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={t('canvas.present.move_down', { title: s.title })}
                  disabled={i === order.length - 1}
                  data-testid="presentation-move-down"
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        <div aria-live="polite" className="sr-only">
          {moved}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          {order.length === 0 ? (
            <Button
              variant="primary"
              autoFocus
              data-testid="presentation-add-section"
              onClick={onCreateSection}
            >
              {t('canvas.present.add_section')}
            </Button>
          ) : (
            <Button
              variant="primary"
              autoFocus
              data-testid="presentation-start"
              onClick={() => onStart(order.map((s) => s.id))}
            >
              {t('canvas.present.start')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { BUTTON } from './CanvasTools';

interface PresentationOverlayProps {
  index: number;
  total: number;
  title: string;
  onGo: (index: number) => void;
  onExit: () => void;
}

/**
 * The controls of a presentation: a progress bar, the slide counter and title, previous and next
 * buttons, edge zones that click through to the next or previous slide, and the keys: arrows,
 * Space, Page Up and Page Down, Home, End and Escape. It covers the canvas, so nothing under it can
 * be edited. Focus moves into it when it opens (the caller focuses `ref`).
 */
export const PresentationOverlay = React.forwardRef<HTMLDivElement, PresentationOverlayProps>(
  function PresentationOverlay({ index, total, title, onGo, onExit }, ref) {
    const last = total - 1;
    const go = (to: number) => onGo(Math.max(0, Math.min(last, to)));
    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Buttons keep their own Enter and Space.
      const onButton = (e.target as HTMLElement).tagName === 'BUTTON';
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
          go(index + 1);
          break;
        case ' ':
          if (onButton) return;
          go(index + 1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          go(index - 1);
          break;
        case 'Home':
          go(0);
          break;
        case 'End':
          go(last);
          break;
        case 'Escape':
          onExit();
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    return (
      <div
        ref={ref}
        role="region"
        aria-label={t('canvas.present.region')}
        tabIndex={-1}
        data-testid="canvas-presentation"
        className="absolute inset-0 z-40 outline-none"
        onKeyDown={onKeyDown}
      >
        <div
          role="progressbar"
          aria-label={t('canvas.present.progress')}
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={index + 1}
          aria-valuetext={t('canvas.present.counter', { n: index + 1, total })}
          data-testid="presentation-progress"
          className="absolute left-0 top-0 h-1 w-full bg-[var(--border)]"
        >
          <div
            className="h-full bg-[var(--accent)]"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="presentation-edge-prev"
          className="absolute bottom-16 left-0 top-4 w-[12%] cursor-w-resize bg-transparent"
          onClick={() => go(index - 1)}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="presentation-edge-next"
          className="absolute bottom-16 right-0 top-4 w-[12%] cursor-e-resize bg-transparent"
          onClick={() => go(index + 1)}
        />
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border bg-[var(--bg-elevated)] p-0.5 shadow-md">
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvas.present.prev')}
            disabled={index === 0}
            data-testid="presentation-prev"
            onClick={() => go(index - 1)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span
            className="min-w-40 px-2 text-center text-xs text-text-primary"
            data-testid="presentation-counter"
          >
            {t('canvas.present.counter', { n: index + 1, total })}: {title}
          </span>
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvas.present.next')}
            disabled={index === last}
            data-testid="presentation-next"
            onClick={() => go(index + 1)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={BUTTON}
            aria-label={t('canvas.present.exit')}
            data-testid="presentation-exit"
            onClick={onExit}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  },
);

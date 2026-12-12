// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasContents } from '@notebarn/core';
import { Skeleton } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { type CanvasOpenHandlers, CanvasSurface } from './CanvasSurface';

interface CanvasViewProps extends CanvasOpenHandlers {
  canvasId: string;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; contents: CanvasContents }
  | { kind: 'gone' }
  | { kind: 'failed' };

/** One canvas in a tab. Loads every item and connector in one call. */
export function CanvasView({ canvasId, ...handlers }: CanvasViewProps) {
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' });

  const [version, setVersion] = React.useState(0);

  // A canvas deleted or restored elsewhere (sidebar, Trash) is re-read.
  React.useEffect(() => {
    const reload = () => setVersion((v) => v + 1);
    window.addEventListener('notebarn:canvases-changed', reload);
    return () => window.removeEventListener('notebarn:canvases-changed', reload);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    if (version === 0) setState({ kind: 'loading' });
    ipc
      .listCanvasContents(canvasId)
      .then((contents) => {
        if (cancelled) return;
        setState(contents.canvas.deletedAt ? { kind: 'gone' } : { kind: 'ready', contents });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        // A canvas deleted for good is an expected state, not an error worth logging.
        if (/not found/i.test(message)) {
          setState({ kind: 'gone' });
          return;
        }
        console.error('Failed to open canvas:', err);
        setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [canvasId, version]);

  if (state.kind === 'loading') {
    return (
      <div
        className="flex h-full w-full flex-col gap-3 p-6"
        role="status"
        aria-label={t('canvas.loading')}
        data-testid="canvas-skeleton"
      >
        <Skeleton className="h-6 w-48" />
        <div className="grid flex-1 grid-cols-3 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      </div>
    );
  }
  if (state.kind === 'gone' || state.kind === 'failed') {
    return (
      <div className="flex h-full items-center justify-center p-6" data-testid="canvas-unavailable">
        <p role="alert" className="max-w-sm text-center text-sm text-text-secondary">
          {state.kind === 'gone' ? t('canvas.not_found') : t('canvas.load_failed')}
        </p>
      </div>
    );
  }
  return <CanvasSurface key={state.contents.canvas.id} contents={state.contents} {...handlers} />;
}

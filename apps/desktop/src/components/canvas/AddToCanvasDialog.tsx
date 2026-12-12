// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { toast } from '@notebarn/ui';
import * as React from 'react';
import { requestOpenCanvas, useCanvasDirectory } from '../../lib/canvasDirectory';
import {
  type AddToCanvasRequest,
  addAllHighlightsToCanvas,
  addSourceToCanvas,
} from '../../lib/canvasSources';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { PickerDialog, type PickerOption } from './PickerDialog';

const NEW_CANVAS = '__new__';

/**
 * The non-drag way to put a source on a canvas: "Add to canvas..." in the reader, the library and
 * the page tree open this list. It is a normal dialog, so it works from the keyboard and announces
 * the result (a toast, and a status line a screen reader reads).
 */
export function AddToCanvasDialog({ workspaceId }: { workspaceId: string | undefined }) {
  const canvases = useCanvasDirectory();
  const [request, setRequest] = React.useState<AddToCanvasRequest | null>(null);
  const [status, setStatus] = React.useState('');

  React.useEffect(() => {
    const onRequest = (event: Event) => {
      setRequest((event as CustomEvent<AddToCanvasRequest>).detail ?? null);
    };
    window.addEventListener('notebarn:add-to-canvas', onRequest);
    return () => window.removeEventListener('notebarn:add-to-canvas', onRequest);
  }, []);

  const options = React.useMemo<PickerOption[]>(
    () => [
      { id: NEW_CANVAS, label: t('addcanvas.new') },
      ...canvases.map((c) => ({ id: c.id, label: `${c.icon ?? ''} ${c.name}`.trim() })),
    ],
    [canvases],
  );

  const what = (() => {
    if (!request) return '';
    if (request.kind === 'all-highlights') {
      return t('addcanvas.what_all', { title: request.title });
    }
    return t(`addcanvas.what_${request.what}` as Parameters<typeof t>[0]);
  })();

  const pick = async (option: PickerOption) => {
    const current = request;
    setRequest(null);
    if (!current || !workspaceId) return;
    try {
      let canvas = canvases.find((c) => c.id === option.id);
      if (option.id === NEW_CANVAS) {
        canvas = await ipc.createCanvas({ workspaceId, name: t('canvas.untitled') });
      }
      if (!canvas) return;
      const target = canvas;
      let message: string;
      if (current.kind === 'source') {
        await addSourceToCanvas(target, current.drop);
        message = t('addcanvas.added', { what, name: target.name });
      } else {
        const annotations = await current.load();
        const result = await addAllHighlightsToCanvas(target, {
          title: current.title,
          annotations,
        });
        message =
          result.added === 0
            ? t('addcanvas.none_new', {
                count: annotations.length,
                title: current.title,
                name: target.name,
              })
            : result.skipped > 0
              ? t('addcanvas.added_all_skipped', {
                  added: result.added,
                  title: current.title,
                  name: target.name,
                  skipped: result.skipped,
                })
              : t('addcanvas.added_all', {
                  added: result.added,
                  title: current.title,
                  name: target.name,
                });
      }
      setStatus((prev) => (prev === message ? `${message} ` : message));
      toast({
        title: message,
        action: (
          <button
            type="button"
            onClick={() => requestOpenCanvas(target.id)}
            className="rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-hover transition-colors"
          >
            {t('addcanvas.open')}
          </button>
        ),
      });
    } catch (err) {
      console.error('Failed to add to a canvas:', err);
      const message = t('addcanvas.failed');
      setStatus((prev) => (prev === message ? `${message} ` : message));
      toast({ title: message });
    }
  };

  return (
    <>
      <PickerDialog
        open={request !== null}
        title={t('addcanvas.title')}
        description={t('addcanvas.desc', { what })}
        searchLabel={t('addcanvas.search')}
        emptyText={t('addcanvas.empty')}
        options={options}
        onPick={(o) => void pick(o)}
        onClose={() => setRequest(null)}
        testId="add-to-canvas-dialog"
      />
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="add-to-canvas-live"
      >
        {status}
      </div>
    </>
  );
}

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
import * as React from 'react';
import { t } from '../../lib/i18n';

export interface CanvasFromCollectionOptions {
  includeSubcollections: boolean;
  includeHighlights: boolean;
}

interface CanvasFromCollectionDialogProps {
  /** The collection to build from, or `null` while the dialog is closed. */
  collection: { id: string; name: string } | null;
  busy: boolean;
  onCreate: (collectionId: string, options: CanvasFromCollectionOptions) => void;
  onClose: () => void;
}

/**
 * "Canvas from collection": two options and a button. Nothing is made until Create; the library
 * is only read.
 */
export function CanvasFromCollectionDialog({
  collection,
  busy,
  onCreate,
  onClose,
}: CanvasFromCollectionDialogProps) {
  const [subs, setSubs] = React.useState(false);
  const [highlights, setHighlights] = React.useState(false);
  React.useEffect(() => {
    if (collection) {
      setSubs(false);
      setHighlights(false);
    }
  }, [collection]);
  return (
    <Dialog open={collection !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md" data-testid="canvas-from-collection-dialog">
        <DialogHeader>
          <DialogTitle>
            {t('canvas.from_collection_title', { name: collection?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>{t('canvas.from_collection_desc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              data-testid="from-collection-subs"
              checked={subs}
              onChange={(e) => setSubs(e.target.checked)}
            />
            {t('canvas.from_collection_subs')}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              data-testid="from-collection-highlights"
              checked={highlights}
              onChange={(e) => setHighlights(e.target.checked)}
            />
            {t('canvas.from_collection_highlights')}
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button
            variant="primary"
            autoFocus
            disabled={busy}
            data-testid="from-collection-create"
            onClick={() =>
              collection &&
              onCreate(collection.id, {
                includeSubcollections: subs,
                includeHighlights: highlights,
              })
            }
          >
            {t('canvas.from_collection_create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

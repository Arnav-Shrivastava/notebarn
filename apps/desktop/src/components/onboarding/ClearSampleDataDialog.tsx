// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { SampleDataSummary } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { listText } from '../../lib/listText';

interface ClearSampleDataDialogProps {
  isOpen: boolean;
  workspaceId: string;
  summary: SampleDataSummary;
  onClose: () => void;
  /** Called after the sample data was removed. */
  onCleared: () => void;
}

/** Asks before removing the sample data, and says exactly what will go. */
export function ClearSampleDataDialog({
  isOpen,
  workspaceId,
  summary,
  onClose,
  onCleared,
}: ClearSampleDataDialogProps) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const parts = [
    t('count.papers', { count: summary.references }),
    t('count.pages', { count: summary.pages }),
    t('count.projects_tasks', { count: summary.rows }),
    ...(summary.collections > 0 ? [t('count.collections', { count: summary.collections })] : []),
  ];

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await ipc.clearSampleData(workspaceId);
      onCleared();
      onClose();
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : t('clearSampleDataDialog.could_not_clear_the_sample_data'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md" data-testid="clear-sample-dialog">
        <DialogHeader>
          <DialogTitle>{t('clearSampleDataDialog.clear_sample_data')}</DialogTitle>
          <DialogDescription>{t('sample.removes', { list: listText(parts) })}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-text-secondary">
          {t('clearSampleDataDialog.everything_you_added_yourself_stays_if')}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('clearSampleDataDialog.keep_sample_data')}
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void clear()}>
            {busy
              ? t('clearSampleDataDialog.clearing')
              : t('clearSampleDataDialog.clear_sample_data_2')}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

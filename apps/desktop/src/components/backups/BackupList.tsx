// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackupInfo } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { readableSize } from '../../lib/fileSize';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

const KIND_LABEL = {
  automatic: 'backups.kind_automatic',
  beforeChange: 'backups.kind_before_change',
  beforeRestore: 'backups.kind_before_restore',
} as const;

/** The backups, each with a Restore button that asks once before the app restarts. */
export function BackupList({ backups }: { backups: BackupInfo[] }) {
  const [asking, setAsking] = React.useState<string | null>(null);
  const [restoring, setRestoring] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const restore = async (filename: string) => {
    setRestoring(true);
    setFailed(false);
    try {
      // The app restarts and restores before it opens the library.
      await ipc.restoreFromBackup(filename);
    } catch (error) {
      console.error('Could not start the restore:', error);
      setFailed(true);
      setRestoring(false);
    }
  };

  if (backups.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-text-tertiary">
        {t('backups.empty')}
      </div>
    );
  }

  return (
    <ul className="space-y-2" aria-label={t('backups.title')}>
      {backups.map((backup) => {
        const made = new Date(backup.createdAt).toLocaleString();
        return (
          <li
            key={backup.filename}
            className="rounded-md border border-border p-3 text-xs"
            data-testid="backup-row"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-text-primary">{made}</p>
                <p className="text-[11px] text-text-tertiary">
                  {t(KIND_LABEL[backup.kind])} · {readableSize(backup.sizeBytes)}
                </p>
              </div>
              {asking !== backup.filename && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="text-xs"
                  disabled={restoring}
                  aria-label={t('backups.restore_one', { date: made })}
                  onClick={() => setAsking(backup.filename)}
                >
                  {t('action.restore')}
                </Button>
              )}
            </div>
            {asking === backup.filename && (
              <div className="mt-2 space-y-2 border-t border-border pt-2">
                <p className="text-text-secondary">{t('backups.confirm', { date: made })}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="text-xs"
                    disabled={restoring}
                    onClick={() => void restore(backup.filename)}
                  >
                    {restoring ? t('backups.restarting') : t('backups.confirm_button')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="text-xs"
                    disabled={restoring}
                    onClick={() => setAsking(null)}
                  >
                    {t('action.cancel')}
                  </Button>
                </div>
                {failed && (
                  <p role="alert" className="text-error">
                    {t('backups.restore_failed_to_start')}
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

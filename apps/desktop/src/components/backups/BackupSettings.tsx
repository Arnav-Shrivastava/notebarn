// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackupInfo } from '@notebarn/core';
import { Button, Skeleton, useToast } from '@notebarn/ui';
import * as React from 'react';
import { readableSize } from '../../lib/fileSize';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { BackupList } from './BackupList';

/** Settings, Backups: what was saved, "Back up now" and Restore. */
export function BackupSettings() {
  const { toast } = useToast();
  const [backups, setBackups] = React.useState<BackupInfo[] | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [space, setSpace] = React.useState<number | null>(null);

  const load = React.useCallback(() => {
    ipc
      .backupSpace()
      .then(setSpace)
      .catch((error) => console.error('Could not measure the backups:', error));
    ipc
      .listBackups()
      .then(setBackups)
      .catch((error) => {
        console.error('Could not list the backups:', error);
        setBackups([]);
      });
  }, []);
  React.useEffect(load, [load]);

  const backUp = async () => {
    setSaving(true);
    try {
      await ipc.backupNow();
      toast({ title: t('backups.done') });
      load();
    } catch (error) {
      console.error('Could not back up:', error);
      toast({
        title: t('backups.failed'),
        description: t('backups.failed_help'),
        variant: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-text-primary">{t('backups.title')}</h4>
          <p className="text-xs text-text-tertiary">{t('backups.description')}</p>
        </div>
        <Button
          size="sm"
          className="text-xs shrink-0"
          disabled={saving}
          data-tour="backups-now"
          onClick={() => void backUp()}
        >
          {saving ? t('backups.saving') : t('backups.now')}
        </Button>
      </div>
      {space !== null && backups !== null && backups.length > 0 && (
        <p className="text-xs text-text-secondary" data-testid="backup-space">
          {t('backups.space', { size: readableSize(space) })}
        </p>
      )}
      {backups === null ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <BackupList backups={backups} />
      )}
    </div>
  );
}

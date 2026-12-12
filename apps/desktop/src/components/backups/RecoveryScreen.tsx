// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackupInfo, RecoveryReason } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { BackupList } from './BackupList';

const EXPLANATION = {
  missing: 'recovery.missing',
  cannotOpen: 'recovery.cannot_open',
  newerVersion: 'recovery.newer_version',
} as const;

/** Shown in place of the app when the library could not be opened. */
export function RecoveryScreen({ reason }: { reason: RecoveryReason }) {
  const [backups, setBackups] = React.useState<BackupInfo[]>([]);
  const [asking, setAsking] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    ipc
      .listBackups()
      .then(setBackups)
      .catch((error) => console.error('Could not list the backups:', error));
  }, []);

  const startNew = () => {
    setFailed(false);
    ipc.startNewLibrary().catch((error) => {
      console.error('Could not start a new library:', error);
      setFailed(true);
    });
  };

  return (
    <main className="h-screen overflow-auto bg-page text-text-primary">
      <div className="mx-auto max-w-xl space-y-5 px-6 py-12">
        <h1 className="text-xl font-semibold">{t('recovery.title')}</h1>
        <p className="text-sm text-text-secondary">{t(EXPLANATION[reason])}</p>
        <p className="text-sm text-text-secondary">{t('recovery.nothing_deleted')}</p>
        <BackupList backups={backups} />
        <div className="space-y-2 border-t border-border pt-4 text-xs">
          {asking ? (
            <>
              <p className="text-text-secondary">{t('recovery.new_confirm')}</p>
              <div className="flex gap-2">
                <Button size="sm" className="text-xs" onClick={startNew}>
                  {t('recovery.new_button')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="text-xs"
                  onClick={() => setAsking(false)}
                >
                  {t('action.cancel')}
                </Button>
              </div>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              className="text-xs"
              onClick={() => setAsking(true)}
            >
              {t('recovery.new_button')}
            </Button>
          )}
          {failed && (
            <p role="alert" className="text-error">
              {t('recovery.new_failed')}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

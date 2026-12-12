// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { UpdateChannel, UpdateOffer, UpdateSettings, UpdateStatus } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { openExternalLink } from '../../lib/externalLinks';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

/** The editor writes what was typed half a second after it; the app closes to install. */
const SAVE_PAUSE_MS = 1000;

type Result =
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'latest' }
  | { kind: 'offer'; offer: UpdateOffer; confirming: boolean }
  | { kind: 'installing' }
  | { kind: 'failed'; message: string };

function messageOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const suggestion = 'suggestion' in error && error.suggestion ? ` ${error.suggestion}` : '';
    return `${String(error.message)}${suggestion}`;
  }
  return t('updates.failed');
}

/** Settings, About: whether to look for new versions, and what was found. */
export function UpdateSettingsSection() {
  const [status, setStatus] = React.useState<UpdateStatus | null>(null);
  const [result, setResult] = React.useState<Result>({ kind: 'none' });

  React.useEffect(() => {
    ipc
      .getUpdateStatus()
      .then(setStatus)
      .catch((error) => console.error('Could not read the update settings:', error));
  }, []);

  if (!status) return null;
  const { settings } = status;

  const save = async (next: UpdateSettings) => {
    try {
      await ipc.setUpdateSettings(next);
      setStatus({ ...status, settings: next });
      setResult({ kind: 'none' });
    } catch (error) {
      setResult({ kind: 'failed', message: messageOf(error) });
    }
  };

  const check = async () => {
    setResult({ kind: 'checking' });
    try {
      const offer = await ipc.checkForUpdate();
      setResult(offer ? { kind: 'offer', offer, confirming: false } : { kind: 'latest' });
    } catch (error) {
      setResult({ kind: 'failed', message: messageOf(error) });
    }
  };

  const install = async () => {
    setResult({ kind: 'installing' });
    try {
      await new Promise((resolve) => window.setTimeout(resolve, SAVE_PAUSE_MS));
      await ipc.installUpdate();
    } catch (error) {
      setResult({ kind: 'failed', message: messageOf(error) });
    }
  };

  const busy = result.kind === 'checking' || result.kind === 'installing';

  return (
    <section className="space-y-3" aria-labelledby="updates-heading" data-testid="updates">
      <h4 id="updates-heading" className="text-sm font-semibold text-text-primary">
        {t('updates.title')}
      </h4>
      <label className="flex cursor-pointer items-center gap-2 text-xs text-text-primary">
        <input
          type="checkbox"
          checked={settings.checkAutomatically}
          onChange={(e) => void save({ ...settings, checkAutomatically: e.target.checked })}
        />
        {t('updates.check_automatically')}
      </label>
      <p className="text-xs text-text-secondary">{t('updates.what_is_sent')}</p>
      <label className="flex items-center gap-2 text-xs text-text-primary">
        {t('updates.channel')}
        <select
          className="rounded-md border border-border bg-sidebar px-2 py-1 text-xs"
          value={settings.channel}
          onChange={(e) => void save({ ...settings, channel: e.target.value as UpdateChannel })}
        >
          <option value="stable">{t('updates.channel_stable')}</option>
          <option value="beta">{t('updates.channel_beta')}</option>
        </select>
      </label>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="text-xs"
          disabled={!settings.checkAutomatically || busy}
          onClick={() => void check()}
        >
          {t('updates.check_now')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-xs"
          onClick={() => openExternalLink(status.releasesPage)}
        >
          {t('updates.open_release_page')}
        </Button>
      </div>

      <div aria-live="polite" className="space-y-2 text-xs text-text-primary">
        {result.kind === 'checking' && <p>{t('updates.checking')}</p>}
        {result.kind === 'latest' && (
          <p>{t('updates.latest', { version: status.currentVersion })}</p>
        )}
        {result.kind === 'installing' && <p>{t('updates.installing')}</p>}
        {result.kind === 'failed' && <p className="text-[var(--danger)]">{result.message}</p>}
        {result.kind === 'offer' && (
          <>
            <p>{t('updates.available', { version: result.offer.version })}</p>
            {result.offer.mode === 'notifyOnly' ? (
              <p className="text-text-secondary">{t('updates.download_yourself')}</p>
            ) : result.confirming ? (
              <>
                <p className="text-text-secondary">{t('updates.confirm_body')}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" onClick={() => void install()}>
                    {t('updates.confirm_install')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setResult({ ...result, confirming: false })}
                  >
                    {t('updates.not_now')}
                  </Button>
                </div>
              </>
            ) : (
              <Button
                size="sm"
                variant="primary"
                onClick={() => setResult({ ...result, confirming: true })}
              >
                {t('updates.install')}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

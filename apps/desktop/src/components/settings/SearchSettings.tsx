// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BackgroundJob, SearchIndexStatus } from '@notebarn/core';
import { Button, Switch } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

/** How often the page asks how far the work has got while something is running. */
const POLL_MS = 2000;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null;

/**
 * Settings, Search: whether search by meaning works, what the background worker is doing, a button
 * to pause it and a button to rebuild the index. Everything here is local; nothing is sent.
 */
export function SearchSettings({ workspaceId }: { workspaceId: string }) {
  const [status, setStatus] = React.useState<SearchIndexStatus | null>(null);
  const [rebuilding, setRebuilding] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setStatus(await ipc.getSearchIndexStatus());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const busy = Boolean(status && (status.worker.queued > 0 || status.worker.running > 0));
  const checking = Boolean(status?.semantic.checking);
  React.useEffect(() => {
    if (!busy && !checking) return;
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [busy, checking, load]);

  const rebuild = async () => {
    setRebuilding(true);
    try {
      await ipc.rebuildSearchIndex(workspaceId);
      await load();
    } catch {
      setFailed(true);
    } finally {
      setRebuilding(false);
    }
  };

  const cancel = async (job: BackgroundJob) => {
    await ipc.cancelBackgroundJob(job.id);
    await load();
  };

  const togglePause = async (paused: boolean) => {
    await ipc.setBackgroundWorkPaused(paused);
    await load();
  };

  if (failed && !status) {
    return <p className="text-xs text-text-secondary">{t('search_settings.load_failed')}</p>;
  }
  if (!status) return null;

  const { semantic, worker, rebuildJob } = status;
  const waiting = worker.queued + worker.running;
  const percent = rebuildJob ? Math.round(rebuildJob.progress * 100) : 0;

  return (
    <div className="space-y-6" data-testid="search-settings">
      <section className="space-y-2" aria-labelledby="search-meaning-title">
        <h4 id="search-meaning-title" className="text-sm font-semibold text-text-primary">
          {t('search_settings.meaning_title')}
        </h4>
        <p className="text-xs text-text-secondary">{t('search_settings.meaning_intro')}</p>
        <p className="text-sm text-text-primary" data-testid="search-meaning-state">
          {semantic.available
            ? t('search_settings.meaning_ready')
            : semantic.checking
              ? t('search_settings.meaning_checking')
              : (semantic.message ?? t('search_settings.meaning_unavailable'))}
        </p>
        {semantic.available && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-text-secondary">
            <dt>{t('search_settings.model')}</dt>
            <dd>{semantic.modelName}</dd>
            <dt>{t('search_settings.passages')}</dt>
            <dd data-testid="search-passages">{semantic.chunkCount.toLocaleString()}</dd>
            <dt>{t('search_settings.sources')}</dt>
            <dd>{semantic.sourceCount.toLocaleString()}</dd>
            <dt>{t('search_settings.last_updated')}</dt>
            <dd>{when(semantic.lastUpdated) ?? t('search_settings.never')}</dd>
            <dt>{t('search_settings.waiting')}</dt>
            <dd data-testid="search-waiting">{waiting.toLocaleString()}</dd>
          </dl>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="search-background-title">
        <h4 id="search-background-title" className="text-sm font-semibold text-text-primary">
          {t('search_settings.background_title')}
        </h4>
        <p className="text-xs text-text-secondary">{t('search_settings.background_intro')}</p>
        <div className="flex items-center gap-3">
          <Switch
            id="pause-background-work"
            checked={worker.paused}
            onCheckedChange={(checked) => void togglePause(checked)}
            aria-label={t('search_settings.pause')}
          />
          <label htmlFor="pause-background-work" className="text-sm text-text-primary">
            {t('search_settings.pause')}
          </label>
        </div>
        <p className="text-xs text-text-secondary" data-testid="search-background-state">
          {worker.paused
            ? t('search_settings.paused', { count: String(waiting) })
            : waiting > 0
              ? t('search_settings.working', { count: String(waiting) })
              : t('search_settings.idle')}
        </p>
        {worker.failed > 0 && (
          <p className="text-xs text-text-secondary">
            {t('search_settings.failed', { count: String(worker.failed) })}
          </p>
        )}
        {(worker.ocr.waiting > 0 || worker.ocr.running > 0 || worker.ocr.done > 0) && (
          <div className="space-y-1" data-testid="search-scanned-pages">
            <p className="text-xs text-text-primary">
              {t('search_settings.scanned', {
                waiting: worker.ocr.waiting.toLocaleString(),
                running: worker.ocr.running.toLocaleString(),
                done: worker.ocr.done.toLocaleString(),
              })}
            </p>
            <p className="text-xs text-text-secondary">{t('search_settings.scanned_note')}</p>
          </div>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="search-rebuild-title">
        <h4 id="search-rebuild-title" className="text-sm font-semibold text-text-primary">
          {t('search_settings.rebuild_title')}
        </h4>
        <p className="text-xs text-text-secondary">{t('search_settings.rebuild_intro')}</p>
        {rebuildJob ? (
          <div className="space-y-2">
            <progress
              className="w-full h-2"
              max={100}
              value={percent}
              aria-label={t('search_settings.rebuild_progress')}
            />
            <p className="text-xs text-text-secondary" data-testid="search-rebuild-progress">
              {rebuildJob.status === 'queued'
                ? t('search_settings.rebuild_waiting')
                : t('search_settings.rebuild_running', { percent: String(percent) })}
            </p>
            <Button variant="secondary" size="sm" onClick={() => void cancel(rebuildJob)}>
              {t('search_settings.rebuild_cancel')}
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void rebuild()}
            disabled={rebuilding}
          >
            {t('search_settings.rebuild')}
          </Button>
        )}
      </section>
    </div>
  );
}

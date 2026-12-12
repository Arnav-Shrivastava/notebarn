// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { RetractionDownloadPlan, RetractionInterval, RetractionStatus } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Switch,
} from '@notebarn/ui';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { allowNotifications } from '../../lib/notifications';
import { announceRetractionChange } from '../../lib/retractionNotices';
import { errorMessage } from './errorMessage';
import { RetractionOfferDialog, retractionOfferIsDue } from './RetractionOfferDialog';
import { BetaMarker } from './useMaturity';

const INTERVALS: RetractionInterval[] = ['off', 'daily', 'weekly'];

function megabytes(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

function when(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

/**
 * Settings, Online lookups, retraction notices: download the Retraction Watch list on a button,
 * compare it with the library on this computer, remove it, and the schedule that does the same
 * while the app is open. The schedule is off until a person turns it on.
 */
export function RetractionSettings() {
  const [status, setStatus] = React.useState<RetractionStatus | null>(null);
  const [plan, setPlan] = React.useState<RetractionDownloadPlan | null>(null);
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [offer, setOffer] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setStatus(await ipc.getRetractionStatus());
    } catch (error) {
      setNote(errorMessage(error));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const askToDownload = async () => {
    setNote(null);
    setBusy(true);
    try {
      setPlan(await ipc.planRetractionDownload());
      setAsking(true);
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setAsking(false);
    setBusy(true);
    setNote(t('retraction.downloading'));
    try {
      const summary = await ipc.downloadRetractionList();
      setNote(t('retraction.download_done', { matched: summary.papersMatched }));
      announceRetractionChange();
      await load();
      if (await retractionOfferIsDue()) setOffer(true);
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const matchNow = async () => {
    setBusy(true);
    try {
      const summary = await ipc.matchRetractionsNow();
      setNote(
        t('retraction.matched', { matched: summary.papersMatched, fresh: summary.newAlerts }),
      );
      announceRetractionChange();
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    try {
      await ipc.removeRetractionList();
      setNote(t('retraction.removed'));
      await load();
    } catch (error) {
      setNote(errorMessage(error));
    }
  };

  const setSchedule = async (interval: RetractionInterval, system: boolean) => {
    try {
      setStatus(await ipc.setRetractionSchedule(interval, system));
    } catch (error) {
      setNote(errorMessage(error));
    }
  };

  // The operating system's permission is asked for when the switch is turned on, not before.
  const setSystemNotifications = async (interval: RetractionInterval, on: boolean) => {
    if (on && (await allowNotifications().catch(() => 'not_granted')) === 'not_granted') {
      setNote(t('retraction.system_denied'));
      return;
    }
    await setSchedule(interval, on);
  };

  if (!status) return null;
  const { list, schedule } = status;

  return (
    <section
      className="space-y-2"
      aria-labelledby="retraction-title"
      data-testid="retraction-settings"
    >
      <h5
        id="retraction-title"
        className="flex items-center gap-2 text-xs font-medium text-text-primary"
      >
        {t('retraction.title')}
        <BetaMarker checkId="retraction" />
      </h5>
      <p className="text-[11px] text-text-secondary">{t('retraction.help')}</p>

      <p className="text-xs text-text-primary" data-testid="retraction-list-state">
        {list
          ? t('retraction.list_state', {
              rows: list.rowCount.toLocaleString(),
              date: when(list.downloadedAt),
              size: megabytes(list.sizeBytes),
            })
          : t('retraction.no_list')}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void askToDownload()}
          data-testid="retraction-download"
        >
          {list ? t('retraction.refresh') : t('retraction.download')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || !list}
          onClick={() => void matchNow()}
          data-testid="retraction-match"
        >
          {t('retraction.match_now')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || !list}
          onClick={() => void remove()}
          data-testid="retraction-remove"
        >
          {t('retraction.remove')}
        </Button>
      </div>

      <div className="space-y-1 pt-1">
        <label
          htmlFor="retraction-interval"
          className="block text-xs font-medium text-text-primary"
        >
          {t('retraction.schedule_title')}
        </label>
        <p className="text-[11px] text-text-secondary">{t('retraction.schedule_help')}</p>
        <select
          id="retraction-interval"
          value={schedule.interval}
          onChange={(event) =>
            void setSchedule(event.target.value as RetractionInterval, schedule.systemNotifications)
          }
          className="h-8 rounded border border-border bg-page px-2 text-xs text-text-primary"
          aria-label={t('retraction.schedule_label')}
          data-testid="retraction-interval"
        >
          {INTERVALS.map((interval) => (
            <option key={interval} value={interval}>
              {t(`retraction.interval_${interval}` as MessageKey)}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-text-secondary" data-testid="retraction-times">
          {schedule.lastCheckedAt
            ? t('retraction.last_checked', { when: when(schedule.lastCheckedAt) })
            : t('retraction.never_checked')}{' '}
          {status.nextCheckAt
            ? t('retraction.next_check', { when: when(status.nextCheckAt) })
            : t('retraction.no_next')}
        </p>
        {schedule.lastError ? (
          <p className="text-[11px] text-text-secondary" data-testid="retraction-error">
            {t('retraction.last_error', { error: schedule.lastError })}
          </p>
        ) : null}
        <div className="flex items-center gap-2 pt-1">
          <Switch
            checked={schedule.systemNotifications}
            onCheckedChange={(checked) => void setSystemNotifications(schedule.interval, checked)}
            aria-label={t('retraction.system_notifications')}
            data-testid="retraction-system"
          />
          <span className="text-xs text-text-primary">{t('retraction.system_notifications')}</span>
        </div>
        <p className="text-[11px] text-text-secondary">{t('retraction.system_help')}</p>
      </div>

      <p className="text-[11px] text-text-secondary">{t('retraction.live_note')}</p>
      <p className="text-[11px] text-text-secondary">{t('retraction.attribution')}</p>

      {note ? (
        <p className="text-xs text-text-secondary" data-testid="retraction-note">
          {note}
        </p>
      ) : null}

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="max-w-sm" data-testid="retraction-download-dialog">
          <DialogHeader>
            <DialogTitle>{t('retraction.download_title')}</DialogTitle>
            <DialogDescription>
              {plan?.sizeBytes
                ? t('retraction.download_body', {
                    host: plan.host,
                    size: megabytes(plan.sizeBytes),
                  })
                : t('retraction.download_body_unknown', { host: plan?.host ?? 'gitlab.com' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={() => void download()} data-testid="retraction-download-confirm">
              {t('retraction.download_confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RetractionOfferDialog
        open={offer}
        onOpenChange={(open) => {
          setOffer(open);
          if (!open) void load();
        }}
      />
    </section>
  );
}

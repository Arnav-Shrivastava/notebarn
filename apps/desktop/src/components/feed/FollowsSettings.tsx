// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Follow, FollowKind, FollowSchedule } from '@notebarn/core';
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
import { rememberedWorkspaceId } from '../../lib/activeWorkspace';
import { notifyFeedChanged } from '../../lib/feedEvents';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { whenText } from '../discovery/format';
import { errorMessage } from '../integrity/errorMessage';

const KIND: Record<FollowKind, MessageKey> = {
  author: 'follows.kind_author',
  topic: 'follows.kind_topic',
  seed: 'follows.kind_seed',
  search: 'follows.kind_search',
};

const ERROR: Record<string, MessageKey> = {
  offline: 'follows.error_offline',
  limit: 'follows.error_limit',
  unreadable: 'follows.error_unreadable',
};

/**
 * Settings, Online lookups, Follows: the switch that lets Notebarn check while it is open, and
 * every follow with its status, Pause and Delete. It is off until the person turns it on.
 */
export function FollowsSettings() {
  const workspaceId = rememberedWorkspaceId() ?? '';
  const [schedule, setSchedule] = React.useState<FollowSchedule | null>(null);
  const [follows, setFollows] = React.useState<Follow[]>([]);
  const [deleting, setDeleting] = React.useState<Follow | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const reload = React.useCallback(async () => {
    if (!workspaceId) return;
    const [s, list] = await Promise.all([ipc.followScheduleGet(), ipc.followList(workspaceId)]);
    setSchedule(s);
    setFollows(list);
  }, [workspaceId]);

  React.useEffect(() => {
    void reload().catch((error) => setProblem(errorMessage(error)));
  }, [reload]);

  const attempt = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const toggleSwitch = (enabled: boolean) =>
    attempt(async () =>
      setSchedule(await ipc.followScheduleSet(enabled, schedule?.systemNotifications)),
    );

  const toggleSystem = (value: boolean) =>
    attempt(async () =>
      setSchedule(await ipc.followScheduleSet(schedule?.enabled ?? false, value)),
    );

  const pause = (follow: Follow) =>
    attempt(async () => {
      await ipc.followSetEnabled(follow.id, !follow.enabled);
      await reload();
    });

  const remove = (follow: Follow) =>
    attempt(async () => {
      const count = await ipc.followDelete(follow.id);
      setDeleting(null);
      setMessage(t('follows.deleted', { label: follow.label, count }));
      await reload();
      notifyFeedChanged();
    });

  const checkAll = () =>
    attempt(async () => {
      setChecking('all');
      try {
        await ipc.followCheckNow(workspaceId, null);
        await reload();
        notifyFeedChanged();
      } finally {
        setChecking(null);
      }
    });

  const exportFollows = () =>
    attempt(async () => {
      const text = await ipc.followsExport(workspaceId);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'notebarn-follows.json';
      link.click();
      URL.revokeObjectURL(url);
      setMessage(t('follows.export_done'));
    });

  const importFollows = (file: File | undefined) =>
    attempt(async () => {
      if (!file) return;
      const result = await ipc.followsImport(workspaceId, await file.text());
      setMessage(
        t('follows.import_done', {
          added: result.added,
          already: result.alreadyFollowed,
          skipped: result.skipped,
        }),
      );
      await reload();
      if (fileRef.current) fileRef.current.value = '';
    });

  if (!workspaceId) return null;

  return (
    <section className="space-y-3" aria-labelledby="follows-title" data-testid="follows-settings">
      <div>
        <h5 id="follows-title" className="text-xs font-medium text-text-primary">
          {t('follows.settings_title')}
        </h5>
        <p className="text-[11px] text-text-secondary">{t('follows.settings_intro')}</p>
        <p className="text-[11px] text-text-secondary" data-testid="follows-no-email">
          {t('follow.no_email')}
        </p>
      </div>

      <div className="flex items-start justify-between gap-3 rounded-md border border-border-subtle p-3">
        <div>
          <p className="text-xs font-medium text-text-primary">{t('follows.switch')}</p>
          <p className="text-[11px] text-text-secondary">{t('follows.switch_hint')}</p>
        </div>
        <Switch
          checked={schedule?.enabled === true}
          onCheckedChange={(value) => void toggleSwitch(value)}
          aria-label={t('follows.switch')}
          data-testid="follows-switch"
        />
      </div>

      {schedule?.enabled && (
        <label className="flex items-center gap-2 text-[11px] text-text-secondary">
          <input
            type="checkbox"
            checked={schedule.systemNotifications}
            onChange={(e) => void toggleSystem(e.target.checked)}
            data-testid="follows-system-notifications"
          />
          {t('follows.system_notifications')}
        </label>
      )}

      {follows.length === 0 ? (
        <p className="text-[11px] text-text-secondary" data-testid="follows-empty">
          {t('follows.empty')}
        </p>
      ) : (
        <ul className="space-y-2" data-testid="follows-list">
          {follows.map((follow) => (
            <li
              key={follow.id}
              data-testid="follow-row"
              className="flex flex-col gap-1 rounded-md border border-border-subtle p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-text-primary">{follow.label}</p>
                  <p className="text-[11px] text-text-secondary">
                    {t(KIND[follow.kind])}
                    {follow.enabled ? '' : ` · ${t('follows.paused')}`}
                    {' · '}
                    {t('follows.interval', { hours: follow.intervalHours })}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void pause(follow)}
                    aria-label={`${follow.enabled ? t('follows.pause') : t('follows.resume')}: ${follow.label}`}
                    data-testid="follow-pause"
                  >
                    {follow.enabled ? t('follows.pause') : t('follows.resume')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleting(follow)}
                    aria-label={`${t('follows.delete')}: ${follow.label}`}
                    data-testid="follow-delete"
                  >
                    {t('follows.delete')}
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-text-secondary" data-testid="follow-status">
                {follow.lastCheckedAt
                  ? t('follows.last_checked', {
                      when: whenText(follow.lastCheckedAt),
                      count: follow.lastResultCount ?? 0,
                    })
                  : t('follows.never_checked')}
              </p>
              {follow.lastErrorKind && (
                <p className="text-[11px] text-text-primary" data-testid="follow-error">
                  {t(ERROR[follow.lastErrorKind] ?? 'follows.error_unreadable')}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={follows.length === 0 || checking !== null}
          onClick={() => void checkAll()}
          data-testid="follows-check-all"
        >
          {checking ? t('feed.checking') : t('follows.check_all')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={follows.length === 0}
          onClick={() => void exportFollows()}
          data-testid="follows-export"
        >
          {t('follows.export')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => fileRef.current?.click()}
          data-testid="follows-import"
        >
          {t('follows.import')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('follows.import')}
          onChange={(e) => void importFollows(e.target.files?.[0])}
          data-testid="follows-import-file"
        />
      </div>
      <p className="text-[11px] text-text-secondary">{t('follows.import_help')}</p>

      {message && (
        <p role="status" className="text-[11px] text-text-primary" data-testid="follows-message">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-[11px] text-text-primary" data-testid="follows-problem">
          {problem}
        </p>
      )}

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="max-w-sm" data-testid="follow-delete-dialog">
          <DialogHeader>
            <DialogTitle>{t('follows.delete_title')}</DialogTitle>
            <DialogDescription>{t('follows.delete_body')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {t('follow.cancel')}
            </Button>
            <Button
              onClick={() => deleting && void remove(deleting)}
              data-testid="follow-delete-confirm"
            >
              {t('follows.delete_confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

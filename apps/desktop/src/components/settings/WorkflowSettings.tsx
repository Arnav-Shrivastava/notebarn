// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { QuickCaptureStatus } from '@notebarn/core';
import { Button, Kbd } from '@notebarn/ui';
import { Bell, CheckCircle } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc, isTauriEnvironment } from '../../lib/ipc';
import {
  allowNotifications,
  type NotificationStatus,
  notificationStatus,
  sendTestNotification,
} from '../../lib/notifications';
import { ClearSampleDataDialog } from '../onboarding/ClearSampleDataDialog';
import { announceSampleCleared, useSampleData } from '../onboarding/SampleDataBanner';

/** Task reminders, quick capture and the sample data. */
export function WorkflowSettings({ workspaceId }: { workspaceId?: string }) {
  const [status, setStatus] = React.useState<NotificationStatus | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [capture, setCapture] = React.useState<QuickCaptureStatus | null>(null);
  const [confirmingClear, setConfirmingClear] = React.useState(false);
  const sample = useSampleData(workspaceId ?? '');
  const sampleTotal = sample.summary
    ? sample.summary.pages +
      sample.summary.references +
      sample.summary.collections +
      sample.summary.rows
    : 0;

  React.useEffect(() => {
    notificationStatus()
      .then(setStatus)
      .catch(() => setStatus('not_granted'));
  }, []);

  React.useEffect(() => {
    ipc
      .getQuickCaptureStatus()
      .then(setCapture)
      .catch(() => setCapture(null));
  }, []);

  const allow = async () => {
    try {
      const next = await allowNotifications();
      setStatus(next);
      setMessage(
        next === 'granted' ? null : t('workflowSettings.notifications_are_turned_off_for_notebar'),
      );
    } catch {
      setMessage(t('workflowSettings.could_not_ask_for_notification_permissio'));
    }
  };

  const test = async () => {
    try {
      await sendTestNotification();
      setMessage(t('workflowSettings.sent_if_you_do_not_see'));
    } catch {
      setMessage(t('workflowSettings.could_not_send_a_notification_check'));
    }
  };

  return (
    <div className="space-y-6" data-testid="workflow-settings">
      <div>
        <h4 className="text-sm font-semibold text-text-primary">
          {t('workflowSettings.task_reminders')}
        </h4>
        <p className="text-xs text-text-tertiary">
          {t('workflowSettings.notebarn_shows_a_notification_when_a')}
        </p>
      </div>

      <div className="rounded-md border border-border bg-sidebar/30 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-text-secondary">{t('workflowSettings.notifications')}</span>
          <span className="flex items-center gap-1.5 font-medium text-text-primary">
            {status === 'granted' ? (
              <>
                <CheckCircle className="h-3.5 w-3.5 text-[var(--success)]" />
                <span data-testid="notification-status">{t('workflowSettings.allowed')}</span>
              </>
            ) : status === 'unavailable' ? (
              <span data-testid="notification-status">
                {t('workflowSettings.only_in_the_desktop_app')}
              </span>
            ) : (
              <span data-testid="notification-status">{t('workflowSettings.not_allowed_yet')}</span>
            )}
          </span>
        </div>
        <p className="text-xs text-text-tertiary">
          {t('workflowSettings.a_reminder_is_sent_once_if')}
        </p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={allow}
            disabled={status === 'granted' || status === 'unavailable'}
          >
            <Bell className="h-3.5 w-3.5 mr-1.5" />
            {t('workflowSettings.allow_notifications')}
          </Button>
          <Button variant="ghost" size="sm" onClick={test} disabled={status !== 'granted'}>
            {t('workflowSettings.send_a_test_notification')}
          </Button>
        </div>
        {message ? (
          <p role="status" className="text-xs text-text-secondary">
            {message}
          </p>
        ) : null}
      </div>

      <div>
        <h4 className="text-sm font-semibold text-text-primary">
          {t('workflowSettings.quick_capture')}
        </h4>
        <p className="text-xs text-text-tertiary">
          {t('workflowSettings.press_the_shortcut_in_any_app')}
        </p>
      </div>

      <div className="rounded-md border border-border bg-sidebar/30 p-4 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-text-secondary">{t('workflowSettings.shortcut')}</span>
          <Kbd>{capture?.shortcut ?? t('workflowSettings.ctrl_shift_space')}</Kbd>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-text-secondary">{t('workflowSettings.status')}</span>
          <span className="font-medium text-text-primary" data-testid="quick-capture-status">
            {!isTauriEnvironment()
              ? t('workflowSettings.only_in_the_desktop_app')
              : capture?.registered
                ? t('workflowSettings.ready')
                : t('workflowSettings.not_working')}
          </span>
        </div>
        {capture && isTauriEnvironment() && !capture.registered && capture.problem ? (
          <p role="status" className="text-xs text-text-secondary">
            {capture.problem}
          </p>
        ) : null}
      </div>

      <div>
        <h4 className="text-sm font-semibold text-text-primary">
          {t('workflowSettings.sample_data')}
        </h4>
        <p className="text-xs text-text-tertiary">
          {t('workflowSettings.the_example_papers_notes_and_tasks')}
        </p>
      </div>

      <div className="rounded-md border border-border bg-sidebar/30 p-4 space-y-2">
        <p className="text-xs text-text-secondary" data-testid="sample-data-status">
          {workspaceId && sampleTotal > 0
            ? t('workflowSettings.this_workspace_still_has_sample_items', { sampleTotal })
            : t('workflowSettings.this_workspace_has_no_sample_data')}
        </p>
        {workspaceId && sampleTotal > 0 && sample.summary ? (
          <>
            <Button variant="secondary" size="sm" onClick={() => setConfirmingClear(true)}>
              {t('workflowSettings.clear_sample_data')}
            </Button>
            <ClearSampleDataDialog
              isOpen={confirmingClear}
              workspaceId={workspaceId}
              summary={sample.summary}
              onClose={() => setConfirmingClear(false)}
              onCleared={() => {
                sample.reload();
                announceSampleCleared();
              }}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { t } from './i18n';
import { isTauriEnvironment } from './ipc';

/** `unavailable` in the browser preview, where there are no system notifications. */
export type NotificationStatus = 'granted' | 'not_granted' | 'unavailable';

export async function notificationStatus(): Promise<NotificationStatus> {
  if (!isTauriEnvironment()) return 'unavailable';
  return (await isPermissionGranted()) ? 'granted' : 'not_granted';
}

/** Asks the operating system for permission to show notifications, if needed. */
export async function allowNotifications(): Promise<NotificationStatus> {
  if (!isTauriEnvironment()) return 'unavailable';
  if (await isPermissionGranted()) return 'granted';
  return (await requestPermission()) === 'granted' ? 'granted' : 'not_granted';
}

/** Shows a notification now, so a person can see that reminders will reach them. */
export async function sendTestNotification(): Promise<void> {
  if (!isTauriEnvironment()) return;
  sendNotification({
    title: t('notifications.notebarn_reminders_are_working'),
    body: t('notifications.task_reminders_will_appear_like_this'),
  });
}

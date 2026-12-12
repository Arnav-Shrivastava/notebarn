// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AppNotification, NotificationKind } from '@notebarn/core';
import { Button, IconButton, Popover, PopoverContent, PopoverTrigger } from '@notebarn/ui';
import { Bell, OctagonAlert } from 'lucide-react';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { RETRACTION_CHANGED_EVENT } from '../../lib/retractionNotices';

/** How often the count is read again, so a check that ran in the background shows up. */
const REFRESH_MS = 60_000;

const KIND_LABEL: Record<NotificationKind, MessageKey> = {
  retraction: 'notifications.kind_retraction',
  follow_feed: 'notifications.kind_follow_feed',
  integrity: 'notifications.kind_integrity',
  system: 'notifications.kind_system',
};

/**
 * The bell in the top bar: a button with the number of unread notifications, and a panel that lists
 * them newest first. The count is part of the button's name; nothing here is a live region, so
 * nothing is announced while a person is doing something else.
 */
export function NotificationBell({
  workspaceId,
  onOpenReference,
  onOpenPage,
}: {
  workspaceId: string;
  onOpenReference: (referenceId: string) => void;
  onOpenPage: (pageId: string, referenceId?: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [unread, setUnread] = React.useState(0);
  const [items, setItems] = React.useState<AppNotification[]>([]);
  const [loaded, setLoaded] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try {
      setUnread(await ipc.countUnreadNotifications(workspaceId));
      if (open) setItems(await ipc.listNotifications(workspaceId));
    } catch {
      // The bell stays as it was; a missing count is not an error worth interrupting for.
    } finally {
      setLoaded(true);
    }
  }, [workspaceId, open]);

  React.useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    window.addEventListener(RETRACTION_CHANGED_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(RETRACTION_CHANGED_EVENT, refresh);
    };
  }, [refresh]);

  const run = async (action: () => Promise<unknown>) => {
    await action().catch(() => undefined);
    await refresh();
  };

  const close = () => setOpen(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton
          icon={
            <span className="relative inline-flex">
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unread > 0 ? (
                <span
                  className="absolute -right-2 -top-2 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-[var(--text-on-accent)]"
                  aria-hidden="true"
                  data-testid="notification-count"
                >
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </span>
          }
          aria-label={
            unread > 0 ? t('notifications.bell_unread', { count: unread }) : t('notifications.bell')
          }
          size="sm"
          variant="ghost"
          data-testid="notification-bell"
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[26rem] max-w-[calc(100vw-1rem)] p-0"
        aria-label={t('notifications.title')}
        data-testid="notification-panel"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold">{t('notifications.title')}</h2>
          <Button
            size="sm"
            variant="ghost"
            disabled={unread === 0}
            onClick={() => void run(() => ipc.markAllNotificationsRead(workspaceId))}
            data-testid="notification-mark-all"
          >
            {t('notifications.mark_all')}
          </Button>
        </div>
        {loaded && items.length === 0 ? (
          <p
            className="px-3 py-6 text-center text-xs text-text-secondary"
            data-testid="notification-empty"
          >
            {t('notifications.empty')}
          </p>
        ) : (
          <ul
            className="max-h-[28rem] divide-y divide-border overflow-y-auto"
            data-testid="notification-list"
          >
            {items.map((item) => (
              <li
                key={item.id}
                className="space-y-1 px-3 py-2 text-xs"
                data-testid="notification-item"
                data-read={item.readAt ? 'true' : 'false'}
                data-kind={item.kind}
              >
                <div className="flex flex-wrap items-center gap-2 text-text-secondary">
                  <span className="font-medium">{t(KIND_LABEL[item.kind])}</span>
                  {item.severity === 'warning' ? (
                    <span className="inline-flex items-center gap-1 text-text-primary">
                      <OctagonAlert className="h-3 w-3" aria-hidden="true" />
                      {t('notifications.severity_warning')}
                    </span>
                  ) : null}
                  {item.readAt ? null : (
                    <span className="rounded bg-accent/15 px-1 text-text-primary">
                      {t('notifications.unread')}
                    </span>
                  )}
                  <time dateTime={item.createdAt} className="ml-auto">
                    {new Date(item.createdAt).toLocaleString()}
                  </time>
                </div>
                <p className="font-medium text-text-primary">{item.title}</p>
                <p className="text-text-secondary">{item.body}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                  {item.links.map((link) =>
                    link.type === 'reference' ? (
                      <button
                        key={`${link.type}-${link.id}`}
                        type="button"
                        className="rounded text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                        onClick={() => {
                          void run(() => ipc.markNotificationRead(item.id, true));
                          close();
                          onOpenReference(link.id);
                        }}
                        data-testid="notification-open-reference"
                      >
                        {t('notifications.open_reference')}
                      </button>
                    ) : (
                      <button
                        key={`${link.type}-${link.id}`}
                        type="button"
                        className="rounded text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                        onClick={() => {
                          void run(() => ipc.markNotificationRead(item.id, true));
                          close();
                          onOpenPage(link.id, link.referenceId);
                        }}
                        data-testid="notification-open-page"
                      >
                        {t('notifications.open_page', { title: link.label })}
                      </button>
                    ),
                  )}
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void run(() => ipc.markNotificationRead(item.id, item.readAt === undefined))
                    }
                    data-testid="notification-toggle-read"
                  >
                    {item.readAt ? t('notifications.mark_unread') : t('notifications.mark_read')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void run(() => ipc.dismissNotification(item.id))}
                    data-testid="notification-dismiss"
                  >
                    {t('notifications.dismiss')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

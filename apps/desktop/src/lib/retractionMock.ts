// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AppNotification,
  LiveCheckResult,
  NoticeNature,
  RetractionAlertView,
  RetractionDownloadPlan,
  RetractionInterval,
  RetractionRunSummary,
  RetractionStatus,
} from '@notebarn/core';

/**
 * Retraction notices in the browser (no Tauri, no network, no real list). The rule here is a small
 * stand-in for the Rust matching, only so the screens can be tested: a reference whose title
 * contains "Retracted" has a retraction notice, "Concern" an expression of concern and "Corrected"
 * a correction. The Rust tests prove the real matching, on real rows of the list.
 */

export interface RetractionHost {
  /** The workspace the browser mock keeps, named once in `ipc.ts`. */
  workspaceId: string;
  references(workspaceId: string): { id: string; title: string; doi: string | null }[];
  reference(
    id: string,
  ): { id: string; workspaceId: string; title: string; doi: string | null } | null;
  citingPages(referenceId: string): { id: string; title: string }[];
}

const SIZE_BYTES = 68_558_182;
const GROUP_ABOVE = 5;

const now = () => new Date().toISOString();

function natureOf(title: string): NoticeNature | null {
  if (/retracted/i.test(title)) return 'retraction';
  if (/concern/i.test(title)) return 'expression_of_concern';
  if (/corrected/i.test(title)) return 'correction';
  return null;
}

const RANK: Record<NoticeNature, number> = {
  retraction: 0,
  expression_of_concern: 1,
  correction: 2,
  reinstatement: 3,
};

const BANNER: Record<NoticeNature, string> = {
  retraction: 'lists this paper as retracted. Check the notice.',
  expression_of_concern: 'lists an expression of concern for this paper. Check the notice.',
  correction: 'lists a correction for this paper. Check the notice.',
  reinstatement: 'lists this paper as reinstated. Check the notice.',
};

const HEADING: Record<NoticeNature, string> = {
  retraction: 'Retraction notice',
  expression_of_concern: 'Expression of concern',
  correction: 'Correction notice',
  reinstatement: 'Reinstatement',
};

interface StoredAlert extends Omit<RetractionAlertView, 'pages'> {
  workspaceId: string;
}

export function createMockRetraction(host: RetractionHost) {
  let list: RetractionStatus['list'] | undefined;
  let schedule: RetractionStatus['schedule'] = {
    interval: 'off',
    offered: false,
    systemNotifications: false,
    failures: 0,
  };
  let alerts: StoredAlert[] = [];
  let notifications: (AppNotification & { dismissed: boolean })[] = [];
  let nextId = 1;
  const id = (prefix: string) => `${prefix}-${nextId++}`;

  const notify = (created: StoredAlert[]) => {
    const byWorkspace = new Map<string, StoredAlert[]>();
    for (const a of created)
      byWorkspace.set(a.workspaceId, [...(byWorkspace.get(a.workspaceId) ?? []), a]);
    let made = 0;
    for (const [workspaceId, group] of byWorkspace) {
      const papers = new Set(group.map((a) => a.referenceId));
      if (papers.size > GROUP_ABOVE) {
        const key = `group:${group.map((a) => a.id).join(',')}`;
        if (notifications.some((n) => n.id === key)) continue;
        notifications.unshift({
          id: key,
          workspaceId,
          kind: 'retraction',
          severity: group.some((a) => a.nature === 'retraction') ? 'warning' : 'info',
          title: `${papers.size} papers in your library have retraction notices`,
          body: 'Retraction Watch lists notices for these papers. Check each notice.',
          links: [...papers].slice(0, 50).map((refId) => ({
            type: 'reference',
            id: refId,
            label: host.reference(refId)?.title ?? '',
          })),
          createdAt: now(),
          dismissed: false,
        });
        made += 1;
        continue;
      }
      for (const a of group) {
        const key = `retraction:${a.id}`;
        if (notifications.some((n) => n.id === key)) continue;
        const ref = host.reference(a.referenceId);
        notifications.unshift({
          id: key,
          workspaceId,
          kind: 'retraction',
          severity: a.nature === 'retraction' ? 'warning' : 'info',
          title: `${HEADING[a.nature]}: ${ref?.title ?? ''}`,
          body: `${sourceName(a.source)} ${BANNER[a.nature]}`,
          links: [
            { type: 'reference', id: a.referenceId, label: ref?.title ?? '' },
            ...host.citingPages(a.referenceId).map((page) => ({
              type: 'page',
              id: page.id,
              label: page.title,
              referenceId: a.referenceId,
            })),
          ],
          createdAt: now(),
          dismissed: false,
        });
        made += 1;
      }
    }
    return made;
  };

  const sourceName = (source: StoredAlert['source']) =>
    source === 'retraction_watch'
      ? 'Retraction Watch'
      : source === 'crossref'
        ? 'Crossref'
        : 'OpenAlex';

  const addAlert = (
    workspaceId: string,
    referenceId: string,
    nature: NoticeNature,
    source: StoredAlert['source'],
  ): StoredAlert | null => {
    if (alerts.some((a) => a.referenceId === referenceId && a.nature === nature)) return null;
    const alert: StoredAlert = {
      id: id('alert'),
      workspaceId,
      referenceId,
      nature,
      noticeDoi: `10.9999/notice.${nextId}`,
      noticeDate: '2024-04-11',
      reasonsText: source === 'retraction_watch' ? 'Error in Data' : undefined,
      source,
      datasetDate: now().slice(0, 10),
      state: 'new',
    };
    alerts.push(alert);
    return alert;
  };

  const match = (): RetractionRunSummary => {
    const created: StoredAlert[] = [];
    let matched = 0;
    if (list) {
      const workspaces = new Set(alerts.map((a) => a.workspaceId));
      workspaces.add(host.workspaceId);
      for (const workspaceId of workspaces) {
        for (const ref of host.references(workspaceId)) {
          const nature = natureOf(ref.title);
          if (!nature) continue;
          matched += 1;
          const alert = addAlert(workspaceId, ref.id, nature, 'retraction_watch');
          if (alert) created.push(alert);
        }
      }
    }
    return {
      papersMatched: matched,
      newAlerts: created.length,
      resolved: 0,
      notifications: notify(created),
    };
  };

  const open = (a: StoredAlert) =>
    (a.state === 'new' || a.state === 'seen') && a.nature !== 'reinstatement';

  const next = (): string | undefined => {
    if (schedule.interval === 'off' || !list) return undefined;
    const days = schedule.interval === 'daily' ? 1 : 7;
    const from = schedule.lastCheckedAt ? Date.parse(schedule.lastCheckedAt) : Date.now();
    return new Date(from + days * 86_400_000).toISOString();
  };

  return {
    noticeOf: (referenceId: string): string | null => {
      const found = alerts
        .filter((a) => a.referenceId === referenceId && open(a))
        .sort((a, b) => RANK[a.nature] - RANK[b.nature])[0];
      return found ? found.nature : null;
    },
    getStatus: (): RetractionStatus => ({
      list: list ? structuredClone(list) : undefined,
      schedule: structuredClone(schedule),
      nextCheckAt: next(),
      sourceUrl:
        'https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv',
    }),
    planDownload: (): RetractionDownloadPlan => ({ host: 'gitlab.com', sizeBytes: SIZE_BYTES }),
    download: (): RetractionRunSummary => {
      list = {
        downloadedAt: now(),
        rowCount: 61_204,
        sourceUrl:
          'https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv',
        sizeBytes: SIZE_BYTES,
      };
      schedule = { ...schedule, lastCheckedAt: now(), lastAttemptAt: now(), failures: 0 };
      return match();
    },
    match,
    remove: () => {
      list = undefined;
    },
    setSchedule: (interval: RetractionInterval, systemNotifications: boolean): RetractionStatus => {
      schedule = { ...schedule, interval, systemNotifications, offered: true };
      return {
        list: list ? structuredClone(list) : undefined,
        schedule: structuredClone(schedule),
        nextCheckAt: next(),
        sourceUrl: '',
      };
    },
    declineOffer: () => {
      schedule = { ...schedule, offered: true };
    },
    checkPaper: (referenceId: string): LiveCheckResult => {
      const ref = host.reference(referenceId);
      if (!ref) throw new Error('That reference was not found.');
      if (!ref.doi) {
        throw new Error(
          'This reference has no DOI, so it cannot be checked now. Add its DOI and try again.',
        );
      }
      const nature = natureOf(ref.title);
      if (!nature)
        return { crossref: 'answered', openalex: 'answered', noticesFound: 0, newAlerts: 0 };
      const alert = addAlert(ref.workspaceId, referenceId, nature, 'crossref');
      if (alert) notify([alert]);
      return {
        crossref: 'answered',
        openalex: 'answered',
        noticesFound: 1,
        newAlerts: alert ? 1 : 0,
      };
    },
    listAlerts: (referenceId: string): RetractionAlertView[] =>
      alerts
        .filter((a) => a.referenceId === referenceId && a.state !== 'resolved')
        .sort((a, b) => RANK[a.nature] - RANK[b.nature])
        .map(({ workspaceId: _ws, ...a }) => ({
          ...a,
          pages: host.citingPages(referenceId),
        })),
    listOpen: (workspaceId: string): Record<string, NoticeNature> => {
      const out: Record<string, NoticeNature> = {};
      for (const a of alerts) {
        if (a.workspaceId !== workspaceId || !open(a)) continue;
        const current = out[a.referenceId];
        if (!current || RANK[a.nature] < RANK[current]) out[a.referenceId] = a.nature;
      }
      return out;
    },
    markSeen: (referenceId: string) => {
      for (const a of alerts)
        if (a.referenceId === referenceId && a.state === 'new') a.state = 'seen';
    },
    dismiss: (alertId: string, _reason: string): string => {
      const alert = alerts.find((a) => a.id === alertId);
      if (!alert) throw new Error('That notice was not found.');
      alert.state = 'dismissed';
      alert.dismissalId = id('dismissal');
      return alert.dismissalId;
    },
    undoDismissal: (alertId: string) => {
      const alert = alerts.find((a) => a.id === alertId);
      if (alert && alert.state === 'dismissed') {
        alert.state = 'seen';
        alert.dismissalId = undefined;
      }
    },
    listNotifications: (workspaceId: string): AppNotification[] =>
      notifications
        .filter((n) => n.workspaceId === workspaceId && !n.dismissed)
        .map(({ dismissed: _d, ...n }) => structuredClone(n)),
    countUnread: (workspaceId: string): number =>
      notifications.filter((n) => n.workspaceId === workspaceId && !n.dismissed && !n.readAt)
        .length,
    markRead: (notificationId: string, read: boolean) => {
      const n = notifications.find((x) => x.id === notificationId);
      if (n) n.readAt = read ? now() : undefined;
    },
    markAllRead: (workspaceId: string): number => {
      let count = 0;
      for (const n of notifications) {
        if (n.workspaceId === workspaceId && !n.dismissed && !n.readAt) {
          n.readAt = now();
          count += 1;
        }
      }
      return count;
    },
    dismissNotification: (notificationId: string) => {
      const n = notifications.find((x) => x.id === notificationId);
      if (n) n.dismissed = true;
    },
    reset: () => {
      list = undefined;
      alerts = [];
      notifications = [];
      schedule = { interval: 'off', offered: false, systemNotifications: false, failures: 0 };
    },
  };
}

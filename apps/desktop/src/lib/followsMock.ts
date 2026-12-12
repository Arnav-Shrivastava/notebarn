// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AuthorChoice,
  FeedFilter,
  FeedItem,
  FeedItemState,
  Follow,
  FollowImportResult,
  FollowRunSummary,
  FollowSchedule,
  NewFollow,
  TopicChoice,
} from '@notebarn/core';
import { mockWork } from './discoveryMock';

/**
 * Follows and the feed in the browser (no Tauri, no network, no clock). "Check now" finds three
 * made-up papers per follow, once. The Rust tests prove the schedule, the limits and the dedupe.
 */

const now = () => new Date().toISOString();

export const mockFollowsControls = {
  calls: [] as string[],
  offline: false,
  reset() {
    this.calls.length = 0;
    this.offline = false;
  },
};

export function createMockFollows() {
  let follows: Follow[] = [];
  let items: FeedItem[] = [];
  let schedule: FollowSchedule = { enabled: false, offered: false, systemNotifications: false };
  let counter = 0;
  let nextWork = 400;

  const labelOf = (id: string) => follows.find((f) => f.id === id)?.label ?? 'A follow you deleted';
  const view = (item: FeedItem): FeedItem => ({ ...item, followLabel: labelOf(item.followId) });

  const api = {
    create: (input: NewFollow): Follow => {
      const same = follows.find(
        (f) =>
          f.workspaceId === input.workspaceId &&
          f.kind === input.kind &&
          (f.openalexId ?? f.queryText) === (input.openalexId ?? input.queryText),
      );
      if (same) return structuredClone(same);
      if (input.kind === 'search' && !input.queryText?.trim()) {
        throw new Error('Type the words to follow.');
      }
      counter += 1;
      const follow: Follow = {
        id: `follow-${counter}`,
        workspaceId: input.workspaceId,
        kind: input.kind,
        label: input.label.trim(),
        openalexId: input.openalexId,
        queryText: input.queryText?.trim().replace(/\s+/g, ' '),
        filters: input.filters,
        enabled: true,
        intervalHours: 24,
        createdAt: now(),
      };
      follows.push(follow);
      return structuredClone(follow);
    },
    list: (workspaceId: string): Follow[] =>
      structuredClone(follows.filter((f) => f.workspaceId === workspaceId)),
    setEnabled: (id: string, enabled: boolean): void => {
      follows = follows.map((f) => (f.id === id ? { ...f, enabled } : f));
    },
    remove: (id: string): number => {
      const gone = items.filter((i) => i.followId === id && i.state !== 'saved').length;
      items = items.filter((i) => !(i.followId === id && i.state !== 'saved'));
      follows = follows.filter((f) => f.id !== id);
      return gone;
    },
    getSchedule: (): FollowSchedule => ({ ...schedule }),
    setSchedule: (enabled: boolean, systemNotifications?: boolean): FollowSchedule => {
      schedule = {
        ...schedule,
        enabled,
        offered: true,
        ...(systemNotifications === undefined ? {} : { systemNotifications }),
      };
      return { ...schedule };
    },
    checkNow: (workspaceId: string, followId?: string | null): FollowRunSummary => {
      if (mockFollowsControls.offline) {
        throw new Error(
          'Notebarn could not reach OpenAlex. Check your connection. Your follows are unchanged and will be checked later.',
        );
      }
      const due = follows.filter(
        (f) => f.workspaceId === workspaceId && (followId ? f.id === followId : f.enabled),
      );
      mockFollowsControls.calls.push(`check:${due.length}`);
      let found = 0;
      const baselines: Record<string, number> = {};
      const withNew = new Set<string>();
      for (const follow of due) {
        const first = !follow.lastCheckedAt;
        let added = 0;
        if (first) {
          for (let i = 0; i < 3; i += 1) {
            nextWork += 1;
            const work = mockWork(nextWork);
            items.push({
              id: `feed-${nextWork}`,
              workspaceId,
              followId: follow.id,
              followLabel: follow.label,
              openalexId: work.openalexId,
              doi: work.doi,
              title: work.title,
              authors: work.authors,
              year: work.year,
              venue: work.venue,
              abstractSnippet:
                'We measured sleep in adolescents before and after a school start change.',
              firstSeenAt: now(),
              state: 'new',
            });
            added += 1;
          }
          baselines[follow.id] = added;
        }
        found += added;
        if (added > 0) withNew.add(follow.id);
        follows = follows.map((f) =>
          f.id === follow.id
            ? { ...f, lastCheckedAt: now(), lastAttemptAt: now(), lastResultCount: added }
            : f,
        );
      }
      return {
        checked: due.length,
        newPapers: found,
        followsWithNew: withNew.size,
        baselines,
      };
    },
    feed: (workspaceId: string, filter?: FeedFilter | null): FeedItem[] =>
      items
        .filter(
          (i) =>
            i.workspaceId === workspaceId &&
            (filter?.followId ? i.followId === filter.followId : true) &&
            (filter?.state ? i.state === filter.state : i.state !== 'dismissed'),
        )
        .map(view)
        .reverse(),
    newCount: (workspaceId: string): number =>
      items.filter((i) => i.workspaceId === workspaceId && i.state === 'new').length,
    setState: (itemId: string, state: FeedItemState): void => {
      items = items.map((i) => (i.id === itemId ? { ...i, state } : i));
    },
    markAllSeen: (workspaceId: string): number => {
      let changed = 0;
      items = items.map((i) => {
        if (i.workspaceId === workspaceId && i.state === 'new') {
          changed += 1;
          return { ...i, state: 'seen' as const };
        }
        return i;
      });
      return changed;
    },
    searchAuthors: (name: string): AuthorChoice[] => {
      mockFollowsControls.calls.push(`authors:${name}`);
      if (!name.trim()) return [];
      return [
        {
          id: 'A9000000001',
          name: 'Rina Okafor',
          orcid: '0000-0000-0000-0001',
          institution: 'University of Example',
          worksCount: 54,
          citedByCount: 2100,
        },
        {
          id: 'A9000000002',
          name: 'Rina Okafor',
          institution: 'Example Institute',
          worksCount: 7,
          citedByCount: 40,
        },
      ];
    },
    searchTopics: (words: string): TopicChoice[] => {
      mockFollowsControls.calls.push(`topics:${words}`);
      if (!words.trim()) return [];
      return [
        {
          id: 'T9000000001',
          name: 'Sleep and school performance',
          field: 'Psychology',
          worksCount: 12000,
        },
        {
          id: 'T9000000002',
          name: 'Adolescent development',
          field: 'Social Sciences',
          worksCount: 90000,
        },
      ];
    },
    resolvePaper: (referenceId: string): string => {
      mockFollowsControls.calls.push(`resolve:${referenceId}`);
      return 'W9000000100';
    },
    exportJson: (workspaceId: string): string =>
      JSON.stringify({
        format: 'notebarn-follows',
        version: 1,
        follows: follows
          .filter((f) => f.workspaceId === workspaceId)
          .map((f) => ({
            kind: f.kind,
            label: f.label,
            openalexId: f.openalexId,
            queryText: f.queryText,
            filters: f.filters,
            enabled: f.enabled,
          })),
      }),
    importJson: (workspaceId: string, text: string): FollowImportResult => {
      let parsed: { format?: string; version?: number; follows?: NewFollow[] };
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('That file is not a list of follows from Notebarn.');
      }
      if (parsed.format !== 'notebarn-follows' || parsed.version !== 1 || !parsed.follows) {
        throw new Error('That file is not a list of follows from Notebarn.');
      }
      const result: FollowImportResult = { added: 0, alreadyFollowed: 0, skipped: 0 };
      for (const entry of parsed.follows) {
        const before = follows.length;
        try {
          api.create({ ...entry, workspaceId, filters: entry.filters ?? {} });
        } catch {
          result.skipped += 1;
          continue;
        }
        if (follows.length > before) result.added += 1;
        else result.alreadyFollowed += 1;
      }
      return result;
    },
  };
  return api;
}

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_follows_mock: typeof mockFollowsControls }
  ).__notebarn_follows_mock = mockFollowsControls;
}

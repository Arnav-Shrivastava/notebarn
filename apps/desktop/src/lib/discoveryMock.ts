// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AddCitedResult,
  DiscoveryAnswer,
  DiscoveryCitedBySort,
  DiscoveryDirection,
  DiscoveryPlan,
  DiscoveryPlanKind,
  DiscoverySection,
  DiscoveryTarget,
  DiscoveryWork,
  LibraryMatch,
  MissingReport,
  SeedExpansion,
  WorkList,
} from '@notebarn/core';

/**
 * Discovery in the browser (no Tauri, no network). The lists are made up from fixed numbers so the
 * screens can be tested: every paper with a DOI "cites" works 1 to 30, is "cited by" works 101 to
 * 160 and has "related" works 201 to 208. The Rust tests prove the real calls, matching and limits.
 */

export interface DiscoveryHost {
  library(workspaceId: string): { id: string; title: string; doi: string | null }[];
  reference(id: string): { id: string; title: string; doi: string | null } | null;
  add(workspaceId: string, work: DiscoveryWork): { id: string; existed: boolean };
}

const PAGE_SIZE = 25;
const ALLOWANCE_USD = 0.1;

const now = () => new Date().toISOString();

export function mockWork(n: number): DiscoveryWork {
  return {
    openalexId: `W9${String(n).padStart(9, '0')}`,
    doi: `10.9999/disc.${n}`,
    title: `Discovered paper ${n} on adolescent sleep`,
    authors: [{ name: 'Rina Okafor', openalexId: 'A9000000001' }, { name: `Co Author ${n}` }],
    year: 2010 + (n % 12),
    venue: 'Journal of Sleep Research',
    citedByCount: 900 - n,
  };
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => mockWork(from + i));

const SECTIONS: Record<DiscoverySection, DiscoveryWork[]> = {
  cites: range(1, 30),
  cited_by: range(101, 160),
  related: range(201, 208),
};

export const mockDiscoveryControls = {
  /** What was asked, in order, so a test can prove that nothing is asked before a button. */
  calls: [] as string[],
  offline: false,
  allowanceUsed: false,
  /** Works on each side of a work expanded in the graph. */
  expansionSize: 5,
  noDoi: new Set<string>(),
  missing: null as MissingReport | null,
  dismissed: new Set<string>(),
  reset() {
    this.calls.length = 0;
    this.offline = false;
    this.allowanceUsed = false;
    this.expansionSize = 5;
    this.noDoi.clear();
    this.missing = null;
    this.dismissed.clear();
  },
};

function guard() {
  if (mockDiscoveryControls.offline) {
    throw new Error(
      'Notebarn could not reach OpenAlex. Check your connection and try again. Lists you opened before are still shown.',
    );
  }
  if (mockDiscoveryControls.allowanceUsed) {
    throw new Error(
      "OpenAlex's free allowance for today is used up. It resets at midnight UTC. Lists you opened before are still shown.",
    );
  }
}

export function createMockDiscovery(host: DiscoveryHost) {
  const matchesOf = (workspaceId: string, works: DiscoveryWork[]) => {
    const held = host.library(workspaceId);
    const result: Record<string, LibraryMatch> = {};
    for (const work of works) {
      const hit = held.find((r) => r.doi && work.doi && r.doi.toLowerCase() === work.doi);
      if (hit) result[work.openalexId] = { referenceId: hit.id, by: 'doi' };
    }
    return result;
  };

  const planOf = (kind: DiscoveryPlanKind, items: number): DiscoveryPlan => {
    const requests =
      kind === 'paper' ? 7 : kind === 'seeds' ? items * 6 : Math.ceil(items / 100) + 2;
    const costUsd = requests * 0.0001;
    const used = mockDiscoveryControls.allowanceUsed;
    return {
      kind,
      items,
      requests,
      costUsd,
      shareOfAllowance: costUsd / ALLOWANCE_USD,
      allowanceUsd: ALLOWANCE_USD,
      leftTodayUsd: used ? 0 : ALLOWANCE_USD,
      affordable: !used,
      exhausted: used,
      resetsAt: new Date(Date.UTC(2100, 0, 1)).toISOString(),
      hasKey: false,
      libraryWide: kind !== 'paper',
    };
  };

  return {
    plan: (kind: DiscoveryPlanKind, items: number): DiscoveryPlan => planOf(kind, items),

    explore: (
      workspaceId: string,
      target: DiscoveryTarget,
      section: DiscoverySection,
      page = 1,
      sort: DiscoveryCitedBySort = 'most_cited',
      refresh = false,
    ): DiscoveryAnswer => {
      const ref = target.referenceId ? host.reference(target.referenceId) : null;
      if (target.referenceId && (!ref?.doi || mockDiscoveryControls.noDoi.has(ref.id))) {
        throw new Error(
          'OpenAlex can only be asked about papers with a DOI. Add one, or press Find it by title.',
        );
      }
      guard();
      mockDiscoveryControls.calls.push(`explore:${section}:${page}${refresh ? ':refresh' : ''}`);
      // A work asked about by its OpenAlex id (an expansion in the graph) has works of its own on
      // each side, so every expansion adds new ones. The number is a control for the benchmark.
      const fromId = target.openalexId ? Number(target.openalexId.slice(2)) : null;
      const size = mockDiscoveryControls.expansionSize;
      let all =
        fromId === null
          ? [...SECTIONS[section]]
          : section === 'cites'
            ? range(fromId * 1000 + 1, fromId * 1000 + size)
            : section === 'cited_by'
              ? range(fromId * 1000 + 501, fromId * 1000 + 500 + size)
              : [];
      if (section === 'cited_by' && sort === 'newest') {
        all.sort(
          (a, b) => (b.year ?? 0) - (a.year ?? 0) || a.openalexId.localeCompare(b.openalexId),
        );
      }
      all = all.filter((w) => w.doi !== ref?.doi);
      // Like OpenAlex: citing works come 25 a page; references and related works all at once.
      const paged = section === 'cited_by';
      const works = paged ? all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : all;
      const list: WorkList = {
        works,
        total: all.length,
        page,
        hasMore: paged && page * PAGE_SIZE < all.length,
        fetchedAt: now(),
        fromCache: false,
        stale: false,
        leftOut: 0,
      };
      return { list, inLibrary: matchesOf(workspaceId, works) };
    },

    addWork: (
      workspaceId: string,
      _seed: string | null,
      _direction: DiscoveryDirection,
      work: DiscoveryWork,
    ): AddCitedResult => {
      mockDiscoveryControls.calls.push(`add:${work.openalexId}`);
      const { id, existed } = host.add(workspaceId, work);
      return {
        status: existed ? 'already_in_library' : 'added',
        referenceId: id,
        title: work.title,
      };
    },

    findRelated: (workspaceId: string, referenceIds: string[], refresh = false): SeedExpansion => {
      guard();
      mockDiscoveryControls.calls.push(
        `find_related:${referenceIds.length}${refresh ? ':refresh' : ''}`,
      );
      const usable = referenceIds.filter((id) => host.reference(id)?.doi);
      const total = usable.length;
      const candidates = [...range(1, 12), ...range(101, 108)]
        .filter((w) => !mockDiscoveryControls.dismissed.has(w.openalexId))
        .filter((w) => !matchesOf(workspaceId, [w])[w.openalexId])
        .map((work, i) => ({
          work,
          seedCount: Math.max(1, total - (i % Math.max(total, 1))),
          seedReferenceIds: usable.slice(0, Math.max(1, total - (i % Math.max(total, 1)))),
        }))
        .sort((a, b) => b.seedCount - a.seedCount || b.work.citedByCount - a.work.citedByCount)
        .slice(0, 50);
      return {
        candidates,
        seedsUsed: total,
        seedsWithoutDoi: referenceIds.length - total,
        seedsUnknown: 0,
        fetchedAt: now(),
        stale: false,
      };
    },

    dismiss: (_workspaceId: string, openalexId: string): string => {
      mockDiscoveryControls.dismissed.add(openalexId);
      return `dismissal-${openalexId}`;
    },

    undoDismiss: (dismissalId: string): void => {
      mockDiscoveryControls.dismissed.delete(dismissalId.replace('dismissal-', ''));
    },

    startMissing: (workspaceId: string, collectionId: string | null, threshold = 2): string => {
      guard();
      const held = host.library(workspaceId).filter((r) => r.doi);
      mockDiscoveryControls.calls.push(`missing:${held.length}`);
      const wanted = range(301, 305);
      mockDiscoveryControls.missing = {
        status: 'done',
        scope: collectionId ?? undefined,
        threshold,
        batchesTotal: Math.max(1, Math.ceil(held.length / 100)),
        batchesDone: Math.max(1, Math.ceil(held.length / 100)),
        requestsMade: Math.max(1, Math.ceil(held.length / 100)) + 2,
        papersChecked: held.length,
        papersWithoutDoi: host.library(workspaceId).length - held.length,
        items: wanted.map((work, i) => ({
          work,
          citedByLibrary: Math.max(threshold, 5 - i),
          citedByReferenceIds: held.slice(0, Math.max(threshold, 5 - i)).map((r) => r.id),
        })),
        leftOut: 0,
        computedAt: now(),
      };
      return 'missing-job';
    },

    missingReport: (): MissingReport | null =>
      mockDiscoveryControls.missing ? structuredClone(mockDiscoveryControls.missing) : null,
  };
}

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_discovery_mock: typeof mockDiscoveryControls }
  ).__notebarn_discovery_mock = mockDiscoveryControls;
}

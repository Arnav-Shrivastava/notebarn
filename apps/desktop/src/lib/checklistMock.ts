// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  ChecklistData,
  ChecklistDismissal,
  ChecklistPageSettings,
  ChecklistReferenceData,
  LinkInput,
  LinkPlan,
  LinkResult,
  LinkStatus,
} from '@notebarn/core';

/**
 * The checklist's data and link check in the browser (no Tauri, no network). A stand-in so the
 * screens can be tested: an address containing "does-not-exist" is not found, "refused" is refused,
 * "moved" leads elsewhere, and everything else is fine. The Rust tests prove the real rules.
 */

export interface ChecklistHost {
  reference(workspaceId: string, id: string): ChecklistReferenceData | null;
  /** The references of a collection, or `null` when there is no such collection. */
  collection(workspaceId: string, id: string): Array<{ id: string; title: string }> | null;
}

function statusFor(value: string): LinkStatus {
  if (value.includes('does-not-exist')) return 'not_found';
  if (value.includes('refused')) return 'blocked';
  if (value.includes('moved')) return 'redirect';
  return 'ok';
}

/** The stand-in only compares DOIs. The app uses the same rules as the Duplicates screen. */
function sharedDois(references: ChecklistReferenceData[]) {
  const byDoi = new Map<string, string[]>();
  for (const reference of references) {
    if (!reference.doi) continue;
    const doi = reference.doi.toLowerCase();
    byDoi.set(doi, [...(byDoi.get(doi) ?? []), reference.workId]);
  }
  return [...byDoi]
    .filter(([, ids]) => ids.length > 1)
    .map(([doi, ids]) => ({ ids, reason: `Shared DOI: ${doi}`, certain: true }));
}

const keyOf = (input: LinkInput) => `${input.kind}:${input.value.toLowerCase()}`;

export function createMockChecklist(host: ChecklistHost) {
  const settings = new Map<string, ChecklistPageSettings>();
  let dismissed: ChecklistDismissal[] = [];
  const results = new Map<string, LinkResult>();
  let next = 0;

  const toAsk = (inputs: LinkInput[], alsoWeb: boolean) =>
    inputs.filter((i) => (alsoWeb || i.kind === 'doi') && !results.has(keyOf(i)));

  return {
    data(workspaceId: string, referenceIds: string[], readingListId: string | null): ChecklistData {
      const references = referenceIds.flatMap((id) => host.reference(workspaceId, id) ?? []);
      return {
        references,
        readingList: readingListId ? host.collection(workspaceId, readingListId) : null,
        duplicates: sharedDois(references),
      };
    },
    pageSettings: (pageId: string): ChecklistPageSettings =>
      settings.get(pageId) ?? { readingListId: null, includeSubpages: false },
    savePageSettings(pageId: string, value: ChecklistPageSettings): void {
      settings.set(pageId, value);
    },
    dismissals: (pageIds: string[]): ChecklistDismissal[] =>
      dismissed.filter((d) => pageIds.includes(d.pageId)),
    dismiss(pageId: string, fingerprint: string): string {
      next += 1;
      const id = `checklist-dismissal-${next}`;
      dismissed.push({ id, pageId, fingerprint, reasonCode: 'other', reasonText: null });
      return id;
    },
    /** `false` when the dismissal is not one of the checklist's. */
    undoDismissal(id: string): boolean {
      const before = dismissed.length;
      dismissed = dismissed.filter((d) => d.id !== id);
      return dismissed.length < before;
    },
    results: (inputs: LinkInput[]): LinkResult[] =>
      inputs.flatMap((input) => results.get(keyOf(input)) ?? []),
    plan(inputs: LinkInput[], alsoWeb: boolean): LinkPlan {
      const asked = toAsk(inputs, alsoWeb);
      const web = asked.filter((i) => i.kind === 'web');
      return {
        dois: asked.length - web.length,
        addresses: web.length,
        sites: new Set(web.map((i) => new URL(i.value).host)).size,
        remembered: inputs.filter((i) => results.has(keyOf(i))).length,
        notAsked: 0,
        doisOff: 0,
        addressesOff: 0,
      };
    },
    check(inputs: LinkInput[], alsoWeb: boolean): void {
      for (const input of toAsk(inputs, alsoWeb)) {
        const status: LinkStatus = navigator.onLine ? statusFor(input.value) : 'error';
        results.set(keyOf(input), {
          target: input.value,
          kind: input.kind,
          status,
          httpStatus: null,
          finalUrl: status === 'redirect' ? `${input.value}/new` : null,
          checkedAt: new Date().toISOString(),
        });
      }
    },
  };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AcceptReceipt,
  BudgetState,
  CompareField,
  HostSwitch,
  MaturityView,
  NetHost,
  OpenAlexKeyStatus,
  ResolverSettings,
  ServiceLoad,
  StoredVerification,
  Verdict,
  VerificationPlan,
  VerificationStatus,
} from '@notebarn/core';

/**
 * Reference checks in the browser (no Tauri, no network). The rules here are a small stand-in for
 * the Rust engine, only so the screens can be tested: a title containing "Invented" is flagged as
 * possibly hallucinated, one containing "Altered" has a different year, books and theses are not
 * found, and everything else is verified. The Rust tests prove the real rules.
 */

/** What the mock needs from the mock library. */
export interface IntegrityHost {
  reference(id: string): MockReference | null;
  setReference(id: string, patch: Partial<MockReference>): void;
}

export interface MockReference {
  id: string;
  workspaceId: string;
  title: string;
  itemType: string;
  year: string | null;
  venue: string | null;
  doi: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  extraFields: string | null;
  firstAuthor: string | null;
}

const now = () => new Date().toISOString();

const HOSTS: NetHost[] = (
  [
    ['crossref', 'api.crossref.org', 'crossref', '2026-12-04'],
    ['openalex', 'api.openalex.org', 'openalex', '2026-12-04'],
    ['pubmed', 'eutils.ncbi.nlm.nih.gov', 'pubmed', '2026-12-04'],
    ['arxiv', 'export.arxiv.org', 'arxiv', '2026-12-04'],
    ['doi', 'doi.org', 'doi', ''],
    ['unpaywall', 'api.unpaywall.org', 'unpaywall', ''],
    ['openlibrary', 'openlibrary.org', 'openlibrary', ''],
    ['googlebooks', 'www.googleapis.com', 'googlebooks', ''],
  ] as [string, string, string, string][]
).map(([id, host, key, read]) => ({
  id,
  host,
  limitsKey: key,
  switch: { kind: 'provider', provider: key } as HostSwitch,
  when:
    id === 'openalex'
      ? { kind: 'onActionOrAutomatic', automaticCheck: 'Check my follows while Notebarn is open' }
      : { kind: 'onAction' },
  termsReadOn: read,
}));

HOSTS.push(
  ...(
    [
      ['doaj', 'doaj.org'],
      ['doaj_files', 'doaj-live-journal-csv.s3.amazonaws.com'],
    ] as [string, string][]
  ).map(([id, host]) => ({
    id,
    host,
    limitsKey: null,
    switch: { kind: 'onActionOnly' } as HostSwitch,
    when: { kind: 'onAction' } as NetHost['when'],
    termsReadOn: '2026-12-08',
  })),
  {
    id: 'retraction_list',
    host: 'gitlab.com',
    limitsKey: null,
    switch: { kind: 'schedule' },
    when: {
      kind: 'onActionOrAutomatic',
      automaticCheck: 'Check for retractions while Notebarn is open',
    },
    termsReadOn: '2026-12-04',
  },
  {
    id: 'web_links',
    host: '(the web addresses in your references and pages)',
    limitsKey: null,
    switch: { kind: 'provider', provider: 'web_links' },
    when: { kind: 'onAction' },
    termsReadOn: '',
  },
  {
    id: 'open_access_pdf',
    host: '(the address of the open access PDF)',
    limitsKey: null,
    switch: { kind: 'onActionOnly' },
    when: { kind: 'onAction' },
    termsReadOn: '',
  },
  {
    id: 'connector_pdf',
    host: '(the address of the PDF on a page you save from your browser)',
    limitsKey: null,
    switch: { kind: 'onActionOnly' },
    when: { kind: 'onAction' },
    termsReadOn: '',
  },
  {
    id: 'updates',
    host: 'github.com',
    limitsKey: null,
    switch: { kind: 'updateCheck' },
    when: { kind: 'onActionOrAutomatic', automaticCheck: 'Check for new versions' },
    termsReadOn: '',
  },
  {
    id: 'update_files',
    host: 'release-assets.githubusercontent.com',
    limitsKey: null,
    switch: { kind: 'updateCheck' },
    when: { kind: 'onActionOrAutomatic', automaticCheck: 'Check for new versions' },
    termsReadOn: '',
  },
  {
    id: 'openai',
    host: 'api.openai.com',
    limitsKey: null,
    switch: { kind: 'aiSettings' },
    when: { kind: 'onAction' },
    termsReadOn: '',
  },
);

const defaultSettings = (): ResolverSettings => ({
  contactEmail: '',
  providerEnabled: {
    crossref: true,
    openalex: true,
    arxiv: true,
    pubmed: true,
    openlibrary: true,
    googlebooks: true,
    unpaywall: true,
    doi: true,
    web_links: true,
  },
  providerOrder: [
    'crossref',
    'openalex',
    'arxiv',
    'pubmed',
    'openlibrary',
    'googlebooks',
    'unpaywall',
  ],
  cacheTtlSeconds: BigInt(604800),
  timeoutSeconds: BigInt(10),
});

const OUTSIDE = ['book', 'bookChapter', 'thesis', 'report', 'standard', 'webpage'];

const REASON_CODES = ['i_checked_it', 'not_in_these_services', 'my_own_source', 'other'];

let settings = defaultSettings();
let keySaved = false;
let searchesToday = 0;
const results = new Map<string, StoredVerification>();
const fingerprints = new Map<string, string>();
const dismissals = new Map<string, { referenceId: string; fingerprint: string; active: boolean }>();

const fingerprintOf = (r: MockReference) =>
  [r.title, r.year, r.venue, r.doi, r.volume, r.issue, r.pages, r.firstAuthor]
    .map((v) =>
      (v ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim(),
    )
    .join('|');

function asked(answer: 'answered' | 'switched_off', service: 'crossref' | 'open_alex' | 'pub_med') {
  return { service, how: 'identifier' as const, answer, found: [], fromCache: false };
}

function judge(r: MockReference): Verdict {
  const enabled = (k: string) => settings.providerEnabled[k] !== false;
  const services = (['crossref', 'openalex', 'pubmed'] as const).filter(enabled);
  const askedList = [
    asked(enabled('crossref') ? 'answered' : 'switched_off', 'crossref'),
    asked(enabled('openalex') ? 'answered' : 'switched_off', 'open_alex'),
    asked(enabled('pubmed') ? 'answered' : 'switched_off', 'pub_med'),
  ];
  const base = { similarity: null, fields: [], found: null, asked: askedList, unseen: [] };
  const off = askedList.filter((a) => a.answer === 'switched_off').length;
  if (services.length === 0 || off > 0) {
    const names = askedList
      .filter((a) => a.answer === 'switched_off')
      .map((a) =>
        a.service === 'open_alex' ? 'OpenAlex' : a.service === 'pub_med' ? 'PubMed' : 'Crossref',
      );
    return {
      ...base,
      status: 'could_not_check',
      summary: `Could not check this reference: ${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} switched off in Settings, Online lookups. Nothing is concluded about the reference.`,
      unseen: ['Not finding a record is only meaningful when every service that applies answered.'],
    };
  }
  if (OUTSIDE.includes(r.itemType)) {
    return {
      ...base,
      status: 'not_found',
      summary:
        'No matching record at Crossref, OpenAlex and PubMed. These services often do not list this kind of source. Check it by hand.',
      unseen: ['These services often do not list this kind of source. Check it by hand.'],
    };
  }
  if (/invented/i.test(r.title)) {
    return {
      ...base,
      status: 'possibly_hallucinated',
      summary:
        'Possibly hallucinated: Crossref, OpenAlex and PubMed answered and nothing near this title was found, though it names a journal and a year. This is a flag, not a verdict: check the source by hand.',
    };
  }
  const theirYear = /altered/i.test(r.title) ? String(Number(r.year ?? '2019') + 5) : r.year;
  const different = theirYear !== r.year;
  const fields = [
    {
      field: 'title' as const,
      yours: r.title,
      theirs: r.title,
      outcome: 'same' as const,
      similarity: 1,
      note: null,
    },
    {
      field: 'year' as const,
      yours: r.year,
      theirs: theirYear,
      outcome: different ? ('different' as const) : ('same' as const),
      similarity: null,
      note: null,
    },
    {
      field: 'venue' as const,
      yours: r.venue,
      theirs: r.venue,
      outcome: 'same' as const,
      similarity: 1,
      note: null,
    },
  ];
  return {
    status: different ? 'details_differ' : 'verified',
    summary: different
      ? 'Crossref has the record for its identifier, but the year differs from yours.'
      : 'Found at Crossref. The title, authors and the other details that both sides have agree.',
    similarity: 1,
    fields,
    found: {
      title: r.title,
      authors: [],
      authorsTruncated: false,
      year: theirYear ? Number(theirYear) : null,
      venue: r.venue,
      volume: null,
      issue: null,
      pages: null,
      doi: r.doi,
      arxivId: null,
      pmid: null,
      issns: [],
      itemType: r.itemType,
      source: 'Crossref',
    },
    asked: askedList.map((a, i) => (i === 0 ? { ...a } : { ...a, answer: 'answered' as const })),
    unseen: [],
  };
}

function view(r: MockReference, stored: StoredVerification | undefined): StoredVerification | null {
  if (!stored) return null;
  const current = fingerprintOf(r);
  const outOfDate = current !== fingerprints.get(r.id);
  const active = [...dismissals.entries()].find(
    ([, d]) => d.active && d.referenceId === r.id && d.fingerprint === current,
  );
  const dismissed = Boolean(active) && stored.status !== 'verified';
  return { ...stored, outOfDate, dismissed, dismissalId: dismissed ? (active?.[0] ?? null) : null };
}

export function createMockIntegrity(host: IntegrityHost) {
  return {
    listNetworkHosts: (): NetHost[] => structuredClone(HOSTS),
    getResolverSettings: (): ResolverSettings => structuredClone(settings),
    saveResolverSettings: (next: ResolverSettings): void => {
      settings = structuredClone(next);
    },
    getOpenAlexKeyStatus: (): OpenAlexKeyStatus => ({ saved: keySaved }),
    saveOpenAlexKey: (key: string): OpenAlexKeyStatus => {
      if (key.trim().length < 8) {
        throw new Error(
          "That doesn't look like an OpenAlex key. Copy it again from your OpenAlex account and paste it here.",
        );
      }
      keySaved = true;
      return { saved: true };
    },
    deleteOpenAlexKey: (): OpenAlexKeyStatus => {
      keySaved = false;
      return { saved: false };
    },
    getOpenAlexBudget: (): BudgetState => {
      const allowance = keySaved ? 1 : 0.1;
      const spent = searchesToday * 0.001;
      return {
        day: new Date().toISOString().slice(0, 10),
        allowanceUsd: allowance,
        spentUsd: spent,
        usedFraction: spent / allowance,
        hasKey: keySaved,
        exhausted: false,
        resetsAt: new Date(
          Date.UTC(
            new Date().getUTCFullYear(),
            new Date().getUTCMonth(),
            new Date().getUTCDate() + 1,
          ),
        ).toISOString(),
      };
    },
    getIntegrityMaturity: (): MaturityView[] =>
      [
        'reference_verification',
        'retraction',
        'source_hints',
        'checklist',
        'discovery',
        'follow_feed',
        'passage_support',
        'review_screening',
      ].map((checkId) => ({
        checkId,
        beta: true,
        precision: null,
        recall: null,
        n: null,
        date: null,
      })),

    planVerification(referenceIds: string[], cap = 50): VerificationPlan {
      const refs = referenceIds
        .map((id) => host.reference(id))
        .filter((r): r is MockReference => r !== null);
      const withDoi = refs.filter((r) => r.doi).length;
      const unsettled = Math.ceil(withDoi * 0.15) + Math.ceil((refs.length - withDoi) * 0.3);
      const searches = Math.min(unsettled, cap);
      const allowance = keySaved ? 1 : 0.1;
      const load = (service: string, hostId: string, requests: number): ServiceLoad => ({
        service,
        hostId,
        requests,
        switchedOff: settings.providerEnabled[hostId] === false,
      });
      return {
        references: refs.length,
        withDoi,
        loads: [
          load('Crossref', 'crossref', refs.length),
          load('OpenAlex', 'openalex', Math.ceil(withDoi * 0.15) + searches),
          load('PubMed', 'pubmed', unsettled),
        ].filter((l) => l.requests > 0 || l.switchedOff),
        openalexSearchCap: cap,
        openalexSearchesExpected: searches,
        openalexCostUsd: searches * 0.001,
        openalexShareOfAllowance: (searches * 0.001) / allowance,
        openalexHasKey: keySaved,
        openalexExhausted: false,
        seconds: Math.ceil(refs.length * 1.5),
      };
    },

    /** Runs the whole check at once, as the finished background job would have. */
    check(referenceIds: string[]): void {
      for (const id of referenceIds) {
        const r = host.reference(id);
        if (!r) continue;
        const verdict = judge(r);
        const before = results.get(id);
        if (verdict.status === 'could_not_check' && before) continue;
        searchesToday += verdict.status === 'verified' ? 0 : 1;
        fingerprints.set(id, fingerprintOf(r));
        results.set(id, {
          referenceId: id,
          status: verdict.status,
          similarity: verdict.similarity,
          summary: verdict.summary,
          details: verdict,
          checkedAt: now(),
          outOfDate: false,
          dismissed: false,
          dismissalId: null,
        });
      }
    },
    /** The status of the last check, for the Library column. */
    statusOf(referenceId: string): VerificationStatus | null {
      return results.get(referenceId)?.status ?? null;
    },
    get(referenceId: string): StoredVerification | null {
      const r = host.reference(referenceId);
      return r ? view(r, results.get(referenceId)) : null;
    },
    list(workspaceId: string): StoredVerification[] {
      const out: StoredVerification[] = [];
      for (const [id, stored] of results) {
        const r = host.reference(id);
        if (!r || r.workspaceId !== workspaceId) continue;
        const v = view(r, stored);
        if (v) out.push(v);
      }
      const rank: Record<VerificationStatus, number> = {
        possibly_hallucinated: 0,
        not_found: 1,
        details_differ: 2,
        could_not_check: 3,
        verified: 4,
      };
      return out.sort((a, b) => rank[a.status] - rank[b.status]);
    },
    dismiss(referenceId: string, reasonCode: string): string {
      if (!REASON_CODES.includes(reasonCode)) {
        throw new Error('Choose one of the reasons in the list, or leave the reason empty.');
      }
      const r = host.reference(referenceId);
      if (!r) throw new Error('Reference not found');
      const fingerprint = fingerprintOf(r);
      for (const [id, d] of dismissals) {
        if (d.active && d.referenceId === referenceId && d.fingerprint === fingerprint) return id;
      }
      const id = `dismissal-${dismissals.size + 1}`;
      dismissals.set(id, { referenceId, fingerprint, active: true });
      return id;
    },
    undoDismissal(dismissalId: string): void {
      const d = dismissals.get(dismissalId);
      if (!d) throw new Error('Dismissal not found');
      d.active = false;
    },
    acceptValue(referenceId: string, field: CompareField): AcceptReceipt {
      const r = host.reference(referenceId);
      const stored = results.get(referenceId);
      const found = stored?.details.found;
      if (!r || !found) {
        throw new Error('No public record was found, so there is no value to accept.');
      }
      if (field !== 'year' && field !== 'title' && field !== 'venue' && field !== 'doi') {
        throw new Error('This field cannot be accepted from a service. Edit it by hand.');
      }
      const patch: Partial<MockReference> =
        field === 'year'
          ? { year: found.year === null ? null : String(found.year) }
          : field === 'title'
            ? { title: found.title }
            : field === 'venue'
              ? { venue: found.venue }
              : { doi: found.doi };
      const previous =
        field === 'year'
          ? r.year
          : field === 'title'
            ? r.title
            : field === 'venue'
              ? r.venue
              : r.doi;
      const receipt: AcceptReceipt = {
        referenceId,
        field,
        previousValue: previous,
        previousExtraFields: r.extraFields,
      };
      host.setReference(referenceId, {
        ...patch,
        extraFields: JSON.stringify({
          provenance: { [field]: { source: found.source, acceptedAt: now() } },
        }),
      });
      return receipt;
    },
    undoAcceptValue(receipt: AcceptReceipt): void {
      const key = { year: 'year', title: 'title', venue: 'venue', doi: 'doi' }[
        receipt.field as string
      ];
      if (!key) throw new Error('Nothing was accepted for this field.');
      host.setReference(receipt.referenceId, {
        [key]: receipt.previousValue,
        extraFields: receipt.previousExtraFields,
      } as Partial<MockReference>);
    },
    /** For tests: back to a fresh state. */
    reset(): void {
      settings = defaultSettings();
      keySaved = false;
      searchesToday = 0;
      results.clear();
      fingerprints.clear();
      dismissals.clear();
    },
  };
}

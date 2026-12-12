// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AddedCandidate,
  CollectOutcome,
  CollectStarted,
  CollectStatus,
  Preview,
  RunLimits,
  RunState,
  RunStep,
} from '@notebarn/core';
import { checkSwitches, exclusionState, mockAiControls, modelFor, workspaceOf } from './aiMock';

/**
 * Find and collect in the browser (no Tauri, no network). It follows the order of the real code:
 * switches and plan, one preview for the whole run, then a background run that plans, searches,
 * ranks and fills a candidates table, and can be cancelled. Nothing enters the library until
 * `add` is called. The Rust tests prove the real agent; this lets the screens be tested.
 */

export const LIMITS: RunLimits = {
  maxAiRequests: 4,
  maxSearches: 6,
  resultsPerSearch: 15,
  maxCandidates: 45,
  maxSteps: 12,
};

/** What the mock needs from the mock database and library. */
export interface CollectHost {
  createTable(
    workspaceId: string,
    name: string,
  ): { databaseId: string; columns: Record<string, string> };
  addRow(databaseId: string, values: Record<string, unknown>): string;
  rows(databaseId: string): { id: string; values: Record<string, unknown> }[];
  setRow(rowId: string, values: Record<string, unknown>): void;
  library(workspaceId: string): { id: string; title: string; doi: string | null }[];
  addToLibrary(
    workspaceId: string,
    candidate: { title: string; doi: string | null; year: number; venue: string },
  ): string;
}

interface Candidate {
  title: string;
  authors: string;
  year: number;
  venue: string;
  doi: string | null;
  why: string;
}

/** What OpenAlex "found" in the mock. Plain data, like the Rust fixture. */
const FOUND: Candidate[] = [
  {
    title: 'Later school start times and sleep in adolescents: a randomised trial',
    authors: 'M. Okafor, L. Brandt',
    year: 2023,
    venue: 'Journal of Adolescent Sleep',
    doi: '10.9999/sleep.2024.001',
    why: 'Matches your request on adolescents, school, sleep, start, times.',
  },
  {
    title: 'Melatonin timing in teenagers: a cluster randomised trial',
    authors: 'S. Varga',
    year: 2022,
    venue: 'Chronobiology Reports',
    doi: '10.9999/sleep.2024.002',
    why: 'Matches your request on randomised, trial.',
  },
  {
    title: 'Screen time and bedtime in secondary school pupils',
    authors: 'P. Lindqvist',
    year: 2021,
    venue: 'Education and Health',
    doi: null,
    why: 'Came up in the search for your request.',
  },
];

const STEP_ORDER: RunStep[] = ['planning', 'searching', 'searching', 'ranking', 'finished'];

interface Run {
  id: string;
  jobId: string;
  workspaceId: string;
  databaseId: string;
  columns: Record<string, string>;
  prompt: string;
  startedAt: number;
  cancelledAt: number | null;
  staged: boolean;
  host: CollectHost;
}

interface Pending {
  preview: Preview;
  workspaceId: string;
  prompt: string;
  host: CollectHost;
}

let counter = 0;
let stepMs = 120;
let pending = new Map<string, Pending>();
let runs = new Map<string, Run>();

export const mockAiCollectControls = {
  /** How long each step of the mock run takes, so progress and cancel can be seen. */
  setStepMs(ms: number) {
    stepMs = ms;
  },
  runCount: () => runs.size,
  reset() {
    counter = 0;
    stepMs = 120;
    pending = new Map();
    runs = new Map();
  },
};

function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

function problem(code: string, message: string) {
  return { code, message, recoverable: true, suggestion: null };
}

function begin(workspaceId: string, prompt: string, host: CollectHost): CollectStarted {
  const name = `Candidates: ${prompt.slice(0, 48)}`;
  const { databaseId, columns } = host.createTable(workspaceId, name);
  const run: Run = {
    id: nextId('run'),
    jobId: nextId('job'),
    workspaceId,
    databaseId,
    columns,
    prompt,
    startedAt: Date.now(),
    cancelledAt: null,
    staged: false,
    host,
  };
  runs.set(run.id, run);
  return { runId: run.id, jobId: run.jobId, databaseId };
}

/** The id of a column of the candidates table. */
function col(run: Run, name: string): string {
  const id = run.columns[name];
  if (!id) throw problem('AI_INVALID', 'That table is no longer available.');
  return id;
}

function stepsDone(run: Run): number {
  const now = run.cancelledAt ?? Date.now();
  return Math.min(STEP_ORDER.length, Math.floor((now - run.startedAt) / stepMs));
}

function stage(run: Run) {
  if (run.staged) return;
  run.staged = true;
  const library = run.host.library(run.workspaceId);
  for (const c of FOUND) {
    const inLibrary = library.some(
      (item) => (c.doi && item.doi === c.doi) || item.title.toLowerCase() === c.title.toLowerCase(),
    );
    run.host.addRow(run.databaseId, {
      [col(run, 'Title')]: c.title,
      [col(run, 'Authors')]: c.authors,
      [col(run, 'Year')]: c.year,
      [col(run, 'Venue')]: c.venue,
      [col(run, 'DOI')]: c.doi ?? '',
      [col(run, 'Source')]: 'OpenAlex',
      [col(run, 'Why suggested')]: c.why,
      [col(run, 'Status')]: 'Proposed',
      [col(run, 'In library')]: inLibrary,
    });
  }
}

function statusOf(run: Run): CollectStatus {
  const done = stepsDone(run);
  const cancelled = run.cancelledAt !== null;
  const finished = done >= STEP_ORDER.length - 1;
  if (finished && !cancelled) stage(run);
  const state: RunState = cancelled ? 'cancelled' : finished ? 'done' : 'running';
  const step: RunStep = cancelled ? 'finished' : (STEP_ORDER[done] ?? 'finished');
  return {
    runId: run.id,
    jobId: run.jobId,
    databaseId: run.databaseId,
    prompt: run.prompt,
    state,
    step,
    stepsDone: Math.min(done, LIMITS.maxSteps),
    maxSteps: LIMITS.maxSteps,
    searchesDone: Math.max(0, Math.min(2, done - 1)),
    searchesTotal: done >= 1 ? 2 : 0,
    candidatesFound: done >= 3 ? FOUND.length : 0,
    candidatesStaged: run.staged ? FOUND.length : 0,
    aiRequests: done >= 3 ? 2 : done >= 1 ? 1 : 0,
    maxAiRequests: LIMITS.maxAiRequests,
    inputTokens: done >= 3 ? 2400 : done >= 1 ? 600 : 0,
    outputTokens: done >= 3 ? 700 : done >= 1 ? 120 : 0,
    note: cancelled ? 'You stopped this run. What it had found so far is kept.' : null,
  };
}

function previewFor(prompt: string, model: string, omitted: number): Preview {
  return {
    id: nextId('collect-preview'),
    feature: 'collect',
    model,
    sources: [
      {
        kind: 'OpenAlex results',
        title: 'Titles and abstracts of up to 45 public papers',
        detail: 'Sent in later requests, never your library',
        characters: 0,
      },
    ],
    words: `Find papers for: ${prompt}\n\nThis run makes at most ${LIMITS.maxAiRequests} AI requests, searches OpenAlex at most ${LIMITS.maxSearches} times and proposes at most ${LIMITS.maxCandidates} papers. Nothing is added to your library until you choose.`,
    omittedCount: omitted,
    estimatedTokens: 4200,
    exactText: `===== Request 1 =====\nRequest: ${prompt}\n\n===== Later requests =====\nLater requests (at most ${LIMITS.maxAiRequests - 1}) carry the titles and abstracts OpenAlex returned, never your library.`,
  };
}

export const mockAiCollect = {
  async start(
    workspaceId: string,
    prompt: string,
    seedReferenceIds: string[],
    host: CollectHost,
  ): Promise<CollectOutcome> {
    mockAiControls.calls.push('start_collect_run');
    await checkSwitches(workspaceId);
    const words = prompt.trim();
    if (!words) {
      throw problem('AI_INVALID', 'Describe the papers you are looking for first.');
    }
    const omitted = seedReferenceIds.filter(
      (id) => exclusionState('reference', id).coveredBy,
    ).length;
    const settings = workspaceOf(workspaceId);
    if (settings.skipPreview) {
      return { status: 'started', run: begin(workspaceId, words, host) };
    }
    const preview = previewFor(words, modelFor(settings), omitted);
    pending.set(preview.id, { preview, workspaceId, prompt: words, host });
    return { status: 'needs_consent', preview, limits: LIMITS };
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<CollectStarted> {
    mockAiControls.calls.push('confirm_collect_run');
    const found = pending.get(previewId);
    if (!found) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'That preview is no longer available. Start the run again.',
      );
    }
    pending.delete(previewId);
    if (dontAskAgain) workspaceOf(found.workspaceId).skipPreview = true;
    return begin(found.workspaceId, found.prompt, found.host);
  },

  cancelPreview(previewId: string) {
    pending.delete(previewId);
  },

  cancelRun(jobId: string) {
    for (const run of runs.values()) {
      if (
        run.jobId === jobId &&
        run.cancelledAt === null &&
        stepsDone(run) < STEP_ORDER.length - 1
      ) {
        run.cancelledAt = Date.now();
      }
    }
  },

  async status(runId: string): Promise<CollectStatus> {
    const run = runs.get(runId);
    if (!run) throw problem('AI_INVALID', 'That run is no longer available.');
    return statusOf(run);
  },

  async list(workspaceId: string): Promise<CollectStatus[]> {
    return [...runs.values()]
      .filter((r) => r.workspaceId === workspaceId)
      .map(statusOf)
      .reverse();
  },

  async add(workspaceId: string, databaseId: string, rowIds: string[]): Promise<AddedCandidate[]> {
    const run = [...runs.values()].find((r) => r.databaseId === databaseId);
    if (!run) throw problem('AI_INVALID', 'That table is no longer available.');
    const out: AddedCandidate[] = [];
    for (const rowId of rowIds) {
      const row = run.host.rows(databaseId).find((r) => r.id === rowId);
      if (!row) {
        out.push({ rowId, outcome: 'failed', referenceId: null, message: 'That row is gone.' });
        continue;
      }
      const title = String(row.values[col(run, 'Title')] ?? '');
      const doi = String(row.values[col(run, 'DOI')] ?? '') || null;
      const existing = run.host
        .library(workspaceId)
        .find((i) => (doi && i.doi === doi) || i.title.toLowerCase() === title.toLowerCase());
      if (existing) {
        run.host.setRow(rowId, { [col(run, 'In library')]: true });
        out.push({ rowId, outcome: 'already_in_library', referenceId: existing.id, message: null });
        continue;
      }
      const id = run.host.addToLibrary(workspaceId, {
        title,
        doi,
        year: Number(row.values[col(run, 'Year')] ?? 0),
        venue: String(row.values[col(run, 'Venue')] ?? ''),
      });
      run.host.setRow(rowId, {
        [col(run, 'In library')]: true,
        [col(run, 'Status')]: 'Added',
      });
      out.push({ rowId, outcome: 'added', referenceId: id, message: null });
    }
    return out;
  },

  async dismiss(databaseId: string, rowIds: string[]): Promise<number> {
    const run = [...runs.values()].find((r) => r.databaseId === databaseId);
    if (!run) return 0;
    let changed = 0;
    for (const rowId of rowIds) {
      const row = run.host.rows(databaseId).find((r) => r.id === rowId);
      if (row && row.values[col(run, 'Status')] === 'Proposed') {
        run.host.setRow(rowId, { [col(run, 'Status')]: 'Dismissed' });
        changed += 1;
      }
    }
    return changed;
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_collect_mock: typeof mockAiCollectControls }
  ).__notebarn_ai_collect_mock = mockAiCollectControls;
}

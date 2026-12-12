// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CellOutcome,
  CellPassage,
  CellPlanState,
  CellProvenance,
  CellRef,
  FillOutcome,
  FillPlan,
  FillStatus,
  PlannedRow,
  Preview,
  ProvenanceState,
  RowState,
  RowStatus,
} from '@notebarn/core';
import { mockAiChatControls } from './aiChatMock';
import { checkSwitches, exclusionState, mockAiControls, modelFor, workspaceOf } from './aiMock';
import { sameValue } from './matrixProvenance';

/**
 * Filling a literature-review matrix in the browser (no Tauri, no network). It follows the order
 * of the real code: switches and plan, the "No AI" flag, one preview for the whole batch, then a
 * background job that works through the papers one at a time and can be cancelled. The Rust tests
 * prove the real thing; this lets the screens be tested.
 */

/** What the mock needs from the mock database. */
export interface MatrixHost {
  properties(databaseId: string): { id: string; name: string; propertyType: string }[];
  rows(databaseId: string): { id: string; values: Record<string, unknown> }[];
  setValue(rowId: string, propertyId: string, value: unknown): void;
}

const NOT_REPORTED = 'Not reported in the paper';
const QUESTIONS: Record<string, string> = {
  'Research question': 'What research question does the paper ask?',
  Methodology: 'What methods did the study use?',
  'Sample size': 'How many participants did the study have?',
  'Key findings': 'What are the main findings?',
  Limitations: 'What limitations do the authors name?',
};

interface Job {
  id: string;
  databaseId: string;
  workspaceId: string;
  state: string;
  rows: RowStatus[];
  paperOf: Map<string, string>;
  message: string | null;
}

interface PendingFill {
  preview: Preview;
  workspaceId: string;
  databaseId: string;
  plan: FillPlan;
  host: MatrixHost;
}

interface Stored extends CellProvenance {
  previous: unknown;
  hasPrevious: boolean;
}

let counter = 0;
let stepMs = 120;
let pending = new Map<string, PendingFill>();
let jobs = new Map<string, Job>();
let provenance = new Map<string, Stored>();

export const mockAiMatrixControls = {
  /** How long the mock "model" takes for each paper, so progress and cancel can be seen. */
  setStepMs(ms: number) {
    stepMs = ms;
  },
  /** The jobs started, for tests. */
  jobCount: () => jobs.size,
  reset() {
    counter = 0;
    stepMs = 120;
    pending = new Map();
    jobs = new Map();
    provenance = new Map();
  },
};

function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

function pagesOf(referenceId: string) {
  return mockAiChatControls
    .library()
    .filter((p) => p.referenceId === referenceId)
    .sort((a, b) => a.pageNumber - b.pageNumber);
}

function firstSentence(text: string): string {
  const match = /^.*?[.!?](\s|$)/.exec(text);
  return (match ? match[0] : text).trim().slice(0, 240);
}

function liveRecord(rowId: string, propertyId: string): Stored | undefined {
  return provenance.get(`${rowId}:${propertyId}`);
}

function buildPlan(
  databaseId: string,
  propertyIds: string[],
  rowIds: string[] | null,
  replace: CellRef[],
  host: MatrixHost,
): { plan: FillPlan; papers: Map<string, string> } {
  const properties = host.properties(databaseId);
  const citation = properties.find((p) => p.propertyType === 'citation');
  const columns = propertyIds.map((id) => {
    const property = properties.find((p) => p.id === id);
    if (!property || !['text', 'number'].includes(property.propertyType)) {
      throw {
        code: 'AI_INVALID',
        message:
          'Only text and number columns can be filled. Relevance and Reference are always yours to fill in.',
      };
    }
    return property;
  });
  const papers = new Map<string, string>();
  const rows: PlannedRow[] = [];
  let requests = 0;
  let cellsToFill = 0;
  let cellsKept = 0;
  for (const row of host.rows(databaseId)) {
    if (rowIds && !rowIds.includes(row.id)) continue;
    const referenceId = citation ? row.values[citation.id] : null;
    const title = String(
      row.values[properties.find((p) => p.propertyType === 'title')?.id ?? ''] ?? 'Untitled',
    );
    let rowState: CellPlanState | null = null;
    let pages: string | null = null;
    if (typeof referenceId !== 'string' || !referenceId) rowState = 'no_paper';
    else if (exclusionState('reference', referenceId).coveredBy) rowState = 'marked_no_ai';
    else if (pagesOf(referenceId).length === 0) rowState = 'no_pdf';
    else {
      papers.set(row.id, referenceId);
      const found = pagesOf(referenceId);
      pages = found.length === 1 ? 'page 1' : `pages 1 to ${found.length}`;
    }
    let asks = 0;
    const cells = columns.map((column) => {
      if (rowState) return { propertyId: column.id, name: column.name, state: rowState };
      const value = row.values[column.id];
      const record = liveRecord(row.id, column.id);
      const own = value !== null && value !== undefined && value !== '';
      const aiValue = record && sameValue(record.value, value);
      const chosen = replace.some((r) => r.rowId === row.id && r.propertyId === column.id);
      let state: CellPlanState = 'fill';
      if (own && !(aiValue && record?.state === 'unconfirmed')) {
        state = chosen ? 'replace' : 'keeps_value';
      }
      if (state === 'keeps_value') cellsKept += 1;
      else {
        cellsToFill += 1;
        asks += 1;
      }
      return { propertyId: column.id, name: column.name, state };
    });
    if (asks === 0) papers.delete(row.id);
    else requests += 1;
    rows.push({ rowId: row.id, title, pages: asks > 0 ? pages : null, cells });
  }
  return { plan: { databaseId, rows, requests, cellsToFill, cellsKept }, papers };
}

function statusOf(job: Job): FillStatus {
  const done = job.rows.filter((r) => r.state !== 'waiting').length;
  return {
    jobId: job.id,
    databaseId: job.databaseId,
    state: job.state,
    progress: job.rows.length === 0 ? 1 : done / job.rows.length,
    rows: job.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c })) })),
    message: job.message,
  };
}

function start(workspaceId: string, databaseId: string, plan: FillPlan, host: MatrixHost): string {
  const id = nextId('matrix-job');
  const model = modelFor(workspaceOf(workspaceId));
  const rows: RowStatus[] = plan.rows
    .filter((row) => row.cells.some((c) => c.state === 'fill' || c.state === 'replace'))
    .map((row) => ({
      rowId: row.rowId,
      title: row.title,
      state: 'waiting' as RowState,
      message: null,
      cells: row.cells
        .filter((c) => c.state === 'fill' || c.state === 'replace')
        .map((c) => ({ propertyId: c.propertyId, outcome: 'kept' as CellOutcome, message: null })),
    }));
  const skipped: RowStatus[] = plan.rows
    .filter((row) => !row.cells.some((c) => c.state === 'fill' || c.state === 'replace'))
    .filter((row) => row.cells.some((c) => c.state === 'no_pdf' || c.state === 'marked_no_ai'))
    .map((row) => {
      const state = row.cells[0]?.state;
      return {
        rowId: row.rowId,
        title: row.title,
        state: 'skipped' as RowState,
        message: state === 'marked_no_ai' ? 'Marked No AI' : 'No PDF to read',
        cells: [],
      };
    });
  const job: Job = {
    id,
    databaseId,
    workspaceId,
    state: 'running',
    rows: [...rows, ...skipped],
    paperOf: new Map(),
    message: null,
  };
  jobs.set(id, job);
  const replaceKeys = new Set(
    plan.rows.flatMap((row) =>
      row.cells.filter((c) => c.state === 'replace').map((c) => `${row.rowId}:${c.propertyId}`),
    ),
  );
  const properties = host.properties(databaseId);

  const step = () => {
    if (job.state !== 'running') return;
    const next = job.rows.find((r) => r.state === 'waiting');
    if (!next) {
      job.state = 'completed';
      return;
    }
    const planned = plan.rows.find((r) => r.rowId === next.rowId);
    const referenceId = host.rows(databaseId).find((r) => r.id === next.rowId)?.values[
      properties.find((p) => p.propertyType === 'citation')?.id ?? ''
    ];
    const pages = typeof referenceId === 'string' ? pagesOf(referenceId) : [];
    // The flag can change after the preview: it is checked again just before sending.
    if (typeof referenceId === 'string' && exclusionState('reference', referenceId).coveredBy) {
      next.state = 'skipped';
      next.message = 'Marked No AI';
      setTimeout(step, stepMs);
      return;
    }
    mockAiControls.sent.push({
      model,
      text: pages.map((p) => p.quote).join('\n'),
    });
    mockAiControls.calls.push('matrix_request');
    for (const cell of next.cells) {
      const property = properties.find((p) => p.id === cell.propertyId);
      const asked = planned?.cells.find((c) => c.propertyId === cell.propertyId);
      if (!property || !asked) continue;
      const first = pages[0];
      let value: unknown = null;
      let passage: CellPassage | null = null;
      if (property.propertyType === 'number') {
        const hit = pages
          .map((p) => ({ p, m: /(\d+)\s+(participants|subjects)/i.exec(p.quote) }))
          .find((x) => x.m);
        if (hit?.m) {
          value = Number(hit.m[1]);
          passage = {
            attachmentId: hit.p.attachmentId,
            referenceId: hit.p.referenceId,
            page: hit.p.pageNumber,
            charStart: hit.m.index,
            charEnd: hit.m.index + hit.m[0].length,
            anchor: { exact: hit.m[0], prefix: '', suffix: '' },
          };
        }
      } else if (first) {
        value = firstSentence(first.quote);
        passage = {
          attachmentId: first.attachmentId,
          referenceId: first.referenceId,
          page: first.pageNumber,
          charStart: 0,
          charEnd: String(value).length,
          anchor: { exact: String(value), prefix: '', suffix: '' },
        };
      }
      const key = `${next.rowId}:${property.id}`;
      const current = host.rows(databaseId).find((r) => r.id === next.rowId)?.values[property.id];
      const earlier = provenance.get(key);
      const replaced = replaceKeys.has(key);
      const previous = replaced ? current : earlier?.hasPrevious ? earlier.previous : null;
      provenance.set(key, {
        id: nextId('prov'),
        rowId: next.rowId,
        propertyId: property.id,
        value,
        passages: passage ? [passage] : [],
        model,
        state: 'unconfirmed',
        note: value === null ? NOT_REPORTED : null,
        replaced: replaced || Boolean(earlier?.replaced),
        updatedAt: new Date().toISOString(),
        previous,
        hasPrevious: replaced || Boolean(earlier?.hasPrevious),
      });
      if (value !== null) host.setValue(next.rowId, property.id, value);
      cell.outcome = value === null ? 'not_reported' : 'filled';
    }
    next.state = 'done';
    setTimeout(step, stepMs);
  };
  setTimeout(step, stepMs);
  return id;
}

function previewFor(plan: FillPlan, model: string, papers: Map<string, string>): Preview {
  const sent = plan.rows.filter((r) => papers.has(r.rowId));
  const exactText = sent
    .map((row, i) => {
      const pages = pagesOf(papers.get(row.rowId) ?? '');
      const asked = row.cells
        .filter((c) => c.state === 'fill' || c.state === 'replace')
        .map((c, n) => `[c${n + 1}] ${c.name}: ${QUESTIONS[c.name] ?? `${c.name}?`}`);
      return [
        `===== Request ${i + 1} of ${sent.length} =====`,
        'SOURCE-PASSAGES-START-mock',
        ...pages.map((p, n) => `[p${n}] ${p.item}, page ${p.pageNumber}\n${p.quote}`),
        'SOURCE-PASSAGES-END-mock',
        'Task:',
        ...asked,
      ].join('\n');
    })
    .join('\n\n');
  return {
    id: nextId('matrix-preview'),
    feature: 'matrix',
    model,
    sources: sent.map((row) => ({
      kind: 'Paper',
      title: row.title,
      detail: row.pages ?? '',
      characters: pagesOf(papers.get(row.rowId) ?? '').reduce((n, p) => n + p.quote.length, 0),
    })),
    words: `Fill ${plan.cellsToFill} cell${plan.cellsToFill === 1 ? '' : 's'} from ${sent.length} paper${sent.length === 1 ? '' : 's'}`,
    omittedCount: 0,
    estimatedTokens: Math.ceil(exactText.length / 4),
    exactText,
  };
}

export const mockAiMatrix = {
  /** What a fill would do, worked out locally with nothing sent. */
  previewPlan(
    databaseId: string,
    propertyIds: string[],
    rowIds: string[] | null,
    replace: CellRef[],
    host: MatrixHost,
  ): FillPlan {
    mockAiControls.calls.push('preview_matrix_plan');
    return buildPlan(databaseId, propertyIds, rowIds, replace, host).plan;
  },

  async plan(
    workspaceId: string,
    databaseId: string,
    propertyIds: string[],
    rowIds: string[] | null,
    replace: CellRef[],
    host: MatrixHost,
  ): Promise<FillOutcome> {
    mockAiControls.calls.push('plan_matrix_fill');
    await checkSwitches(workspaceId);
    const { plan, papers } = buildPlan(databaseId, propertyIds, rowIds, replace, host);
    if (plan.requests === 0) return { status: 'nothing_to_fill', plan };
    const settings = workspaceOf(workspaceId);
    if (settings.skipPreview) {
      return {
        status: 'started',
        plan,
        jobId: start(workspaceId, databaseId, plan, host),
      };
    }
    const preview = previewFor(plan, modelFor(settings), papers);
    pending.set(preview.id, { preview, workspaceId, databaseId, plan, host });
    return { status: 'needs_consent', plan, preview };
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<string> {
    mockAiControls.calls.push('confirm_matrix_fill');
    const found = pending.get(previewId);
    if (!found) {
      throw {
        code: 'AI_PREVIEW_EXPIRED',
        message: 'That preview is no longer available. Start the fill again.',
      };
    }
    pending.delete(previewId);
    if (dontAskAgain) workspaceOf(found.workspaceId).skipPreview = true;
    return start(found.workspaceId, found.databaseId, found.plan, found.host);
  },

  cancelPreview(previewId: string) {
    pending.delete(previewId);
  },

  cancelJob(jobId: string) {
    const job = jobs.get(jobId);
    if (job && job.state === 'running') job.state = 'cancelled';
  },

  async status(jobId: string): Promise<FillStatus> {
    const job = jobs.get(jobId);
    if (!job) {
      throw { code: 'AI_INVALID', message: 'That fill is no longer available.' };
    }
    return statusOf(job);
  },

  async list(databaseId: string, host: MatrixHost): Promise<CellProvenance[]> {
    const rows = new Set(host.rows(databaseId).map((r) => r.id));
    return [...provenance.values()]
      .filter((p) => rows.has(p.rowId))
      .map(({ previous: _p, hasPrevious: _h, ...rest }) => ({ ...rest }));
  },

  async setState(id: string, state: ProvenanceState): Promise<CellProvenance> {
    const found = [...provenance.values()].find((p) => p.id === id);
    if (!found) throw { code: 'AI_INVALID', message: 'That cell has no AI source any more.' };
    found.state = state;
    const { previous: _p, hasPrevious: _h, ...rest } = found;
    return { ...rest };
  },

  async confirmRow(rowId: string, host: MatrixHost, databaseId: string): Promise<CellProvenance[]> {
    const row = host.rows(databaseId).find((r) => r.id === rowId);
    const changed: CellProvenance[] = [];
    for (const record of provenance.values()) {
      if (record.rowId !== rowId || record.state === 'confirmed') continue;
      if (record.value === null) continue;
      if (!row || !sameValue(row.values[record.propertyId], record.value)) continue;
      record.state = 'confirmed';
      const { previous: _p, hasPrevious: _h, ...rest } = record;
      changed.push({ ...rest });
    }
    return changed;
  },

  async undoFill(id: string, host: MatrixHost, databaseId: string): Promise<unknown> {
    const entry = [...provenance.entries()].find(([, p]) => p.id === id);
    if (!entry) throw { code: 'AI_INVALID', message: 'That cell has no AI source any more.' };
    const [key, record] = entry;
    const row = host.rows(databaseId).find((r) => r.id === record.rowId);
    if (!row || !sameValue(row.values[record.propertyId], record.value)) return undefined;
    const restored = record.hasPrevious ? record.previous : null;
    host.setValue(record.rowId, record.propertyId, restored);
    provenance.delete(key);
    return restored;
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_matrix_mock: typeof mockAiMatrixControls }
  ).__notebarn_ai_matrix_mock = mockAiMatrixControls;
}

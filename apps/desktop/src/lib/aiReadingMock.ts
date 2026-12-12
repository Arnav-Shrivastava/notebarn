// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AddCitedResult,
  ChatPassage,
  CitedLookup,
  CitedWork,
  ExplainSource,
  ListedReference,
  Preview,
  ReadingOutcome,
  ReadingPart,
  ReadingTask,
} from '@notebarn/core';
import { mockAiChatControls } from './aiChatMock';
import {
  checkSwitches,
  exclusionState,
  mockAiControls,
  modelFor,
  problem,
  workspaceOf,
} from './aiMock';

/**
 * Reading help in the browser (no Tauri, no network). It follows the order of the real code: the
 * switches and the plan, the "No AI" flag, then the preview, and it records what would have been
 * sent. The Rust tests prove the real thing; this lets the screens be tested.
 */

/** How many characters of a page either side of a selection are sent to explain it. */
const CONTEXT_CHARS = 600;

interface Pending {
  preview: Preview;
  workspaceId: string;
  run: (model: string) => ReadingOutcome;
}

let pending = new Map<string, Pending>();
let counter = 0;
let parts = 1;
let listedEntries: ListedReference[] = [];
let cited = new Map<string, CitedLookup>();
let added = new Map<string, string>();
const library = new Map<string, string>();

const MAIN_CITED: CitedWork[] = [
  {
    key: 'W1',
    title: 'Conflict-free replicated data types',
    authors: ['Marc Shapiro', 'Nuno Preguica'],
    year: 2011,
    doi: '10.1007/978-3-642-24550-3_29',
    from: 'open_alex',
  },
  {
    key: 'W2',
    title: 'Sleep and memory consolidation in adults',
    authors: ['Ada Lovelace'],
    year: 2019,
    doi: null,
    from: 'open_alex',
  },
];

export const mockAiReadingControls = {
  /** Make a paper take this many requests to read. */
  setParts(count: number) {
    parts = count;
  },
  /** What the model finds when it reads a paper's own reference list. */
  setListedEntries(entries: ListedReference[]) {
    listedEntries = entries;
  },
  /** Replace the answer for "what this paper cites" for one paper. */
  setCited(referenceId: string, lookup: CitedLookup) {
    cited.set(referenceId, lookup);
  },
  /** The titles added to the library from a cited list. */
  addedTitles: () => [...added.values()],
  reset() {
    pending = new Map();
    counter = 0;
    parts = 1;
    listedEntries = [];
    cited = new Map();
    added = new Map();
    library.clear();
  },
};

function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

function firstSentence(text: string): string {
  const match = /^.*?[.!?](\s|$)/.exec(text);
  return (match ? match[0] : text).trim().slice(0, 240);
}

interface Page {
  referenceId: string;
  attachmentId: string;
  item: string;
  pageNumber: number;
  text: string;
}

function pagesOf(attachmentId: string): Page[] {
  const byPage = new Map<number, Page>();
  for (const seed of mockAiChatControls.library()) {
    if (seed.attachmentId !== attachmentId) continue;
    const existing = byPage.get(seed.pageNumber);
    if (existing) existing.text = `${existing.text} ${seed.quote}`;
    else
      byPage.set(seed.pageNumber, {
        referenceId: seed.referenceId,
        attachmentId,
        item: seed.item,
        pageNumber: seed.pageNumber,
        text: seed.quote,
      });
  }
  return [...byPage.values()].sort((a, b) => a.pageNumber - b.pageNumber);
}

function passageOf(page: Page, id: string): ChatPassage {
  return {
    id,
    sourceType: 'pdf_pages',
    sourceId: page.attachmentId,
    referenceId: page.referenceId,
    attachmentId: page.attachmentId,
    pageNumber: page.pageNumber,
    charStart: null,
    charEnd: null,
    quote: page.text,
    score: 1,
    sent: true,
    item: page.item,
    highlight: null,
  };
}

function guardPaper(attachmentId: string, found: Page[]) {
  const first = found[0];
  if (!first) {
    throw problem(
      'AI_INVALID',
      'This file has no text yet, so there is nothing to read. If it is a scan, read its pages first.',
    );
  }
  const state = exclusionState('reference', first.referenceId);
  if (state.coveredBy) {
    throw problem(
      'AI_NO_AI_FLAG',
      `This is marked No AI, so reading help can't use it. ${state.reason}.`,
    );
  }
  return attachmentId;
}

function previewFor(
  feature: string,
  model: string,
  rows: { kind: string; title: string; detail: string; text: string }[],
  words: string,
  system: string,
): Preview {
  const exactText = [
    '[system]',
    system,
    '',
    '[user]',
    'SOURCE-PASSAGES-START-mock',
    ...rows.map((r, i) => `[p${i}] ${r.title}, ${r.detail}\n${r.text}`),
    'SOURCE-PASSAGES-END-mock',
    words,
  ].join('\n');
  return {
    id: nextId('reading-preview'),
    feature,
    model,
    sources: rows.map((r) => ({
      kind: r.kind,
      title: r.title,
      detail: r.detail,
      characters: r.text.length,
    })),
    words,
    omittedCount: 0,
    estimatedTokens: Math.ceil(exactText.length / 4),
    exactText,
  };
}

/** Sends now when the person chose "don't ask again", otherwise waits for the preview. */
async function offer(
  workspaceId: string,
  model: string,
  preview: Preview,
  run: Pending['run'],
  part: number,
  total: number,
): Promise<ReadingOutcome> {
  if (workspaceOf(workspaceId).skipPreview) {
    mockAiControls.calls.push('reading_request');
    return run(model);
  }
  pending.set(preview.id, { preview, workspaceId, run });
  return { status: 'needs_consent', preview, part, parts: total };
}

export const mockAiReading = {
  async run(
    workspaceId: string,
    attachmentId: string,
    task: ReadingTask,
    part: number,
    firstPage: number | null,
    lastPage: number | null,
  ): Promise<ReadingOutcome> {
    mockAiControls.calls.push('run_reading_help');
    if (task === 'explain') throw problem('AI_INVALID', 'Choose text to explain.');
    await checkSwitches(workspaceId);
    const all = pagesOf(attachmentId);
    guardPaper(attachmentId, all);
    const chosen = all.filter(
      (p) =>
        (firstPage === null || p.pageNumber >= firstPage) &&
        (lastPage === null || p.pageNumber <= lastPage),
    );
    const model = modelFor(workspaceOf(workspaceId));
    const words = parts > 1 ? `${task}: request ${part + 1} of ${parts}` : `Task: ${task}.`;
    const preview = previewFor(
      'reading',
      model,
      chosen.map((p) => ({
        kind: 'File',
        title: p.item,
        detail: `page ${p.pageNumber}`,
        text: p.text,
      })),
      words,
      'You read pages of one paper and report only what they say, citing them.',
    );
    const run: Pending['run'] = (usedModel) => {
      const flagged = exclusionState('reference', chosen[0]?.referenceId ?? '');
      if (flagged.coveredBy) {
        throw problem(
          'AI_PREVIEW_CHANGED',
          'What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.',
        );
      }
      const passages = chosen.map((p, i) => passageOf(p, nextId(`rp${i}`)));
      const result: ReadingPart = {
        task,
        part,
        parts,
        firstPage: chosen[0]?.pageNumber ?? 1,
        lastPage: chosen[chosen.length - 1]?.pageNumber ?? 1,
        items: passages.slice(0, 4).map((p) => ({
          text: firstSentence(p.quote),
          passageIds: [p.id],
        })),
        passages,
        dropped: 0,
        declined: null,
        model: usedModel,
      };
      return { status: 'done', part: result };
    };
    return offer(workspaceId, model, preview, run, part, parts);
  },

  async explain(
    workspaceId: string,
    source: ExplainSource,
    selection: string,
  ): Promise<ReadingOutcome> {
    mockAiControls.calls.push('explain_selection');
    const text = selection.trim();
    if (!text) throw problem('AI_INVALID', 'Select some text to explain first.');
    await checkSwitches(workspaceId);
    let page: Page;
    let pageText: string;
    if (source.kind === 'reader') {
      const found = pagesOf(source.attachmentId).find((p) => p.pageNumber === source.pageNumber);
      if (!found) throw problem('AI_INVALID', 'This page has no text to explain from.');
      guardPaper(source.attachmentId, [found]);
      page = found;
      pageText = found.text;
    } else {
      const state = exclusionState('page', source.pageId);
      if (state.coveredBy) {
        throw problem(
          'AI_NO_AI_FLAG',
          `This is marked No AI, so explanations can't use it. ${state.reason}.`,
        );
      }
      pageText = library.get(source.pageId) ?? text;
      page = {
        referenceId: '',
        attachmentId: source.pageId,
        item: 'This page',
        pageNumber: 1,
        text: pageText,
      };
    }
    const at = pageText.indexOf(text);
    const window =
      at < 0
        ? pageText.slice(0, 4000)
        : pageText.slice(Math.max(0, at - CONTEXT_CHARS), at + text.length + CONTEXT_CHARS);
    const model = modelFor(workspaceOf(workspaceId));
    const preview = previewFor(
      'explain',
      model,
      [
        {
          kind: source.kind === 'reader' ? 'File' : 'Page',
          title: page.item,
          detail: `page ${page.pageNumber}`,
          text: window,
        },
      ],
      `Explain: ${text}`,
      'You explain a passage in plain words, using only the page around it.',
    );
    const run: Pending['run'] = (usedModel) => {
      const passage = passageOf({ ...page, text: window }, nextId('rp'));
      return {
        status: 'done',
        part: {
          task: 'explain',
          part: 0,
          parts: 1,
          firstPage: page.pageNumber,
          lastPage: page.pageNumber,
          items: [
            {
              text: `In plain words: ${firstSentence(text)}`,
              passageIds: [passage.id],
            },
          ],
          passages: [passage],
          dropped: 0,
          declined: null,
          model: usedModel,
        },
      };
    };
    return offer(workspaceId, model, preview, run, 0, 1);
  },

  async extract(workspaceId: string, attachmentId: string): Promise<ReadingOutcome> {
    mockAiControls.calls.push('extract_cited_references');
    await checkSwitches(workspaceId);
    const all = pagesOf(attachmentId);
    guardPaper(attachmentId, all);
    const last = all[all.length - 1];
    const model = modelFor(workspaceOf(workspaceId));
    const preview = previewFor(
      'references',
      model,
      all.slice(-1).map((p) => ({
        kind: 'File',
        title: p.item,
        detail: `page ${p.pageNumber}`,
        text: p.text,
      })),
      'Read the reference list.',
      'You copy the reference list at the end of a paper into entries.',
    );
    const run: Pending['run'] = (usedModel) => ({
      status: 'entries',
      entries: listedEntries,
      firstPage: last?.pageNumber ?? 1,
      lastPage: last?.pageNumber ?? 1,
      model: usedModel,
    });
    return offer(workspaceId, model, preview, run, 0, 1);
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<ReadingOutcome> {
    mockAiControls.calls.push('confirm_reading_help');
    const entry = pending.get(previewId);
    if (!entry) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'This preview is no longer available. Start the action again to see what will be sent.',
      );
    }
    pending.delete(previewId);
    await checkSwitches(entry.workspaceId);
    if (dontAskAgain) workspaceOf(entry.workspaceId).skipPreview = true;
    mockAiControls.calls.push('reading_request');
    return entry.run(entry.preview.model);
  },

  /** The editor tells the mock what a page says, so an editor selection has a page to sit in. */
  setPageText(pageId: string, text: string) {
    library.set(pageId, text);
  },

  async findCited(referenceId: string): Promise<CitedLookup> {
    mockAiControls.calls.push('find_cited_references');
    const set = cited.get(referenceId);
    if (set) return set;
    const hasDoi = mockAiChatControls.library().some((p) => p.referenceId === referenceId);
    if (!hasDoi || referenceId !== 'item-1') {
      return {
        status: 'no_doi',
        from: null,
        total: 0,
        inLibrary: 0,
        missing: [],
        leftOut: 0,
      };
    }
    return {
      status: 'found',
      from: 'open_alex',
      total: 3,
      inLibrary: 1,
      missing: MAIN_CITED.filter((w) => !added.has(w.key)),
      leftOut: 0,
    };
  },

  async compareListed(entries: ListedReference[]): Promise<CitedLookup> {
    mockAiControls.calls.push('compare_listed_references');
    return {
      status: 'found',
      from: 'paper_list',
      total: entries.length,
      inLibrary: 0,
      missing: entries.map((e, i) => ({
        key: `entry-${i}`,
        title: e.title,
        authors: e.authors,
        year: e.year,
        doi: e.doi,
        from: 'paper_list' as const,
      })),
      leftOut: 0,
    };
  },

  async addCited(work: CitedWork): Promise<AddCitedResult> {
    mockAiControls.calls.push('add_cited_reference');
    const already = added.has(work.key);
    added.set(work.key, work.title);
    return {
      status: already ? 'already_in_library' : 'added',
      referenceId: `added-${work.key}`,
      title: work.title,
    };
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_reading_mock: typeof mockAiReadingControls }
  ).__notebarn_ai_reading_mock = mockAiReadingControls;
}

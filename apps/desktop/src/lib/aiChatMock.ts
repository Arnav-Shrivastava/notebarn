// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  ChatClaim,
  ChatMessage,
  ChatOutcome,
  ChatPassage,
  ChatScope,
  ChatThread,
  Preview,
  ThreadSummary,
} from '@notebarn/core';
import {
  checkSwitches,
  exclusionState,
  mockAiControls,
  modelFor,
  problem,
  workspaceOf,
} from './aiMock';

/**
 * Chat in the browser (no Tauri, no network). It follows the order of the real code: the switches
 * and the plan, the "No AI" flag, a search of a small made-up library, "Not supported by your
 * sources" when nothing is near enough (no request), then the preview, and it records what would
 * have been sent. The Rust tests prove the real thing; this lets the screens be tested.
 */

/** A passage of the made-up library. */
export interface SeedPassage {
  referenceId: string;
  attachmentId: string;
  item: string;
  pageNumber: number;
  quote: string;
  /** Set for a highlight: its id. */
  highlight?: string;
  /** Other collections, canvases and pages this passage belongs to, for those scopes. */
  scopeIds?: string[];
}

export const DEFAULT_SEED: SeedPassage[] = [
  // The first two sit in the mock library's own paper, so a chip opens a real page.
  {
    referenceId: 'item-1',
    attachmentId: 'att-1',
    item: 'Local-first systems',
    pageNumber: 1,
    quote:
      'Formally, CRDT specifications guarantee eventual consistency without requiring centralized consensus protocols.',
  },
  {
    referenceId: 'item-1',
    attachmentId: 'att-1',
    item: 'Local-first systems',
    pageNumber: 1,
    quote:
      'Empirical evaluations demonstrate that decoupling rasterization passes from text selection layers prevents layout thrashing.',
    highlight: 'hl-layout',
  },
  {
    referenceId: 'ref-sleep',
    attachmentId: 'att-sleep',
    item: 'Sleep and memory',
    pageNumber: 2,
    quote:
      'Participants who slept eight hours after learning recalled more words than participants who stayed awake.',
  },
];

interface Stored {
  summary: ThreadSummary;
  workspaceId: string;
  messages: ChatMessage[];
}

interface Pending {
  preview: Preview;
  workspaceId: string;
  threadId: string | null;
  scope: ChatScope;
  question: string;
  found: Scored[];
  sentRows: Scored[];
}

interface Scored {
  seed: SeedPassage;
  score: number;
  shared: number;
  sent: boolean;
}

let seed: SeedPassage[] = DEFAULT_SEED;
let threads = new Map<string, Stored>();
let pending = new Map<string, Pending>();
let counter = 0;
let modelDeclines = false;

/** Questions the mock "model" answered, and how the screens were driven, for tests. */
export const mockAiChatControls = {
  /** Replace the made-up library. */
  setLibrary(passages: SeedPassage[]) {
    seed = passages;
  },
  /** Make the "model" answer that the passages do not support an answer. */
  setModelDeclines(value: boolean) {
    modelDeclines = value;
  },
  reset() {
    modelDeclines = false;
    seed = DEFAULT_SEED;
    threads = new Map();
    pending = new Map();
    counter = 0;
  },
  /** How many conversations are stored. */
  threadCount: () => threads.size,
  /** The made-up library, for the other screens' mocks that read the same papers. */
  library: () => seed,
};

const FILLER = new Set([
  'about',
  'does',
  'this',
  'that',
  'with',
  'from',
  'have',
  'what',
  'which',
  'when',
  'where',
  'there',
  'their',
  'were',
  'been',
  'into',
  'than',
  'then',
  'them',
  'they',
  'your',
  'will',
  'would',
  'could',
  'should',
  'tell',
  'paper',
  'study',
  'work',
]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !FILLER.has(w))
      .map((w) => w.replace(/(ing|ed|es|s)$/, '')),
  );
}

function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

function now(): string {
  return new Date().toISOString();
}

function inScope(passage: SeedPassage, scope: ChatScope): boolean {
  switch (scope.scopeType) {
    case 'library':
      return true;
    case 'paper':
      return passage.referenceId === scope.scopeId;
    default:
      return Boolean(scope.scopeId && passage.scopeIds?.includes(scope.scopeId));
  }
}

function flaggedSeed(passage: SeedPassage): boolean {
  return Boolean(exclusionState('reference', passage.referenceId).coveredBy);
}

function toPassage(row: Scored, sentRow: boolean): ChatPassage {
  return {
    id: nextId('passage'),
    sourceType: row.seed.highlight ? 'highlight' : 'pdf_pages',
    sourceId: row.seed.highlight ?? row.seed.attachmentId,
    referenceId: row.seed.referenceId,
    attachmentId: row.seed.attachmentId,
    pageNumber: row.seed.pageNumber,
    charStart: 0,
    charEnd: row.seed.quote.length,
    quote: row.seed.quote,
    score: row.score,
    sent: sentRow,
    item: row.seed.item,
    highlight: row.seed.highlight ?? null,
  };
}

function firstSentence(text: string): string {
  const match = /^.*?[.!?](\s|$)/.exec(text);
  return (match ? match[0] : text).trim();
}

function summaryOf(thread: Stored): ThreadSummary {
  return { ...thread.summary };
}

function earlierTurns(thread: Stored | undefined): { question: string; answer: string }[] {
  if (!thread) return [];
  const turns: { question: string; answer: string }[] = [];
  for (let i = 0; i + 1 < thread.messages.length; i += 2) {
    const q = thread.messages[i];
    const a = thread.messages[i + 1];
    if (!q || !a || a.claims.length === 0) continue;
    const flagged = a.passages.some(
      (p) => p.sent && p.referenceId && exclusionState('reference', p.referenceId).coveredBy,
    );
    if (flagged) continue;
    turns.push({ question: q.text ?? '', answer: a.claims.map((c) => c.text).join(' ') });
  }
  return turns.slice(-4);
}

function store(
  workspaceId: string,
  threadId: string | null,
  scope: ChatScope,
  question: string,
  found: Scored[],
  sentRows: Scored[],
  claims: { text: string; rows: Scored[] }[],
  declined: ChatMessage['declined'],
  model: string | null,
): ChatOutcome {
  let thread = threadId ? threads.get(threadId) : undefined;
  if (!thread) {
    const id = nextId('thread');
    const stamp = now();
    thread = {
      workspaceId,
      summary: {
        id,
        scope,
        title: question.split(/\s+/).join(' ').slice(0, 60),
        createdAt: stamp,
        updatedAt: stamp,
      },
      messages: [],
    };
    threads.set(id, thread);
  }
  const passages = found.map((row) => toPassage(row, sentRows.includes(row)));
  const rowIdOf = new Map(found.map((row, i) => [row, passages[i]?.id ?? '']));
  const chatClaims: ChatClaim[] = claims.map((c) => ({
    text: c.text,
    passageIds: c.rows.map((r) => rowIdOf.get(r) ?? '').filter(Boolean),
  }));
  const stamp = now();
  const questionMessage: ChatMessage = {
    id: nextId('message'),
    role: 'user',
    text: question,
    claims: [],
    declined: null,
    dropped: 0,
    passages: [],
    model: null,
    createdAt: stamp,
  };
  const answer: ChatMessage = {
    id: nextId('message'),
    role: 'assistant',
    text: null,
    claims: chatClaims,
    declined,
    dropped: 0,
    passages,
    model,
    createdAt: stamp,
  };
  thread.messages.push(questionMessage, answer);
  thread.summary.updatedAt = stamp;
  return {
    status: 'answered',
    thread: summaryOf(thread),
    question: questionMessage,
    answer,
  };
}

function answerFrom(entry: {
  workspaceId: string;
  threadId: string | null;
  scope: ChatScope;
  question: string;
  found: Scored[];
  sentRows: Scored[];
  model: string;
}): ChatOutcome {
  const strong = modelDeclines ? [] : entry.sentRows.filter((row) => row.shared >= 2).slice(0, 2);
  const claims = strong.map((row) => ({ text: firstSentence(row.seed.quote), rows: [row] }));
  mockAiControls.sent.push({
    model: entry.model,
    text: entry.sentRows.map((row) => row.seed.quote).join('\n'),
  });
  return store(
    entry.workspaceId,
    entry.threadId,
    entry.scope,
    entry.question,
    entry.found,
    entry.sentRows,
    claims,
    claims.length === 0 ? 'unsupported' : null,
    entry.model,
  );
}

const MIN_TOP = 0.5;
const MIN_PASSAGE = 0.4;

export const mockAiChat = {
  async ask(
    workspaceId: string,
    scope: ChatScope,
    question: string,
    threadId: string | null,
  ): Promise<ChatOutcome> {
    mockAiControls.calls.push('ask_sources');
    const trimmed = question.trim();
    if (!trimmed) throw problem('AI_INVALID', 'Type your question first.');
    await checkSwitches(workspaceId);
    const existing = threadId ? threads.get(threadId) : undefined;
    const useScope = existing ? existing.summary.scope : scope;
    if (useScope.scopeId && useScope.scopeType === 'paper') {
      const state = exclusionState('reference', useScope.scopeId);
      if (state.coveredBy) {
        throw problem(
          'AI_NO_AI_FLAG',
          `This is marked No AI, so questions can't use it. ${state.reason}.`,
        );
      }
    }
    const wanted = words(trimmed);
    const found: Scored[] = seed
      .filter((p) => inScope(p, useScope) && !flaggedSeed(p))
      .map((p) => {
        const shared = [...words(p.quote)].filter((w) => wanted.has(w)).length;
        return { seed: p, shared, score: Math.min(0.9, 0.3 + 0.15 * shared), sent: false };
      })
      .sort((a, b) => b.score - a.score);

    const top = found[0];
    if (!top || top.score < MIN_TOP) {
      return store(workspaceId, threadId, useScope, trimmed, found, [], [], 'weak_retrieval', null);
    }
    const sentRows = found.filter((row) => row.score >= MIN_PASSAGE).slice(0, 8);
    const workspace = workspaceOf(workspaceId);
    const model = modelFor(workspace);
    const earlier = earlierTurns(existing);
    const exactText = [
      '[system]',
      'You answer a question from passages of the library you are given, and from nothing else.',
      '',
      '[user]',
      'SOURCE-PASSAGES-START-mock',
      ...sentRows.map(
        (row, i) =>
          `[p${i}] File: ${row.seed.item}, page ${row.seed.pageNumber}\n${row.seed.quote}`,
      ),
      'SOURCE-PASSAGES-END-mock',
      ...(earlier.length
        ? [
            'EARLIER-TURNS-START-mock',
            ...earlier.map((turn) => `Question: ${turn.question}\nAnswer: ${turn.answer}`),
            'EARLIER-TURNS-END-mock',
          ]
        : []),
      `Question: ${trimmed}`,
    ].join('\n');
    const preview: Preview = {
      id: nextId('chat-preview'),
      feature: 'chat',
      model,
      sources: [
        ...sentRows.map((row) => ({
          kind: 'File',
          title: row.seed.item,
          detail: `page ${row.seed.pageNumber}`,
          characters: row.seed.quote.length,
        })),
        ...earlier.map((turn) => ({
          kind: 'Earlier turn',
          title: turn.question.slice(0, 60),
          detail: 'question and answer sent again',
          characters: turn.question.length + turn.answer.length,
        })),
      ],
      words: trimmed,
      omittedCount: 0,
      estimatedTokens: Math.ceil(exactText.length / 4),
      exactText,
    };
    const entry = {
      workspaceId,
      threadId,
      scope: useScope,
      question: trimmed,
      found,
      sentRows,
      model,
    };
    if (workspace.skipPreview) {
      return answerFrom(entry);
    }
    pending.set(preview.id, { ...entry, preview });
    return { status: 'needs_consent', preview };
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<ChatOutcome> {
    mockAiControls.calls.push('confirm_ai_chat');
    const entry = pending.get(previewId);
    if (!entry) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'This preview is no longer available. Start the action again to see what will be sent.',
      );
    }
    pending.delete(previewId);
    await checkSwitches(entry.workspaceId);
    if (entry.sentRows.some((row) => flaggedSeed(row.seed))) {
      throw problem(
        'AI_PREVIEW_CHANGED',
        'What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.',
      );
    }
    if (dontAskAgain) workspaceOf(entry.workspaceId).skipPreview = true;
    return answerFrom({ ...entry, model: entry.preview.model });
  },

  async list(workspaceId: string): Promise<ThreadSummary[]> {
    mockAiControls.calls.push('list_ai_threads');
    return [...threads.values()]
      .filter((t) => t.workspaceId === workspaceId)
      .map(summaryOf)
      .reverse();
  },

  async get(threadId: string): Promise<ChatThread> {
    mockAiControls.calls.push('get_ai_thread');
    const thread = threads.get(threadId);
    if (!thread) throw problem('NOT_FOUND', 'The requested conversation could not be found.');
    return { summary: summaryOf(thread), messages: thread.messages.map((m) => ({ ...m })) };
  },

  async rename(threadId: string, title: string): Promise<ThreadSummary> {
    mockAiControls.calls.push('rename_ai_thread');
    const thread = threads.get(threadId);
    if (!thread) throw problem('NOT_FOUND', 'The requested conversation could not be found.');
    const clean = title.split(/\s+/).join(' ').slice(0, 60);
    if (!clean) throw problem('VALIDATION_ERROR', 'Type a name for the conversation.');
    thread.summary.title = clean;
    return summaryOf(thread);
  },

  async remove(threadId: string): Promise<void> {
    mockAiControls.calls.push('delete_ai_thread');
    threads.delete(threadId);
  },

  async removeAll(workspaceId: string): Promise<number> {
    mockAiControls.calls.push('delete_all_ai_threads');
    let count = 0;
    for (const [id, thread] of threads) {
      if (thread.workspaceId === workspaceId) {
        threads.delete(id);
        count += 1;
      }
    }
    return count;
  },

  async listFlagged(workspaceId: string): Promise<ThreadSummary[]> {
    mockAiControls.calls.push('list_flagged_ai_threads');
    return [...threads.values()]
      .filter(
        (t) =>
          t.workspaceId === workspaceId &&
          t.messages.some((m) =>
            m.passages.some(
              (p) =>
                p.sent && p.referenceId && exclusionState('reference', p.referenceId).coveredBy,
            ),
          ),
      )
      .map(summaryOf);
  },

  async removeFlagged(workspaceId: string): Promise<number> {
    mockAiControls.calls.push('delete_flagged_ai_threads');
    const flagged = await mockAiChat.listFlagged(workspaceId);
    for (const thread of flagged) threads.delete(thread.id);
    return flagged.length;
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_chat_mock: typeof mockAiChatControls }
  ).__notebarn_ai_chat_mock = mockAiChatControls;
}

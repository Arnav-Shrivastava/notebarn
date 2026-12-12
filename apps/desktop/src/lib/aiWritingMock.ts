// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Preview, WritingAction, WritingOutcome, WritingScope } from '@notebarn/core';
import {
  checkSwitches,
  exclusionState,
  mockAiControls,
  modelFor,
  problem,
  workspaceOf,
} from './aiMock';

/**
 * Writing help in the browser (no Tauri, no network). It follows the order of the real code: the
 * switches and the plan, the "No AI" flag of the page, then the preview, and it records what
 * would have been sent. The Rust tests prove the real citation guard; this lets the screens be
 * tested, and a test can hand it an adversarial answer.
 */

const TONES = ['formal', 'friendly', 'confident', 'plain', 'academic'];
const LANGUAGES = ['es', 'fr', 'de', 'pt', 'it', 'zh', 'ja', 'ko', 'hi', 'ar'];

interface Pending {
  preview: Preview;
  workspaceId: string;
  pageId: string;
  action: WritingAction;
  text: string;
  placeholders: string[];
}

let pending = new Map<string, Pending>();
let counter = 0;
let nextAnswer: string | null = null;
let guardOff = false;

export const mockAiWritingControls = {
  /** The answer the "model" gives to the next request. */
  setNextAnswer(answer: string | null) {
    nextAnswer = answer;
  },
  /** Hand the screen the answer as the model wrote it, without the guard (to test the screen). */
  setGuardOff(off: boolean) {
    guardOff = off;
  },
  reset() {
    pending = new Map();
    counter = 0;
    nextAnswer = null;
    guardOff = false;
  },
};

const MARKER = /⟦([^⟦⟧\s]{1,12})⟧/g;

/** A small stand-in for the Rust guard: unknown markers and common citation shapes go. */
function guardAnswer(answer: string, expected: string[], requireAll: boolean) {
  let removed = false;
  const seen = new Set<string>();
  let text = answer.replace(MARKER, (whole, id: string) => {
    if (!expected.includes(id)) {
      removed = true;
      return '';
    }
    if (seen.has(id)) return '';
    seen.add(id);
    return whole;
  });
  const patterns = [
    /\((?:[A-Z][\w'’-]+(?: et al\.?| (?:and|&) [A-Z][\w'’-]+)?),? (?:1[5-9]|20)\d{2}[a-z]?\)/g,
    /\[\s*\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\s*\]/g,
    /\[\^[^\]]*\]/g,
    /\b10\.\d{4,9}\/\S+/g,
  ];
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      removed = true;
      text = text.replace(pattern, '');
    }
  }
  text = text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ([.,;:])/g, '$1')
    .trim();
  const missing = requireAll ? expected.filter((id) => !seen.has(id)) : [];
  return { text, removed, missing };
}

function answerFor(action: WritingAction, text: string, option: string | null): string {
  if (nextAnswer !== null) return nextAnswer;
  if (action === 'shorten') return text.split(/(?<=[.!?])\s/)[0] ?? text;
  if (action === 'outline') {
    return text
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean)
      .slice(0, 5)
      .map((line) => `- ${line}`)
      .join('\n');
  }
  if (action === 'translate') return `[${option}] ${text}`;
  if (action === 'tone') return `(${option}) ${text}`;
  return `Rewritten: ${text}`;
}

function finish(entry: Pending, option: string | null): WritingOutcome {
  const raw = answerFor(entry.action, entry.text, option);
  mockAiControls.sent.push({
    model: modelFor(workspaceOf(entry.workspaceId)),
    text: entry.text,
  });
  nextAnswer = null;
  if (guardOff) {
    return {
      status: 'suggestion',
      suggestion: { action: entry.action, text: raw, removedCitation: false, model: 'gpt-5-mini' },
    };
  }
  const guarded = guardAnswer(raw, entry.placeholders, entry.action !== 'outline');
  if (guarded.missing.length > 0) {
    throw problem(
      'AI_INVALID',
      'The suggestion left out a citation from your text, so it was not used. Try again.',
    );
  }
  return {
    status: 'suggestion',
    suggestion: {
      action: entry.action,
      text: guarded.text,
      removedCitation: guarded.removed,
      model: 'gpt-5-mini',
    },
  };
}

const optionOf = new Map<string, string | null>();

export const mockAiWriting = {
  async run(
    workspaceId: string,
    pageId: string,
    action: WritingAction,
    option: string | null,
    scope: WritingScope,
    text: string,
    placeholders: string[],
  ): Promise<WritingOutcome> {
    mockAiControls.calls.push('run_writing_action');
    await checkSwitches(workspaceId);
    if (!text.trim()) throw problem('AI_INVALID', 'Select some text first.');
    if (action === 'tone' && !TONES.includes(option ?? '')) {
      throw problem('AI_INVALID', 'Choose a tone from the list.');
    }
    if (action === 'translate' && !LANGUAGES.includes(option ?? '')) {
      throw problem('AI_INVALID', 'Choose a language from the list.');
    }
    const state = exclusionState('page', pageId);
    if (state.coveredBy) {
      throw problem(
        'AI_NO_AI_FLAG',
        `This item is marked No AI, so nothing from it can be sent to AI. ${state.reason}.`,
      );
    }
    const settings = workspaceOf(workspaceId);
    const model = modelFor(settings);
    counter += 1;
    const preview: Preview = {
      id: `writing-preview-${counter}`,
      feature: 'writing',
      model,
      sources: [],
      words: `${action} (${scope})\n\n${text}`,
      omittedCount: 0,
      estimatedTokens: Math.ceil(text.length / 4),
      exactText: `[system]\nYou are a writing assistant…\n\n[user]\nRequest: ${action}\n\nText:\n${text}`,
    };
    const entry: Pending = {
      preview,
      workspaceId,
      pageId,
      action,
      text,
      placeholders,
    };
    if (settings.skipPreview) return finish(entry, option);
    pending.set(preview.id, entry);
    optionOf.set(preview.id, option);
    return { status: 'needs_consent', preview };
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<WritingOutcome> {
    mockAiControls.calls.push('confirm_writing_action');
    const entry = pending.get(previewId);
    if (!entry) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'This preview is no longer available. Start the action again to see what will be sent.',
      );
    }
    pending.delete(previewId);
    await checkSwitches(entry.workspaceId);
    if (exclusionState('page', entry.pageId).coveredBy) {
      throw problem(
        'AI_PREVIEW_CHANGED',
        'What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.',
      );
    }
    if (dontAskAgain) workspaceOf(entry.workspaceId).skipPreview = true;
    return finish(entry, optionOf.get(previewId) ?? null);
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_writing_mock: typeof mockAiWritingControls }
  ).__notebarn_ai_writing_mock = mockAiWritingControls;
}

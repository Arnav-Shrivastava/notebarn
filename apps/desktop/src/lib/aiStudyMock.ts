// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CardKind, GenerateOutcome, Preview, StudyFormat, StudySource } from '@notebarn/core';
import {
  checkSwitches,
  exclusionState,
  mockAiControls,
  modelFor,
  problem,
  workspaceOf,
} from './aiMock';
import { studyMockControls } from './studyMock';

/**
 * Card generation in the browser (no Tauri, no network). It follows the order of the real code:
 * the switches and the plan, the deck, the "No AI" flag of each source, then the preview, and it
 * records what would have been sent. The model is a stand-in that writes one card for each source
 * and cites it. The Rust tests prove the real checks (uncited cards dropped, drafts never
 * scheduled); this lets the screens be tested.
 */

interface Passage {
  id: string;
  text: string;
  pageNumber: number;
  annotationId: string | null;
  referenceId: string | null;
  attachmentId: string | null;
}

export interface StudyLibrary {
  highlight(id: string): {
    text: string | null;
    pageNumber: number;
    referenceId: string | null;
    attachmentId?: string;
  } | null;
  paperPages(referenceId: string): { pageNumber: number; text: string }[] | null;
}

interface Pending {
  preview: Preview;
  workspaceId: string;
  deckId: string;
  format: StudyFormat;
  count: number;
  passages: Passage[];
}

const MAX_HIGHLIGHTS = 40;
const MAX_CARDS = 15;

let pending = new Map<string, Pending>();
let counter = 0;
let nextAnswer:
  | { kind: string; question: string; answer: string; choices: string[]; cited: string[] }[]
  | null = null;

export const mockAiStudyControls = {
  /** The cards the "model" writes next. `cited` holds positions in the request, or any text. */
  setNextAnswer(
    cards:
      | { kind: string; question: string; answer: string; choices: string[]; cited: string[] }[]
      | null,
  ) {
    nextAnswer = cards;
  },
  reset() {
    pending = new Map();
    counter = 0;
    nextAnswer = null;
  },
};

function passagesOf(source: StudySource, workspaceId: string, library: StudyLibrary): Passage[] {
  if (source.type === 'highlights') {
    if (source.annotationIds.length === 0)
      throw problem('AI_INVALID', 'Choose at least one highlight.');
    if (source.annotationIds.length > MAX_HIGHLIGHTS) {
      throw problem('AI_INVALID', `Choose up to ${MAX_HIGHLIGHTS} highlights at a time.`);
    }
    return source.annotationIds.map((id, index) => {
      const found = library.highlight(id);
      if (!found) throw problem('AI_SOURCE_MISSING', 'One of the highlights is gone.');
      const attachment = found.attachmentId ?? null;
      if (attachment && exclusionState('attachment', attachment).coveredBy) {
        throw problem(
          'AI_NO_AI_FLAG',
          'None of the passages found can be sent, because they come from items marked No AI. Nothing was sent.',
        );
      }
      return {
        id: `p${workspaceId.length}x-${index}`,
        text: found.text ?? '',
        pageNumber: found.pageNumber,
        annotationId: id,
        referenceId: found.referenceId,
        attachmentId: attachment,
      };
    });
  }
  if (exclusionState('reference', source.referenceId).coveredBy) {
    throw problem(
      'AI_NO_AI_FLAG',
      'This item is marked No AI, so nothing from it can be sent to AI. No AI.',
    );
  }
  const pages = library.paperPages(source.referenceId);
  if (!pages) {
    throw problem(
      'AI_INVALID',
      'This paper has no readable text yet, so no cards can be made from it. Open the PDF so Notebarn can read it, then try again.',
    );
  }
  const low = source.firstPage ?? 1;
  const high = source.lastPage ?? Number.POSITIVE_INFINITY;
  const chosen = pages.filter((p) => p.pageNumber >= low && p.pageNumber <= high);
  if (chosen.length === 0) {
    throw problem(
      'AI_INVALID',
      'Those pages have no readable text. Choose other pages, or the whole paper.',
    );
  }
  return chosen.map((p, index) => ({
    id: `p${index}y-${index}`,
    text: p.text,
    pageNumber: p.pageNumber,
    annotationId: null,
    referenceId: source.referenceId,
    attachmentId: null,
  }));
}

function firstSentence(text: string): string {
  const flat = text.split(/\s+/).filter(Boolean).join(' ');
  const match = flat.match(/^.*?[.!?](?=\s|$)/);
  return (match ? match[0] : flat).slice(0, 240);
}

/** What the stand-in model writes, and the same checks the Rust code makes on any answer. */
function finish(entry: Pending): GenerateOutcome {
  mockAiControls.sent.push({
    model: modelFor(workspaceOf(entry.workspaceId)),
    text: entry.passages.map((p) => p.text).join('\n\n'),
  });
  const quiz = entry.format === 'quiz';
  const written =
    nextAnswer ??
    entry.passages
      .filter((p) => p.text.trim().length >= 20)
      .slice(0, entry.count)
      .map((p, i) => {
        const answer = firstSentence(p.text);
        const kind = quiz ? (i % 2 === 0 ? 'choice' : 'short') : 'flashcard';
        return {
          kind,
          question: `What does the source say about "${p.text.split(/\s+/).slice(0, 4).join(' ')}"?`,
          answer,
          choices:
            kind === 'choice' ? [answer, 'The source does not say.', 'The opposite is true.'] : [],
          cited: [p.id],
        };
      });
  nextAnswer = null;

  const kept: { card: (typeof written)[number]; passage: Passage }[] = [];
  let dropped = 0;
  for (const card of written) {
    const passage = entry.passages.find((p) => card.cited.includes(p.id));
    const kindOk = quiz
      ? card.kind === 'choice' || card.kind === 'short'
      : card.kind === 'flashcard';
    const choiceOk =
      card.kind !== 'choice' ||
      (card.choices.length >= 3 && card.choices.length <= 5 && card.choices.includes(card.answer));
    const repeat = kept.some((k) => k.card.question.toLowerCase() === card.question.toLowerCase());
    if (
      !passage ||
      !kindOk ||
      !choiceOk ||
      repeat ||
      !card.question.trim() ||
      !card.answer.trim() ||
      kept.length >= entry.count
    ) {
      dropped += 1;
      continue;
    }
    kept.push({ card, passage });
  }
  if (kept.length === 0) {
    throw problem(
      'AI_INVALID',
      'The AI did not write any cards that cite what you chose, so nothing was added. Try again, or choose more text.',
    );
  }
  for (const { card, passage } of kept) {
    studyMockControls.addDraft(entry.workspaceId, entry.deckId, card.question, card.answer, {
      kind: card.kind as CardKind,
      choices: card.kind === 'choice' ? card.choices : [],
      pageNumber: passage.pageNumber,
      annotationId: passage.annotationId,
      referenceId: passage.referenceId,
    });
  }
  return {
    status: 'done',
    generated: {
      deckId: entry.deckId,
      added: kept.length,
      dropped,
      model: 'gpt-5-mini',
    },
  };
}

export const mockAiStudy = {
  async generate(
    workspaceId: string,
    deckId: string,
    source: StudySource,
    format: StudyFormat,
    count: number,
    library: StudyLibrary,
  ): Promise<GenerateOutcome> {
    mockAiControls.calls.push('generate_study_cards');
    await checkSwitches(workspaceId);
    if (count < 1 || count > MAX_CARDS) {
      throw problem('AI_INVALID', `Ask for between 1 and ${MAX_CARDS} cards.`);
    }
    if (!studyMockControls.hasDeck(deckId)) {
      throw problem('AI_SOURCE_MISSING', 'That deck is gone.');
    }
    const passages = passagesOf(source, workspaceId, library);
    const settings = workspaceOf(workspaceId);
    counter += 1;
    const preview: Preview = {
      id: `study-preview-${counter}`,
      feature: 'study',
      model: modelFor(settings),
      sources: passages.map((p) => ({
        kind: p.annotationId ? 'Highlight' : 'File',
        title: p.annotationId ? 'Highlight' : 'Page',
        detail: `page ${p.pageNumber}`,
        characters: p.text.length,
      })),
      words:
        source.type === 'highlights'
          ? `Write study cards from ${passages.length} highlight${passages.length === 1 ? '' : 's'}.`
          : `Write study cards from ${passages.length} page${passages.length === 1 ? '' : 's'} of this paper.`,
      omittedCount: 0,
      estimatedTokens: Math.ceil(passages.reduce((n, p) => n + p.text.length, 0) / 4),
      exactText: `[system]\nYou write study cards for a student…\n\n[user]\n${passages
        .map((p) => `[${p.id}] page ${p.pageNumber}\n${p.text}`)
        .join(
          '\n\n',
        )}\n\nTask: Write up to ${count} ${format === 'quiz' ? 'quiz questions' : 'flashcards'}.`,
    };
    const entry: Pending = {
      preview,
      workspaceId,
      deckId,
      format,
      count,
      passages,
    };
    if (settings.skipPreview) return finish(entry);
    pending.set(preview.id, entry);
    return { status: 'needs_consent', preview };
  },

  async confirm(previewId: string, dontAskAgain: boolean): Promise<GenerateOutcome> {
    mockAiControls.calls.push('confirm_study_generation');
    const entry = pending.get(previewId);
    if (!entry) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'This preview is no longer available. Start the action again to see what will be sent.',
      );
    }
    pending.delete(previewId);
    await checkSwitches(entry.workspaceId);
    for (const p of entry.passages) {
      const flagged =
        (p.attachmentId && exclusionState('attachment', p.attachmentId).coveredBy) ||
        (p.referenceId && exclusionState('reference', p.referenceId).coveredBy);
      if (flagged) {
        throw problem(
          'AI_PREVIEW_CHANGED',
          'What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.',
        );
      }
    }
    if (dontAskAgain) workspaceOf(entry.workspaceId).skipPreview = true;
    return finish(entry);
  },
};

if (typeof window !== 'undefined') {
  (
    window as unknown as { __notebarn_ai_study_mock: typeof mockAiStudyControls }
  ).__notebarn_ai_study_mock = mockAiStudyControls;
}

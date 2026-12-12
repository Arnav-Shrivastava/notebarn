// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import * as React from 'react';

export type LabelKind = 'equation' | 'figure' | 'theorem';

export interface LabelEntry {
  kind: LabelKind;
  number: number;
  /** Theorem-like blocks keep their kind (theorem, lemma, ...) for display. */
  detail?: string;
  /** Document position of the labelled block (used to scroll to it). */
  pos: number;
}

export interface FootnoteEntry {
  pos: number;
  number: number;
  text: string;
}

export interface HeadingEntry {
  pos: number;
  level: number;
  text: string;
}

/** Everything derived from the document that blocks need to number and cross-reference. */
export interface ResearchIndex {
  /** Reference ids in order of first citation on the page. */
  citationOrder: string[];
  /** Every place on the page that cites a work, in reading order. */
  citations: Array<{ referenceId: string; locator: string | null }>;
  /** Document position of a citation -> its place in `citations`. */
  citationAt: Map<number, number>;
  /** Changes only when `citations` does. */
  citationSignature: string;
  /** Author-year text stored on each citation, used when its source is missing. */
  citationFallbacks: Map<string, string>;
  /** Document position of a numbered block or footnote -> its number. */
  numbersByPos: Map<number, number>;
  labels: Map<string, LabelEntry>;
  footnotes: FootnoteEntry[];
  headings: HeadingEntry[];
  /** Highlight cards embedded on the page as quote blocks. */
  quoteCardIds: string[];
}

export const THEOREM_NUMBERED_KINDS = new Set([
  'theorem',
  'lemma',
  'corollary',
  'proposition',
  'definition',
]);

const LABEL_PATTERN = /\\label\{([^}]+)\}/;

/** Splits LaTeX source into renderable TeX and an optional `\label{...}` name. */
export function parseMathSource(latex: string): { tex: string; label: string | null } {
  const match = latex.match(LABEL_PATTERN);
  return {
    tex: latex.replace(/\\label\{[^}]*\}/g, '').trim(),
    label: match?.[1]?.trim() || null,
  };
}

export function computeResearchIndex(doc: PMNode): ResearchIndex {
  const citationOrder: string[] = [];
  const citations: ResearchIndex['citations'] = [];
  const citationAt = new Map<number, number>();
  const citationFallbacks = new Map<string, string>();
  const numbersByPos = new Map<number, number>();
  const labels = new Map<string, LabelEntry>();
  const footnotes: FootnoteEntry[] = [];
  const headings: HeadingEntry[] = [];
  const quoteCardIds: string[] = [];
  let equationCount = 0;
  let figureCount = 0;
  let theoremCount = 0;

  const cite = (pos: number, referenceId: string, locator: string | null, fallback: string) => {
    citationAt.set(pos, citations.length);
    citations.push({ referenceId, locator });
    if (!citationFallbacks.has(referenceId)) {
      citationOrder.push(referenceId);
      citationFallbacks.set(referenceId, fallback);
    }
  };

  doc.descendants((node, pos) => {
    switch (node.type.name) {
      case 'citation': {
        const id = node.attrs.referenceId as string;
        if (id) {
          const locator = (node.attrs.locator as string | null) ?? null;
          cite(pos, id, locator, String(node.attrs.fallbackLabel ?? ''));
        }
        return false;
      }
      case 'mathBlock': {
        const { label } = parseMathSource(String(node.attrs.latex ?? ''));
        if (node.attrs.numbered || label) {
          equationCount += 1;
          numbersByPos.set(pos, equationCount);
          if (label) labels.set(label, { kind: 'equation', number: equationCount, pos });
        }
        return false;
      }
      case 'figureBlock': {
        figureCount += 1;
        numbersByPos.set(pos, figureCount);
        const label = node.attrs.label as string | undefined;
        if (label) labels.set(`fig:${label}`, { kind: 'figure', number: figureCount, pos });
        return true;
      }
      case 'theoremBlock': {
        const kind = String(node.attrs.kind ?? 'theorem');
        if (THEOREM_NUMBERED_KINDS.has(kind)) {
          theoremCount += 1;
          numbersByPos.set(pos, theoremCount);
          const label = node.attrs.label as string | undefined;
          if (label) {
            labels.set(`thm:${label}`, {
              kind: 'theorem',
              number: theoremCount,
              detail: kind,
              pos,
            });
          }
        }
        return true;
      }
      case 'footnoteRef': {
        const number = footnotes.length + 1;
        numbersByPos.set(pos, number);
        footnotes.push({ pos, number, text: String(node.attrs.text ?? '') });
        return false;
      }
      case 'quoteBlock': {
        if (node.attrs.cardId) quoteCardIds.push(node.attrs.cardId as string);
        // A quotation cites its source, so the source belongs in the bibliography.
        const id = node.attrs.referenceId as string | null;
        if (id) {
          const page = node.attrs.pageNumber as number | null;
          cite(pos, id, page ? `p. ${page}` : null, '');
        }
        return false;
      }
      case 'heading': {
        headings.push({
          pos,
          level: Number(node.attrs.level ?? 1),
          text: node.textContent,
        });
        return false;
      }
      default:
        return true;
    }
  });

  return {
    citationOrder,
    citations,
    citationAt,
    citationSignature: JSON.stringify(citations),
    citationFallbacks,
    numbersByPos,
    labels,
    footnotes,
    headings,
    quoteCardIds,
  };
}

export const researchIndexKey = new PluginKey<ResearchIndex>('researchIndex');

export function createResearchIndexPlugin(): Plugin<ResearchIndex> {
  return new Plugin<ResearchIndex>({
    key: researchIndexKey,
    state: {
      init: (_config, state) => computeResearchIndex(state.doc),
      apply: (tr, value, _oldState, newState) =>
        tr.docChanged ? computeResearchIndex(newState.doc) : value,
    },
  });
}

const EMPTY_INDEX: ResearchIndex = {
  citationOrder: [],
  citations: [],
  citationAt: new Map(),
  citationSignature: '[]',
  citationFallbacks: new Map(),
  numbersByPos: new Map(),
  labels: new Map(),
  footnotes: [],
  headings: [],
  quoteCardIds: [],
};

export function getResearchIndex(editor: Editor): ResearchIndex {
  return researchIndexKey.getState(editor.state) ?? EMPTY_INDEX;
}

/** Subscribes a component to the document-derived index; it changes only when the doc changes. */
export function useResearchIndex(editor: Editor): ResearchIndex {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      editor.on('transaction', onChange);
      return () => {
        editor.off('transaction', onChange);
      };
    },
    [editor],
  );
  const getSnapshot = React.useCallback(() => getResearchIndex(editor), [editor]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

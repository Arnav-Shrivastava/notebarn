// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GuideKey } from './messages';
import type { TourSignal } from './signals';

/** Where the app takes the person for a step. */
export type TourScreen =
  | 'library'
  | 'reader'
  | 'page'
  | 'canvas'
  | 'settings-backups'
  | 'settings-ai';

/**
 * Names of the parts of the screen a coach mark can point at. The app puts `data-tour="<name>"`
 * on the matching control; a browser test opens every step and fails if one is missing.
 */
export const TOUR_TARGETS = [
  'library-add',
  'library-nav',
  'reader-highlight',
  'new-page',
  'page-editor',
  'canvas-card-tool',
  'canvas-connector-tool',
  'citation-style',
  'check-references',
  'verify-results',
  'backups-now',
  'ai-key',
  'open-settings',
] as const;

export type TourTarget = (typeof TOUR_TARGETS)[number];

export interface TourGoal {
  /** What the app must see for this goal to be done. */
  signal: TourSignal;
  /** The goal as a short line of the checklist. */
  labelKey: GuideKey;
  /** The control to point at while this goal is the next one. */
  target: TourTarget;
  /** Where to point while that control is not on screen yet, such as one inside Settings. */
  fallback?: TourTarget;
}

/** A sentence that differs when online lookups are on. */
export type TourSentence = GuideKey | { off: GuideKey; on: GuideKey };

export interface TourStepDef {
  id: string;
  screen: TourScreen;
  titleKey: GuideKey;
  /** Two or three plain sentences. */
  sentences: readonly TourSentence[];
  tryKey: GuideKey;
  showKey: GuideKey;
  goals: readonly TourGoal[];
}

/** The tour, in order. Add or change a step here and in `messages.ts`: docs/guide-content.md. */
export const TOUR_STEPS = [
  {
    id: 'library',
    screen: 'library',
    titleKey: 'guide.tour.library.title',
    sentences: [
      'guide.tour.library.s1',
      { off: 'guide.tour.library.s2_manual', on: 'guide.tour.library.s2_lookups' },
      'guide.tour.library.s3',
    ],
    tryKey: 'guide.tour.library.try',
    showKey: 'guide.tour.library.show',
    goals: [{ signal: 'paper-added', labelKey: 'guide.tour.library.goal', target: 'library-add' }],
  },
  {
    id: 'reader',
    screen: 'reader',
    titleKey: 'guide.tour.reader.title',
    sentences: ['guide.tour.reader.s1', 'guide.tour.reader.s2', 'guide.tour.reader.s3'],
    tryKey: 'guide.tour.reader.try',
    showKey: 'guide.tour.reader.show',
    goals: [
      {
        signal: 'highlight-noted',
        labelKey: 'guide.tour.reader.goal',
        target: 'reader-highlight',
      },
    ],
  },
  {
    id: 'write',
    screen: 'page',
    titleKey: 'guide.tour.write.title',
    sentences: ['guide.tour.write.s1', 'guide.tour.write.s2', 'guide.tour.write.s3'],
    tryKey: 'guide.tour.write.try',
    showKey: 'guide.tour.write.show',
    goals: [
      { signal: 'page-written', labelKey: 'guide.tour.write.goal_page', target: 'new-page' },
      {
        signal: 'page-linked',
        labelKey: 'guide.tour.write.goal_link',
        target: 'page-editor',
        fallback: 'new-page',
      },
    ],
  },
  {
    id: 'canvas',
    screen: 'canvas',
    titleKey: 'guide.tour.canvas.title',
    sentences: ['guide.tour.canvas.s1', 'guide.tour.canvas.s2', 'guide.tour.canvas.s3'],
    tryKey: 'guide.tour.canvas.try',
    showKey: 'guide.tour.canvas.show',
    goals: [
      { signal: 'card-added', labelKey: 'guide.tour.canvas.goal_card', target: 'canvas-card-tool' },
      {
        signal: 'paper-on-canvas',
        labelKey: 'guide.tour.canvas.goal_paper',
        target: 'library-nav',
      },
      {
        signal: 'cards-connected',
        labelKey: 'guide.tour.canvas.goal_connect',
        target: 'canvas-connector-tool',
      },
    ],
  },
  {
    id: 'cite',
    screen: 'page',
    titleKey: 'guide.tour.cite.title',
    sentences: ['guide.tour.cite.s1', 'guide.tour.cite.s2', 'guide.tour.cite.s3'],
    tryKey: 'guide.tour.cite.try',
    showKey: 'guide.tour.cite.show',
    goals: [
      {
        signal: 'citation-inserted',
        labelKey: 'guide.tour.cite.goal_cite',
        target: 'page-editor',
        fallback: 'new-page',
      },
      {
        signal: 'bibliography-shown',
        labelKey: 'guide.tour.cite.goal_list',
        target: 'page-editor',
        fallback: 'new-page',
      },
      {
        signal: 'style-switched',
        labelKey: 'guide.tour.cite.goal_style',
        target: 'citation-style',
        fallback: 'open-settings',
      },
    ],
  },
  {
    id: 'check',
    screen: 'library',
    titleKey: 'guide.tour.check.title',
    sentences: [
      'guide.tour.check.s1',
      'guide.tour.check.s2',
      { off: 'guide.tour.check.s3_local', on: 'guide.tour.check.s3_lookups' },
    ],
    tryKey: 'guide.tour.check.try',
    showKey: 'guide.tour.check.show',
    goals: [
      {
        signal: 'references-checked',
        labelKey: 'guide.tour.check.goal_run',
        target: 'check-references',
      },
      {
        signal: 'result-read',
        labelKey: 'guide.tour.check.goal_read',
        target: 'verify-results',
        fallback: 'check-references',
      },
    ],
  },
  {
    id: 'backups',
    screen: 'settings-backups',
    titleKey: 'guide.tour.backups.title',
    sentences: ['guide.tour.backups.s1', 'guide.tour.backups.s2', 'guide.tour.backups.s3'],
    tryKey: 'guide.tour.backups.try',
    showKey: 'guide.tour.backups.show',
    goals: [
      {
        signal: 'backup-made',
        labelKey: 'guide.tour.backups.goal',
        target: 'backups-now',
        fallback: 'open-settings',
      },
    ],
  },
  {
    id: 'ai',
    screen: 'settings-ai',
    titleKey: 'guide.tour.ai.title',
    sentences: ['guide.tour.ai.s1', 'guide.tour.ai.s2', 'guide.tour.ai.s3'],
    tryKey: 'guide.tour.ai.try',
    showKey: 'guide.tour.ai.show',
    goals: [
      {
        signal: 'ai-settings-opened',
        labelKey: 'guide.tour.ai.goal',
        target: 'ai-key',
        fallback: 'open-settings',
      },
    ],
  },
] as const satisfies readonly TourStepDef[];

export type TourStepId = (typeof TOUR_STEPS)[number]['id'];

/** The keys of a step's sentences, for the lookups setting the person has. */
export function stepSentenceKeys(step: TourStepDef, lookupsOn: boolean): GuideKey[] {
  return step.sentences.map((s) => (typeof s === 'string' ? s : lookupsOn ? s.on : s.off));
}

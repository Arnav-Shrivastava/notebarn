// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode } from '@notebarn/core';
import { t } from '../i18n';
import { ipc } from '../ipc';
import {
  bold,
  bullets,
  callout,
  doc,
  heading,
  inlineDatabase,
  numbered,
  paragraph,
  prompt,
  table,
  todos,
} from './docBuilder';

export interface TemplateResult {
  title: string;
  icon: string;
  doc: DocNode;
}

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** What kind of thing it makes, shown on the card. */
  kind: 'Page' | 'Page with a database';
  build: (workspaceId: string) => Promise<TemplateResult>;
}

const literatureNote: PageTemplate = {
  id: 'literature-note',
  name: t('templates.literature_note'),
  description: t('templates.read_a_paper_critically_summary_method'),
  icon: '📖',
  kind: 'Page',
  build: async () => ({
    title: t('templates.literature_note'),
    icon: '📖',
    doc: doc(
      heading(2, t('templates.summary')),
      prompt(t('templates.in_two_or_three_sentences_what')),
      heading(2, t('templates.methodology')),
      bullets([
        [
          bold(t('templates.design_or_approach')),
          t('templates.experiment_survey_simulation_theory_revi'),
        ],
        [bold(t('templates.data_or_sample')), t('templates.what_was_studied_how_much_and')],
        [bold(t('templates.analysis')), t('templates.how_the_results_were_produced_and')],
      ]),
      heading(2, t('templates.strengths_and_weaknesses')),
      table(
        [t('templates.strengths'), t('templates.weaknesses')],
        [
          ['', ''],
          ['', ''],
        ],
      ),
      heading(2, t('templates.critical_questions')),
      bullets([
        [t('templates.do_the_conclusions_follow_from_the')],
        [t('templates.what_would_change_the_result_if')],
        [t('templates.how_does_this_connect_to_my')],
      ]),
      heading(2, t('templates.linked_reference')),
      prompt(t('templates.type_and_the_first_authors_name')),
    ),
  }),
};

const experimentLog: PageTemplate = {
  id: 'experiment-log',
  name: t('templates.experiment_log'),
  description: t('templates.hypothesis_setup_raw_data_observations_a'),
  icon: '🧪',
  kind: 'Page',
  build: async () => ({
    title: t('templates.experiment_log'),
    icon: '🧪',
    doc: doc(
      heading(2, t('templates.hypothesis')),
      prompt(t('templates.what_do_you_expect_to_happen')),
      heading(2, t('templates.setup_and_apparatus')),
      bullets([
        [
          bold(t('templates.materials_and_instruments')),
          t('templates.with_model_version_or_batch'),
        ],
        [bold(t('templates.conditions')), t('templates.what_you_vary_and_what_you')],
        [bold(t('templates.controls')), t('templates.what_you_compare_against')],
      ]),
      heading(2, t('templates.raw_data')),
      table(
        [
          t('templates.trial'),
          t('templates.condition'),
          t('templates.measurement'),
          t('templates.unit'),
          t('templates.notes'),
        ],
        [
          ['1', '', '', '', ''],
          ['2', '', '', '', ''],
          ['3', '', '', '', ''],
        ],
      ),
      heading(2, t('templates.observations')),
      prompt(t('templates.what_happened_including_anything_unexpec')),
      heading(2, t('templates.artifacts')),
      prompt(t('templates.add_images_files_notebooks_and_instrumen')),
      heading(2, t('templates.next_steps')),
      todos([[t('templates.decide_what_to_repeat_or_change')], ['']]),
    ),
  }),
};

const meetingNote: PageTemplate = {
  id: 'meeting-note',
  name: t('templates.meeting_note'),
  description: t('templates.attendees_discussion_and_action_items_yo'),
  icon: '🗓️',
  kind: 'Page',
  build: async () => ({
    title: t('templates.meeting_note'),
    icon: '🗓️',
    doc: doc(
      heading(2, t('templates.attendees')),
      bullets([['']]),
      heading(2, t('templates.discussion')),
      prompt(t('templates.key_points_decisions_and_open_questions')),
      heading(2, t('templates.action_items')),
      callout(
        '✅',
        paragraph(t('templates.write_each_action_as_a_to')),
        paragraph(bold(t('templates.dana_send_the_revised_protocol_to'))),
      ),
      todos([['']]),
    ),
  }),
};

const journalClub: PageTemplate = {
  id: 'journal-club',
  name: t('templates.journal_club_discussion'),
  description: t('templates.lead_a_discussion_of_one_paper'),
  icon: '👥',
  kind: 'Page',
  build: async () => ({
    title: t('templates.journal_club_discussion'),
    icon: '👥',
    doc: doc(
      heading(2, t('templates.paper')),
      prompt(t('templates.type_to_link_the_paper_then')),
      heading(2, t('templates.why_this_paper')),
      prompt(t('templates.what_made_the_group_choose_it')),
      heading(2, t('templates.the_authors_claims')),
      numbered([[t('templates.claim_1')], [t('templates.claim_2')], [t('templates.claim_3')]]),
      heading(2, t('templates.method_check')),
      todos([
        [t('templates.the_question_is_clear_and_specific')],
        [t('templates.the_data_or_sample_suits_the')],
        [t('templates.the_analysis_matches_the_design')],
        [t('templates.the_limitations_are_stated_honestly')],
      ]),
      heading(2, t('templates.questions_for_the_group')),
      bullets([['']]),
      heading(2, t('templates.connections_to_our_work')),
      prompt(t('templates.where_does_this_support_challenge_or')),
      heading(2, t('templates.takeaways')),
      bullets([['']]),
    ),
  }),
};

const THESIS_CHAPTERS: [number, string, number][] = [
  [1, t('templates.introduction'), 3000],
  [2, t('templates.literature_review'), 8000],
  [3, t('templates.methods'), 6000],
  [4, t('templates.results'), 8000],
  [5, t('templates.discussion'), 6000],
  [6, t('templates.conclusion'), 2500],
];

const STATUS_CONFIG = (names: string[], groups: string[]) =>
  JSON.stringify({
    options: names.map((name, i) => ({
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name,
      color: ['gray', 'blue', 'yellow', 'purple', 'green'][i] ?? 'gray',
      group: groups[i] ?? 'in_progress',
    })),
  });

const thesisTracker: PageTemplate = {
  id: 'thesis-chapter-tracker',
  name: t('templates.thesis_chapter_tracker'),
  description: t('templates.a_database_of_chapters_with_outline'),
  icon: '🎓',
  kind: 'Page with a database',
  build: async (workspaceId) => {
    const database = await ipc.createDatabase({
      workspaceId,
      name: t('templates.thesis_chapters'),
      description: null,
      icon: '🎓',
      pageId: null,
    });
    const properties = await ipc.listProperties(database.id);
    const titleProperty = properties.find((p) => p.propertyType === 'title');
    if (titleProperty) await ipc.updateProperty(titleProperty.id, { name: t('templates.chapter') });
    const add = (name: string, propertyType: string, config?: string, description?: string) =>
      ipc.createProperty({
        databaseId: database.id,
        name,
        propertyType,
        config: config ?? null,
        description: description ?? null,
      });
    const number = await add(t('templates.chapter_number'), 'number');
    await add(
      t('templates.outline'),
      'text',
      undefined,
      t('templates.the_argument_of_the_chapter_section'),
    );
    const target = await add(t('templates.target_word_count'), 'number');
    await add(t('templates.current_word_count'), 'number');
    await add(
      t('templates.citations'),
      'text',
      undefined,
      t('templates.the_key_sources_for_this_chapter'),
    );
    const status = await add(
      t('templates.draft_status'),
      'status',
      STATUS_CONFIG(
        [
          t('templates.not_started'),
          t('templates.outlining'),
          t('templates.drafting'),
          t('templates.revising'),
          t('templates.done'),
        ],
        ['todo', 'in_progress', 'in_progress', 'in_progress', 'done'],
      ),
    );
    for (const [chapterNumber, name, words] of THESIS_CHAPTERS) {
      await ipc.createRow({
        databaseId: database.id,
        values: {
          ...(titleProperty ? { [titleProperty.id]: name } : {}),
          [number.id]: chapterNumber,
          [target.id]: words,
          [status.id]: 'not-started',
        },
      });
    }
    const board = await ipc.createView({
      databaseId: database.id,
      name: t('templates.by_draft_status'),
      viewType: 'board',
    });
    await ipc.updateView(board.id, {
      groupBy: JSON.stringify({ propertyId: status.id, direction: 'asc' }),
    });
    return {
      title: t('templates.thesis_chapter_tracker'),
      icon: '🎓',
      doc: doc(paragraph(t('templates.lay_out_each_chapter_set_a')), inlineDatabase(database.id)),
    };
  },
};

const reviewerTracker: PageTemplate = {
  id: 'reviewer-response-tracker',
  name: t('templates.reviewer_response_tracker'),
  description: t('templates.track_each_reviewer_comment_your_propose'),
  icon: '✍️',
  kind: 'Page with a database',
  build: async (workspaceId) => {
    const database = await ipc.createDatabase({
      workspaceId,
      name: t('templates.reviewer_responses'),
      description: null,
      icon: '✍️',
      pageId: null,
    });
    const properties = await ipc.listProperties(database.id);
    const titleProperty = properties.find((p) => p.propertyType === 'title');
    if (titleProperty)
      await ipc.updateProperty(titleProperty.id, { name: t('templates.reviewer_comment') });
    const add = (name: string, propertyType: string, config?: string, description?: string) =>
      ipc.createProperty({
        databaseId: database.id,
        name,
        propertyType,
        config: config ?? null,
        description: description ?? null,
      });
    await add(
      t('templates.reviewer'),
      'select',
      JSON.stringify({
        options: [
          t('templates.reviewer_1'),
          t('templates.reviewer_2'),
          t('templates.reviewer_3'),
          t('templates.editor'),
        ].map((name, i) => ({
          id: name.toLowerCase().replace(/\s+/g, '-'),
          name,
          color: ['blue', 'green', 'purple', 'orange'][i] ?? 'gray',
        })),
      }),
    );
    await add(
      t('templates.proposed_revision'),
      'text',
      undefined,
      t('templates.what_you_will_change_or_why'),
    );
    await add(
      t('templates.manuscript_diff'),
      'text',
      undefined,
      t('templates.where_the_manuscript_changes_and_how'),
    );
    const status = await add(
      t('templates.status'),
      'status',
      STATUS_CONFIG(
        [
          t('templates.not_started'),
          t('templates.drafting_response'),
          t('templates.revised_in_manuscript'),
          t('templates.ready_to_send'),
        ],
        ['todo', 'in_progress', 'in_progress', 'done'],
      ),
    );
    const board = await ipc.createView({
      databaseId: database.id,
      name: t('templates.by_status'),
      viewType: 'board',
    });
    await ipc.updateView(board.id, {
      groupBy: JSON.stringify({ propertyId: status.id, direction: 'asc' }),
    });
    return {
      title: t('templates.reviewer_response_tracker'),
      icon: '✍️',
      doc: doc(
        paragraph(t('templates.add_one_row_for_each_reviewer')),
        inlineDatabase(database.id),
      ),
    };
  },
};

export const PAGE_TEMPLATES: PageTemplate[] = [
  literatureNote,
  experimentLog,
  meetingNote,
  thesisTracker,
  reviewerTracker,
  journalClub,
];

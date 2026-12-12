// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AddCreatorInput, SampleRecordInput } from '@notebarn/core';
import { addDays, todayDay } from './database/dates';
import { projectsDatabaseId, tasksDatabaseId } from './database/workflowFields';
import { t } from './i18n';
import { ipc } from './ipc';
import { writeNewPageDocument } from './pageDocument';
import {
  bold,
  bullets,
  callout,
  citation,
  doc,
  heading,
  numbered,
  paragraph,
  prompt,
  table,
  text,
  todos,
  wikilink,
} from './templates/docBuilder';

/**
 * The first-run sample workspace: a few real, well-known papers (their bibliographic details
 * only), a small project with tasks, and three notes. Every record is listed with the app, so
 * "Clear sample data" removes these and nothing you made.
 */

interface SamplePaper {
  key: string;
  itemType: string;
  title: string;
  authors: [string, string][];
  publicationTitle: string;
  date: string;
  volume?: string;
  pages?: string;
  doi?: string;
  arxivId?: string;
  status: 'to_read' | 'reading' | 'done';
}

// i18n-ignore-start: real publications, shown as they were published
const PAPERS: SamplePaper[] = [
  {
    key: 'attention',
    itemType: 'conferencePaper',
    title: 'Attention Is All You Need',
    authors: [
      ['Ashish', 'Vaswani'],
      ['Noam', 'Shazeer'],
      ['Niki', 'Parmar'],
      ['Jakob', 'Uszkoreit'],
      ['Llion', 'Jones'],
      ['Aidan N.', 'Gomez'],
      ['Łukasz', 'Kaiser'],
      ['Illia', 'Polosukhin'],
    ],
    publicationTitle: 'Advances in Neural Information Processing Systems',
    date: '2017',
    arxivId: '1706.03762',
    status: 'reading',
  },
  {
    key: 'deep-learning',
    itemType: 'journalArticle',
    title: 'Deep learning',
    authors: [
      ['Yann', 'LeCun'],
      ['Yoshua', 'Bengio'],
      ['Geoffrey', 'Hinton'],
    ],
    publicationTitle: 'Nature',
    date: '2015',
    volume: '521',
    pages: '436-444',
    doi: '10.1038/nature14539',
    status: 'done',
  },
  {
    key: 'resnet',
    itemType: 'conferencePaper',
    title: 'Deep residual learning for image recognition',
    authors: [
      ['Kaiming', 'He'],
      ['Xiangyu', 'Zhang'],
      ['Shaoqing', 'Ren'],
      ['Jian', 'Sun'],
    ],
    publicationTitle: 'IEEE Conference on Computer Vision and Pattern Recognition',
    date: '2016',
    pages: '770-778',
    doi: '10.1109/CVPR.2016.90',
    status: 'to_read',
  },
  {
    key: 'adam',
    itemType: 'conferencePaper',
    title: 'Adam: A method for stochastic optimization',
    authors: [
      ['Diederik P.', 'Kingma'],
      ['Jimmy', 'Ba'],
    ],
    publicationTitle: 'International Conference on Learning Representations',
    date: '2015',
    arxivId: '1412.6980',
    status: 'to_read',
  },
  {
    key: 'shannon',
    itemType: 'journalArticle',
    title: 'A mathematical theory of communication',
    authors: [['Claude E.', 'Shannon']],
    publicationTitle: 'Bell System Technical Journal',
    date: '1948',
    volume: '27',
    pages: '379-423',
    doi: '10.1002/j.1538-7305.1948.tb01338.x',
    status: 'done',
  },
  {
    key: 'dna',
    itemType: 'journalArticle',
    title: 'Molecular structure of nucleic acids: a structure for deoxyribose nucleic acid',
    authors: [
      ['James D.', 'Watson'],
      ['Francis H. C.', 'Crick'],
    ],
    publicationTitle: 'Nature',
    date: '1953',
    volume: '171',
    pages: '737-738',
    doi: '10.1038/171737a0',
    status: 'to_read',
  },
];
// i18n-ignore-end

const creatorsOf = (authors: [string, string][]): AddCreatorInput[] =>
  authors.map(([firstName, lastName], i) => ({
    creatorType: 'author',
    firstName,
    lastName,
    literalName: null,
    orcid: null,
    position: i,
  }));

export interface SampleWorkspaceResult {
  /** The walkthrough page, to open first. */
  welcomePageId: string;
}

async function createSamplePage(workspaceId: string, title: string, icon: string) {
  return ipc.createPage({
    workspaceId,
    parentPageId: null,
    title,
    icon,
    coverUrl: null,
    position: null,
  });
}

type Track = (entityType: SampleRecordInput['entityType'], entityId: string) => void;

/**
 * Fills a workspace with the sample content and records everything it made. If something fails
 * part-way, what was made so far is still recorded, so it can be removed again.
 */
export async function createSampleWorkspace(workspaceId: string): Promise<SampleWorkspaceResult> {
  const made: SampleRecordInput[] = [];
  try {
    return await populate(workspaceId, (entityType, entityId) =>
      made.push({ entityType, entityId }),
    );
  } finally {
    if (made.length > 0) await ipc.markSampleRecords(workspaceId, made);
  }
}

async function populate(workspaceId: string, track: Track): Promise<SampleWorkspaceResult> {
  // Papers, in a collection.
  const collection = await ipc.createCollection(
    workspaceId,
    t('sampleWorkspace.sample_foundations'),
  );
  track('collection', collection.id);
  const refIds: Record<string, string> = {};
  for (const paper of PAPERS) {
    const detail = await ipc.createItem({
      workspaceId,
      itemType: paper.itemType,
      title: paper.title,
      abstractText: null,
      publicationTitle: paper.publicationTitle,
      date: paper.date,
      volume: paper.volume ?? null,
      issue: null,
      pages: paper.pages ?? null,
      publisher: null,
      language: 'en',
      doi: paper.doi ?? null,
      isbn: null,
      arxivId: paper.arxivId ?? null,
      pmid: null,
      url: null,
      citationKey: null,
      extraFields: null,
      status: paper.status,
      creators: creatorsOf(paper.authors),
      collectionIds: [collection.id],
      tags: null,
    });
    refIds[paper.key] = detail.reference.id;
    track('reference', detail.reference.id);
  }

  // A project and its tasks.
  const { projects, tasks } = await ipc.getWorkflowDatabases(workspaceId);
  const today = todayDay();
  const projectProperties = await ipc.listProperties(projects.id);
  const taskProperties = await ipc.listProperties(tasks.id);
  const has = (list: { id: string }[], id: string) => list.some((p) => p.id === id);
  const pField = (key: string) => `${projectsDatabaseId(workspaceId)}:${key}`;
  const tField = (key: string) => `${tasksDatabaseId(workspaceId)}:${key}`;
  const only = (list: { id: string }[], values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).filter(([id]) => has(list, id)));

  const project = await ipc.createRow({
    databaseId: projects.id,
    values: only(projectProperties, {
      [pField('title')]: t('sampleWorkspace.survey_of_sequence_models'),
      [pField('status')]: 'active',
      [pField('priority')]: 'high',
      [pField('target_date')]: addDays(today, 30),
      [pField('reference')]: refIds.attention,
      [pField('notes')]: t('sampleWorkspace.a_short_survey_of_how_sequence'),
    }),
  });
  track('row', project.id);

  const sampleTasks: [string, string, number, string | null][] = [
    [t('sampleWorkspace.skim_the_transformer_paper'), 'todo', 0, refIds.attention ?? null],
    [t('sampleWorkspace.fill_in_the_literature_note'), 'doing', 2, refIds.attention ?? null],
    [
      t('sampleWorkspace.compare_skip_connections_in_resnet_with'),
      'todo',
      5,
      refIds.resnet ?? null,
    ],
    [t('sampleWorkspace.pick_a_topic_for_the_survey'), 'done', -2, null],
  ];
  for (const [title, status, dueIn, reference] of sampleTasks) {
    const row = await ipc.createRow({
      databaseId: tasks.id,
      values: only(taskProperties, {
        [tField('title')]: title,
        [tField('status')]: status,
        [tField('due')]: addDays(today, dueIn),
        [tField('priority')]: 'medium',
        ...(reference ? { [tField('reference')]: reference } : {}),
      }),
    });
    track('row', row.id);
    if (has(taskProperties, tField('project'))) {
      await ipc.setRowRelation(row.id, tField('project'), [project.id]);
    }
  }

  // Notes. The pages are made first so they can link to each other.
  const welcome = await createSamplePage(
    workspaceId,
    t('sampleWorkspace.welcome_to_notebarn'),
    '👋',
  );
  const litNote = await createSamplePage(
    workspaceId,
    t('sampleWorkspace.literature_note_attention_is_all_you'),
    '📖',
  );
  const questions = await createSamplePage(
    workspaceId,
    t('sampleWorkspace.research_questions'),
    '❓',
  );
  for (const page of [welcome, litNote, questions]) track('page', page.id);

  await writeNewPageDocument(
    workspaceId,
    welcome.id,
    doc(
      callout(
        '👋',
        paragraph(
          bold(t('sampleWorkspace.this_is_sample_data')),
          t('sampleWorkspace.everything_here_is_an_example_so'),
          bold(t('sampleWorkspace.clear_sample_data')),
          t('sampleWorkspace.the_banner_at_the_top_or'),
        ),
      ),
      heading(2, t('sampleWorkspace.a_five_minute_tour')),
      numbered([
        [bold(t('sampleWorkspace.capture')), t('sampleWorkspace.press_ctrl_shift_space_cmd_shift')],
        [bold(t('sampleWorkspace.library')), t('sampleWorkspace.open_library_to_see_six_sample')],
        [
          bold(t('sampleWorkspace.notes')),
          t('sampleWorkspace.open'),
          wikilink(litNote.id, t('sampleWorkspace.literature_note_attention_is_all_you')),
          t('sampleWorkspace.to_see_a_finished_note_the'),
        ],
        [bold(t('sampleWorkspace.blocks')), t('sampleWorkspace.on_any_page_type_to_add')],
        [bold(t('sampleWorkspace.today')), t('sampleWorkspace.open_todays_note_for_your_tasks')],
        [bold(t('sampleWorkspace.search')), t('sampleWorkspace.press_ctrl_k_cmd_k_to')],
      ]),
      heading(2, t('sampleWorkspace.try_it_yourself')),
      todos([
        [t('sampleWorkspace.capture_a_thought_with_the_shortcut')],
        [t('sampleWorkspace.mark_a_paper_as_reading_then')],
        [t('sampleWorkspace.add_a_task_and_give_it')],
        [
          t('sampleWorkspace.write_a_note_and_link_it'),
          text('[['),
          t('sampleWorkspace.to_another_page'),
        ],
        [t('sampleWorkspace.clear_the_sample_data_when_you')],
      ]),
      heading(2, t('sampleWorkspace.where_to_go_next')),
      paragraph(
        t('sampleWorkspace.see'),
        wikilink(questions.id, t('sampleWorkspace.research_questions')),
        t('sampleWorkspace.for_an_example_of_notes_that'),
      ),
    ),
  );

  await writeNewPageDocument(
    workspaceId,
    litNote.id,
    doc(
      heading(2, t('sampleWorkspace.summary')),
      paragraph(t('sampleWorkspace.the_authors_propose_the_transformer_a')),
      heading(2, t('sampleWorkspace.methodology')),
      bullets([
        [bold(t('sampleWorkspace.design')), t('sampleWorkspace.an_encoder_and_a_decoder_each')],
        [
          bold(t('sampleWorkspace.key_idea')),
          t('sampleWorkspace.multi_head_attention_looks_at_several'),
        ],
        [
          bold(t('sampleWorkspace.word_order')),
          t('sampleWorkspace.positional_encodings_add_order_since_not'),
        ],
        [
          bold(t('sampleWorkspace.evaluation')),
          t('sampleWorkspace.two_machine_translation_benchmarks_from'),
        ],
      ]),
      heading(2, t('sampleWorkspace.strengths_and_weaknesses')),
      table(
        [t('sampleWorkspace.strengths'), t('sampleWorkspace.weaknesses')],
        [
          [
            t('sampleWorkspace.far_more_parallelisable_than_recurrent_m'),
            t('sampleWorkspace.attention_cost_grows_with_the_square'),
          ],
          [
            t('sampleWorkspace.ablations_show_which_parts_of_the'),
            t('sampleWorkspace.this_paper_evaluates_mainly_on_translati'),
          ],
        ],
      ),
      heading(2, t('sampleWorkspace.critical_questions')),
      bullets([
        [t('sampleWorkspace.would_the_result_hold_on_much')],
        [t('sampleWorkspace.how_much_of_the_gain_comes')],
      ]),
      heading(2, t('sampleWorkspace.linked_reference')),
      paragraph(citation(refIds.attention ?? '')),
    ),
  );

  await writeNewPageDocument(
    workspaceId,
    questions.id,
    doc(
      heading(2, t('sampleWorkspace.questions_for_the_survey')),
      numbered([
        [
          t('sampleWorkspace.how_did_attention_change_what_researcher'),
          citation(refIds.attention ?? ''),
          '.',
        ],
        [
          t('sampleWorkspace.do_skip_connections_as_in'),
          citation(refIds.resnet ?? ''),
          t('sampleWorkspace.play_the_same_role_in_both'),
        ],
        [
          t('sampleWorkspace.which_optimiser_choices_such_as'),
          citation(refIds.adam ?? ''),
          t('sampleWorkspace.does_each_design_depend_on'),
        ],
      ]),
      heading(2, t('sampleWorkspace.background_reading')),
      paragraph(
        t('sampleWorkspace.the_broader_context_is_in'),
        citation(refIds['deep-learning'] ?? ''),
        t('sampleWorkspace.for_the_idea_of_information_itself'),
        citation(refIds.shannon ?? ''),
        t('sampleWorkspace.is_still_the_place_to_start'),
      ),
      prompt(t('sampleWorkspace.add_your_own_questions_here_type')),
      paragraph(
        t('sampleWorkspace.back_to'),
        wikilink(welcome.id, t('sampleWorkspace.welcome_to_notebarn')),
        '.',
      ),
    ),
  );

  return { welcomePageId: welcome.id };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { articleMessages } from './articleMessages';

/**
 * Every word of the first-run tour and of the user guide, in English. The app puts these into its
 * message catalogue (so they are translated like all other text), and the website guide is built
 * from the same file, so the two cannot disagree. See docs/guide-content.md.
 *
 * Written for a first-year student or a researcher who has never used a reference manager: short
 * sentences, no jargon, and the names of buttons exactly as they appear in the app. A tour step
 * has two or three sentences (a test checks this). Words in {braces} are filled in by the app.
 */
export const guideMessages = {
  // The offer shown once, after the first-run screens.
  'guide.offer.title': 'Take a 3 minute tour?',
  'guide.offer.body':
    'You will try the main parts of Notebarn, one small step at a time, in a separate sample workspace. Your own work is never touched.',
  'guide.offer.last_time':
    'This is the last time we ask. You can take the tour whenever you like from the Help menu.',
  'guide.offer.start': 'Start the tour',
  'guide.offer.skip': 'Skip',
  'guide.offer.later': 'Remind me later',

  // The sample workspace the tour runs in.
  'guide.sample.name': 'Tour sample workspace',
  'guide.sample.description':
    'Made for the Notebarn tour. Everything here is an example and can be deleted.',
  'guide.sample.banner':
    'You are in the tour sample workspace. Nothing here is your own work, and your library is not changed.',
  'guide.sample.protect_title': 'The tour uses a sample workspace',
  'guide.sample.protect_body':
    'You already have work in Notebarn, so the tour runs in a separate sample workspace and never changes your library. You can delete the sample workspace when you are done.',
  'guide.sample.deleted':
    'The tour sample workspace is deleted. You can bring it back any time from Help, Restore the sample workspace.',

  // The final card.
  'guide.done.title': "You're set",
  'guide.done.body':
    'That was the tour. Everything you tried is in the sample workspace, which you can delete now or keep to practise in.',
  'guide.done.guide': 'Open the full guide',
  'guide.done.shortcuts': 'See keyboard shortcuts',

  // Tour step 1: the library.
  'guide.tour.library.title': 'Your library',
  'guide.tour.library.s1':
    'The library keeps every paper you collect, with its authors, year and your own notes.',
  'guide.tour.library.s2_manual':
    'Add a paper by dropping a PDF onto the library, or choose Add item and type its details.',
  'guide.tour.library.s2_lookups':
    'Add a paper by dropping a PDF onto the library, or choose Add item and enter its DOI to fill in the details.',
  'guide.tour.library.s3':
    'If you come from Zotero, you can bring your whole library across later, in Settings, Import & export.',
  'guide.tour.library.try': 'Add one paper to the sample library.',
  'guide.tour.library.goal': 'Add a paper',
  'guide.tour.library.show': 'Add a paper for me',

  // Tour step 2: reading and highlighting.
  'guide.tour.reader.title': 'Read and highlight',
  'guide.tour.reader.s1': 'Open the sample PDF to read a paper without leaving Notebarn.',
  'guide.tour.reader.s2':
    'Select some words, choose Highlight, and type a note so your thought stays beside the passage.',
  'guide.tour.reader.s3': 'Every highlight is saved with the paper and listed under Highlights.',
  'guide.tour.reader.try': 'Highlight a passage in the sample PDF and add a note to it.',
  'guide.tour.reader.goal': 'Highlight a passage and add a note',
  'guide.tour.reader.show': 'Highlight a passage for me',

  // Tour step 3: writing.
  'guide.tour.write.title': 'Write',
  'guide.tour.write.s1': 'Pages are where your own thinking lives, away from the papers you read.',
  'guide.tour.write.s2':
    'Create a page, type a few lines, then type @ and pick a paper to link your note to it.',
  'guide.tour.write.s3': 'A link lets you jump from your note to the paper in one click.',
  'guide.tour.write.try': 'Create a page, type a note, and link it to a paper.',
  'guide.tour.write.goal_page': 'Create a page and type a note',
  'guide.tour.write.goal_link': 'Link the note to a paper',
  'guide.tour.write.show': 'Write a note for me',

  // Tour step 4: the canvas.
  'guide.tour.canvas.title': 'Canvas',
  'guide.tour.canvas.s1': 'A canvas is an open board for arranging ideas next to each other.',
  'guide.tour.canvas.s2':
    'Add a card, put a paper on the board by dragging it or choosing Add to canvas in the Library, then connect two cards.',
  'guide.tour.canvas.s3': 'Moving things around a canvas never changes your papers or pages.',
  'guide.tour.canvas.try': 'Add a card, add a paper, and connect two cards.',
  'guide.tour.canvas.goal_card': 'Add a card',
  'guide.tour.canvas.goal_paper': 'Put a paper on the canvas',
  'guide.tour.canvas.goal_connect': 'Connect two cards',
  'guide.tour.canvas.show': 'Build a small canvas for me',

  // Tour step 5: citing.
  'guide.tour.cite.title': 'Cite',
  'guide.tour.cite.s1': 'Type / in a page and choose Citation to cite a paper from your library.',
  'guide.tour.cite.s2':
    'Add a Bibliography block and the list of everything you cited appears by itself.',
  'guide.tour.cite.s3':
    'Change the citation style in Settings, and the citations and the list change together.',
  'guide.tour.cite.try': 'Insert a citation, show the bibliography, and switch the style.',
  'guide.tour.cite.goal_cite': 'Insert a citation',
  'guide.tour.cite.goal_list': 'Show the bibliography',
  'guide.tour.cite.goal_style': 'Switch the citation style',
  'guide.tour.cite.show': 'Cite a paper for me',

  // Tour step 6: checking references.
  'guide.tour.check.title': 'Check your references',
  'guide.tour.check.s1':
    'Check references looks for details that seem wrong, such as a title that does not match its record.',
  'guide.tour.check.s2':
    'Each result is a flag for you to look at, not a final answer, so read the reason and decide for yourself.',
  'guide.tour.check.s3_local':
    'Online lookups are off, so this check uses only what is on your computer and says so in its results.',
  'guide.tour.check.s3_lookups':
    'Online lookups are on, so this check also asks the public services you chose in Settings, Online lookups.',
  'guide.tour.check.try': 'Check the sample library and read one result.',
  'guide.tour.check.goal_run': 'Check the references',
  'guide.tour.check.goal_read': 'Read one result',
  'guide.tour.check.show': 'Check the library for me',

  // Tour step 7: backups.
  'guide.tour.backups.title': 'Keep it safe',
  'guide.tour.backups.s1':
    'Your work lives in one library on this computer, and Notebarn saves a backup of it every day.',
  'guide.tour.backups.s2':
    'Choose Back up now to make one yourself, and copy your backups to a USB drive or another disk from time to time.',
  'guide.tour.backups.s3':
    'You can also export your papers as BibTeX or JSON, in Settings, Import & export.',
  'guide.tour.backups.try': 'Make a backup now.',
  'guide.tour.backups.goal': 'Make a backup',
  'guide.tour.backups.show': 'Make a backup for me',

  // Tour step 8: AI is optional.
  'guide.tour.ai.title': 'AI is optional',
  'guide.tour.ai.s1': 'Notebarn works fully without AI, and nothing in it is paid for.',
  'guide.tour.ai.s2':
    'If you want AI help, add your own OpenAI key in Settings, AI; it is kept in your computer’s keychain and used only when you ask.',
  'guide.tour.ai.s3':
    'Before anything is sent you see a preview of exactly what will go, and you can mark any document No AI to keep it out.',
  'guide.tour.ai.try': 'Open the AI settings and read what is sent.',
  'guide.tour.ai.goal': 'Open the AI settings',
  'guide.tour.ai.show': 'Open the AI settings for me',

  // The user guide is in articleMessages.ts.
  ...articleMessages,

  // Example data the tour uses. The paper is made up and says so; nothing here is a real study.
  'guide.example.paper_title': 'Sleep and memory: a short example for the tour',
  'guide.example.paper_author_first': 'Example',
  'guide.example.paper_author_last': 'Author',
  'guide.example.paper_venue': 'Notebarn tour examples',
  'guide.example.paper_year': '2026',
  'guide.example.added_paper_title': 'A second example paper for the tour',
  'guide.example.pdf_notice':
    'This is an example paper made for the Notebarn tour. It is not a real study, so do not cite it.',
  'guide.example.pdf_heading': 'Sleep and memory',
  'guide.example.pdf_p1':
    'Students often stay up late to study. Many ask if this is a good way to remember more.',
  'guide.example.highlight_quote': 'Sleep helps the brain keep what it learned during the day.',
  'guide.example.pdf_p2':
    'Our example finding is simple. Sleep helps the brain keep what it learned during the day. A rested student can usually recall more than a tired one.',
  'guide.example.highlight_note': 'Check this claim against a second source.',
  'guide.example.page_title': 'My first note',
  'guide.example.page_text': 'Sleep seems to help memory. I want to read more about it.',
  'guide.example.card_question': 'Does sleep help memory?',
  'guide.example.card_evidence': 'What is the evidence?',
  'guide.example.canvas_name': 'Tour canvas',
} as const;

/** The key of one message of the tour or the guide. */
export type GuideKey = keyof typeof guideMessages;

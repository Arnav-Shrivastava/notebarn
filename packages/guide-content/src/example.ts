// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The made-up paper and notes the tour works with, so it never needs a person's own data. The text
 * is in `messages.ts` (the paper says it is an example); this lists what the app builds from it.
 */
export const TOUR_EXAMPLE = {
  /** Where the sample workspace is kept apart from every other: its fixed name in the library. */
  workspaceSlug: 'notebarn-tour-sample',
  workspaceIcon: '🧭',
  paper: {
    titleKey: 'guide.example.paper_title',
    firstNameKey: 'guide.example.paper_author_first',
    lastNameKey: 'guide.example.paper_author_last',
    venueKey: 'guide.example.paper_venue',
    yearKey: 'guide.example.paper_year',
  },
  addedPaperTitleKey: 'guide.example.added_paper_title',
  /** The lines of the sample PDF, in order. The first is the notice that it is not a real study. */
  pdfLineKeys: [
    'guide.example.pdf_notice',
    'guide.example.pdf_heading',
    'guide.example.pdf_p1',
    'guide.example.pdf_p2',
  ],
  highlightQuoteKey: 'guide.example.highlight_quote',
  highlightNoteKey: 'guide.example.highlight_note',
  pageTitleKey: 'guide.example.page_title',
  pageTextKey: 'guide.example.page_text',
  canvasNameKey: 'guide.example.canvas_name',
  cardQuestionKey: 'guide.example.card_question',
  cardEvidenceKey: 'guide.example.card_evidence',
} as const satisfies Record<string, unknown>;

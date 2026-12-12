// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * A manuscript: a page and the pages under it, written out as one document. This keeps the
 * sections in step with the page tree and gathers what an export needs.
 */

import type {
  DocNode,
  ExportKind,
  ExportOutcome,
  ManuscriptSection,
  ManuscriptSettings,
  Page,
} from '@notebarn/core';
import { documentPages } from './checklist';
import type { CitationSettings } from './citationStyle';
import { t } from './i18n';
import { ipc } from './ipc';
import { openPageEditor } from './openPageEditors';
import { readPageDocument } from './pageDocument';

export const MANUSCRIPT_EVENT = 'notebarn:manuscript';

/** Asks the app to open the manuscript view for a page. */
export function requestManuscript(page: Page): void {
  window.dispatchEvent(new CustomEvent<Page>(MANUSCRIPT_EVENT, { detail: page }));
}

export type TemplateId = 'article' | 'thesis';

interface TemplateSection {
  title: string;
  numbered: boolean;
}

const part = (title: string, numbered = true): TemplateSection => ({ title, numbered });

/** The headings of a common paper or thesis. Each becomes an empty sub-page to write in. */
export const TEMPLATES: Record<TemplateId, { name: string; sections: TemplateSection[] }> = {
  article: {
    name: t('manuscript.journal_article'),
    sections: [
      part(t('manuscript.abstract'), false),
      part(t('manuscript.introduction')),
      part(t('manuscript.methods')),
      part(t('manuscript.results')),
      part(t('manuscript.discussion')),
      part(t('manuscript.conclusion')),
    ],
  },
  thesis: {
    name: t('manuscript.thesis'),
    sections: [
      part(t('manuscript.abstract'), false),
      part(t('manuscript.acknowledgements'), false),
      part(t('manuscript.introduction')),
      part(t('manuscript.literature_review')),
      part(t('manuscript.methodology')),
      part(t('manuscript.results')),
      part(t('manuscript.discussion')),
      part(t('manuscript.conclusion')),
      part(t('manuscript.appendix'), false),
    ],
  },
};

export function newManuscript(page: Page): ManuscriptSettings {
  return {
    title: page.title,
    authors: '',
    affiliation: '',
    sections: [],
    wordGoal: null,
    pageSize: 'a4',
    numberHeadings: false,
  };
}

/** The page's own text comes without a heading of its own; each sub-page is headed by its title. */
function sectionFor(pageId: string, rootId: string): ManuscriptSection {
  const sub = pageId !== rootId;
  return { pageId, include: true, showTitle: sub, numbered: sub };
}

/** The saved sections, without pages that are gone and with new sub-pages added at the end. */
export function mergeSections(
  saved: ManuscriptSection[],
  pages: Page[],
  rootId: string,
): ManuscriptSection[] {
  const present = documentPages(pages, rootId, true);
  const kept = saved.filter((s) => present.includes(s.pageId));
  const known = new Set(kept.map((s) => s.pageId));
  const added = present.filter((id) => !known.has(id)).map((id) => sectionFor(id, rootId));
  return [...kept, ...added];
}

export function moveSection(
  sections: ManuscriptSection[],
  index: number,
  step: -1 | 1,
): ManuscriptSection[] {
  const to = index + step;
  const moved = sections[index];
  const other = sections[to];
  if (!moved || !other) return sections;
  const next = [...sections];
  next[index] = other;
  next[to] = moved;
  return next;
}

/** An open page may hold typing that has not been saved yet. */
export async function readSection(pageId: string): Promise<DocNode> {
  const open = openPageEditor(pageId);
  return open ? (open.getJSON() as DocNode) : readPageDocument(pageId);
}

export async function exportManuscript(options: {
  workspaceId: string;
  kind: ExportKind;
  manuscript: ManuscriptSettings;
  citation: CitationSettings;
  pageTitle: (pageId: string) => string;
}): Promise<ExportOutcome> {
  const { workspaceId, kind, manuscript, citation, pageTitle } = options;
  const included = manuscript.sections.filter((s) => s.include);
  const sections = await Promise.all(
    included.map(async (section) => ({
      heading: section.showTitle ? pageTitle(section.pageId) : null,
      numbered: section.numbered,
      doc: await readSection(section.pageId),
    })),
  );
  return ipc.exportManuscript({
    workspaceId,
    kind,
    styleId: citation.styleId,
    locale: citation.locale,
    pageSize: manuscript.pageSize,
    numberHeadings: manuscript.numberHeadings,
    title: manuscript.title,
    authors: manuscript.authors,
    affiliation: manuscript.affiliation,
    sections,
  });
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GuideKey } from './messages';

export interface GuideSection {
  id: string;
  headingKey: GuideKey;
  paragraphKeys: readonly GuideKey[];
  /** Short numbered steps shown after the paragraphs. */
  stepKeys?: readonly GuideKey[];
}

/** Where an article sits in the guide's contents list. */
export type GuideGroup = 'start' | 'use' | 'examples' | 'reference';

export interface GuideArticle {
  id: string;
  group: GuideGroup;
  titleKey: GuideKey;
  sections: readonly GuideSection[];
}

/** `section('library', 'add', 2)` is the section with paragraphs p1 and p2 of that article. */
function section(article: string, id: string, paragraphs: number, steps = 0): GuideSection {
  const base = `guide.article.${article}.${id}`;
  const numbered = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${base}.${prefix}${i + 1}` as GuideKey);
  return {
    id,
    headingKey: `${base}.heading` as GuideKey,
    paragraphKeys: numbered('p', paragraphs),
    ...(steps > 0 ? { stepKeys: numbered('s', steps) } : {}),
  };
}

function article(id: string, group: GuideGroup, sections: readonly GuideSection[]): GuideArticle {
  return { id, group, titleKey: `guide.article.${id}.title` as GuideKey, sections };
}

/**
 * The user guide, in the order the app and the website list it. The website builds one page from
 * each article; the Help window shows the same articles.
 */
export const GUIDE_ARTICLES: readonly GuideArticle[] = [
  article('start', 'start', [
    section('start', 'what', 2),
    section('start', 'install', 2),
    section('start', 'first', 2),
    section('start', 'tour', 2),
    section('start', 'help', 1),
  ]),
  article('library', 'use', [
    section('library', 'add', 2),
    section('library', 'zotero', 1, 3),
    section('library', 'organise', 2),
    section('library', 'find', 1),
    section('library', 'trash', 1),
  ]),
  article('reading', 'use', [
    section('reading', 'open', 1),
    section('reading', 'highlight', 2),
    section('reading', 'scanned', 1),
  ]),
  article('writing', 'use', [
    section('writing', 'pages', 1),
    section('writing', 'links', 1),
    section('writing', 'today', 1),
    section('writing', 'databases', 1),
    section('writing', 'out', 1),
  ]),
  article('canvas', 'use', [
    section('canvas', 'board', 1),
    section('canvas', 'connect', 1),
    section('canvas', 'select', 1),
  ]),
  article('cite', 'use', [
    section('cite', 'insert', 1),
    section('cite', 'list', 1),
    section('cite', 'style', 1),
    section('cite', 'manuscript', 1),
    section('cite', 'export', 1),
    section('cite', 'submit', 1),
  ]),
  article('check', 'use', [
    section('check', 'what', 2),
    section('check', 'run', 1),
    section('check', 'statuses', 2),
    section('check', 'read', 1),
    section('check', 'retractions', 1),
    section('check', 'lookups', 1),
  ]),
  article('discover', 'use', [
    section('discover', 'explore', 2),
    section('discover', 'follow', 1),
    section('discover', 'feed', 1),
    section('discover', 'schedule', 1),
  ]),
  article('backups', 'use', [
    section('backups', 'make', 1),
    section('backups', 'copy', 1),
    section('backups', 'restore', 1),
    section('backups', 'export', 1),
    section('backups', 'import', 1),
  ]),
  article('ai', 'use', [
    section('ai', 'own', 1),
    section('ai', 'sent', 1),
    section('ai', 'cost', 1),
    section('ai', 'off', 1),
  ]),
  article('example_zotero', 'examples', [
    section('example_zotero', 'intro', 2),
    section('example_zotero', 'one', 1),
    section('example_zotero', 'two', 1),
    section('example_zotero', 'three', 1),
    section('example_zotero', 'four', 1),
    section('example_zotero', 'five', 1),
    section('example_zotero', 'six', 1),
  ]),
  article('example_review', 'examples', [
    section('example_review', 'intro', 1),
    section('example_review', 'one', 1),
    section('example_review', 'two', 1),
    section('example_review', 'three', 1),
    section('example_review', 'four', 1),
    section('example_review', 'five', 1),
    section('example_review', 'six', 1),
    section('example_review', 'seven', 1),
  ]),
  article('example_recover', 'examples', [
    section('example_recover', 'intro', 1),
    section('example_recover', 'one', 1),
    section('example_recover', 'two', 1),
    section('example_recover', 'three', 2),
    section('example_recover', 'four', 1),
  ]),
  article('shortcuts', 'reference', [
    section('shortcuts', 'main', 1),
    section('shortcuts', 'keys', 1),
    section('shortcuts', 'sheet', 1),
  ]),
  article('troubleshooting', 'reference', [
    section('troubleshooting', 'warning', 1),
    section('troubleshooting', 'recovery', 2),
    section('troubleshooting', 'deleted', 1),
    section('troubleshooting', 'offline', 1),
    section('troubleshooting', 'pdf', 1),
    section('troubleshooting', 'ai', 1),
    section('troubleshooting', 'report', 1),
  ]),
  article('install', 'reference', [
    section('install', 'unsigned', 1),
    section('install', 'updates', 1),
  ]),
  article('faq', 'reference', [
    section('faq', 'free', 1),
    section('faq', 'data', 1),
    section('faq', 'ai', 1),
    section('faq', 'account', 1),
    section('faq', 'offline', 1),
    section('faq', 'out', 1),
    section('faq', 'fork', 1),
    section('faq', 'sample', 1),
  ]),
];

export type GuideArticleId = string;

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Gathers what the pre-submission checks need from the app and runs them. The checks themselves are
 * in `@notebarn/citations`. Nothing here asks anything outside the computer.
 */
import {
  type ChecklistInput,
  type ChecklistItem,
  type ChecklistPage,
  type ChecklistReference,
  type ChecklistReport,
  type CitationStyleId,
  citedReferenceIds,
  type LinkTarget,
  linkTargets,
  runChecklist,
} from '@notebarn/citations';
import type {
  ChecklistDismissal,
  ChecklistPageSettings,
  ChecklistReferenceData,
  LinkInput,
  Page,
} from '@notebarn/core';
import { ipc } from './ipc';
import { openPageEditor } from './openPageEditors';
import { readPageDocument } from './pageDocument';

export const CHECKLIST_EVENT = 'notebarn:check-page';

/** Asks the app to open the checklist for a page. */
export function requestChecklist(page: Page): void {
  window.dispatchEvent(new CustomEvent<Page>(CHECKLIST_EVENT, { detail: page }));
}

/** The page, and its sub-pages in the order the sidebar shows them when asked for. */
export function documentPages(pages: Page[], rootId: string, includeSubpages: boolean): string[] {
  if (!includeSubpages) return [rootId];
  const children = new Map<string, Page[]>();
  for (const page of pages) {
    if (page.deletedAt || !page.parentPageId) continue;
    children.set(page.parentPageId, [...(children.get(page.parentPageId) ?? []), page]);
  }
  const out: string[] = [];
  const visit = (id: string) => {
    if (out.includes(id)) return;
    out.push(id);
    const ordered = (children.get(id) ?? []).sort((a, b) => a.orderKey.localeCompare(b.orderKey));
    for (const child of ordered) visit(child.id);
  };
  visit(rootId);
  return out;
}

function toReference(data: ChecklistReferenceData): ChecklistReference {
  return {
    date: data.date,
    workId: data.workId,
    checkState: data.checkState,
    retracted: data.retracted,
    source: {
      id: data.id,
      itemType: data.itemType,
      title: data.title,
      authors: data.creators,
      year: data.date?.match(/\d{4}/)?.[0] ?? null,
      containerTitle: data.publicationTitle,
      volume: data.volume,
      issue: data.issue,
      pages: data.pages,
      publisher: data.publisher,
      doi: data.doi,
      url: data.url,
      arxivId: data.arxivId,
    },
  };
}

async function readPage(pageId: string): Promise<ChecklistPage> {
  // An open page may hold typing that has not been saved yet.
  const open = openPageEditor(pageId);
  return { pageId, doc: open ? open.getJSON() : await readPageDocument(pageId) };
}

async function fingerprint(item: ChecklistItem): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([item.code, ...item.identity]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ListedItem extends ChecklistItem {
  /** Tells this item from every other one in the run. */
  key: string;
  fingerprint: string;
  dismissal: ChecklistDismissal | null;
}

export interface ChecklistRun {
  report: ChecklistReport;
  items: ListedItem[];
  pageIds: string[];
  targets: LinkTarget[];
}

export const asLinkInputs = (targets: LinkTarget[]): LinkInput[] =>
  targets.map((t) => ({ kind: t.kind, value: t.value }));

export async function runPageChecklist(options: {
  workspaceId: string;
  pageId: string;
  settings: ChecklistPageSettings;
  style: CitationStyleId;
}): Promise<ChecklistRun> {
  const { workspaceId, pageId, settings, style } = options;
  const all = settings.includeSubpages ? await ipc.listPages(workspaceId) : [];
  const pageIds = documentPages(all, pageId, settings.includeSubpages);
  const pages = await Promise.all(pageIds.map(readPage));
  const data = await ipc.getChecklistData(
    workspaceId,
    citedReferenceIds(pages),
    settings.readingListId,
  );
  const input: ChecklistInput = {
    style,
    pages,
    references: new Map(data.references.map((r) => [r.id, toReference(r)])),
    duplicates: data.duplicates,
    readingList: !settings.readingListId
      ? { state: 'none' }
      : data.readingList
        ? { state: 'chosen', references: data.readingList }
        : { state: 'gone' },
    linkResults: [],
  };
  const targets = linkTargets(input);
  input.linkResults = await ipc.getLinkResults(workspaceId, asLinkInputs(targets));
  const report = runChecklist(input);

  const dismissals = await ipc.listChecklistDismissals(workspaceId, pageIds);
  const dismissed = new Map(dismissals.map((d) => [`${d.pageId}:${d.fingerprint}`, d]));
  const seen = new Map<string, number>();
  const items = await Promise.all(
    report.checks
      .flatMap((c) => c.items)
      .map(async (item) => ({ item, print: await fingerprint(item) })),
  );
  return {
    report,
    pageIds,
    targets,
    items: items.map(({ item, print }) => {
      const count = seen.get(print) ?? 0;
      seen.set(print, count + 1);
      return {
        ...item,
        key: `${print}:${count}`,
        fingerprint: print,
        dismissal: dismissed.get(`${item.pageId}:${print}`) ?? null,
      };
    }),
  };
}

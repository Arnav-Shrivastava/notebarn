// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { InboxItem, Page } from '@notebarn/core';
import { t } from './i18n';
import { ipc } from './ipc';
import { textToDoc, writeNewPageDocument } from './pageDocument';

/** The first line of a capture, trimmed to a sensible title length. */
export function titleOf(body: string, max = 120): string {
  const line = body.split('\n').find((l) => l.trim()) ?? '';
  const text = line.trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Makes a task from a capture. The text becomes the task name; it starts as "To do". */
export async function fileAsTask(item: InboxItem): Promise<string> {
  const { tasks } = await ipc.getWorkflowDatabases(item.workspaceId);
  const properties = await ipc.listProperties(tasks.id);
  const values: Record<string, unknown> = { [`${tasks.id}:title`]: titleOf(item.body) };
  // People can reshape the Tasks properties, so only fill in the ones that still exist.
  if (properties.some((p) => p.id === `${tasks.id}:status`)) values[`${tasks.id}:status`] = 'todo';
  const row = await ipc.createRow({ databaseId: tasks.id, values });
  await ipc.markInboxItemFiled(item.id, 'task', row.id);
  return row.id;
}

/** Makes a page from a capture, with the full text in its body. */
export async function fileAsPage(item: InboxItem): Promise<Page> {
  const page = await ipc.createPage({
    workspaceId: item.workspaceId,
    parentPageId: null,
    title: titleOf(item.body),
    icon: '📄',
    coverUrl: null,
    position: null,
  });
  await writeNewPageDocument(item.workspaceId, page.id, textToDoc(item.body));
  await ipc.markInboxItemFiled(item.id, 'page', page.id);
  return page;
}

export interface ReferenceFiling {
  referenceId: string;
  /** What happened, for the person: found online, or saved with only what we know. */
  message: string;
}

/**
 * Adds a captured DOI or link to the library. A DOI is looked up with the same resolvers as
 * "Add by identifier" (it may be queued if you are offline); a link becomes a web page entry
 * you can complete later.
 */
export async function fileAsReference(item: InboxItem): Promise<ReferenceFiling> {
  if (item.kind === 'doi') {
    const result = await ipc.addItemByIdentifier(item.workspaceId, item.body);
    await ipc.markInboxItemFiled(item.id, 'reference', result.item.reference.id);
    return { referenceId: result.item.reference.id, message: result.message };
  }
  const detail = await ipc.createItem({
    workspaceId: item.workspaceId,
    itemType: 'webpage',
    title: item.body,
    abstractText: null,
    publicationTitle: null,
    date: null,
    volume: null,
    issue: null,
    pages: null,
    publisher: null,
    language: null,
    doi: null,
    isbn: null,
    arxivId: null,
    pmid: null,
    url: item.body,
    citationKey: null,
    extraFields: null,
    status: 'to_read',
    creators: null,
    collectionIds: null,
    tags: null,
  });
  await ipc.markInboxItemFiled(item.id, 'reference', detail.reference.id);
  return {
    referenceId: detail.reference.id,
    message: t('inboxFiling.saved_to_your_library_as_a'),
  };
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode, Page } from '@notebarn/core';
import { dayLabel } from './database/dates';
import { referencesDatabaseId, referenceViewId } from './database/referenceFields';
import { tasksDatabaseId } from './database/workflowFields';
import { t } from './i18n';
import { ipc } from './ipc';
import { writeNewPageDocument } from './pageDocument';

/** The page title of a day, in the person's language: "Friday, 20 November 2026". */
export function dailyNoteTitle(day: string): string {
  return dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const heading = (text: string): DocNode => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text }],
});

const linkedView = (databaseId: string, viewId: string): DocNode => ({
  type: 'databaseBlock',
  attrs: { databaseId, viewId, mode: 'linked' },
});

/**
 * What a new daily note starts with: the tasks due today (or overdue) and the papers waiting
 * to be read, each a live view of its database, then room for notes. Editing either view edits
 * the built-in view, so a change to "Today" there applies everywhere.
 */
export function buildDailyNoteDoc(workspaceId: string): DocNode {
  const tasks = tasksDatabaseId(workspaceId);
  const references = referencesDatabaseId(workspaceId);
  return {
    type: 'doc',
    content: [
      heading(t('dailyNotes.tasks_for_today')),
      linkedView(tasks, `${tasks}:today`),
      heading(t('dailyNotes.reading_list')),
      linkedView(references, referenceViewId(references, 'view-to-read')),
      heading(t('dailyNotes.notes')),
      { type: 'paragraph' },
    ],
  };
}

/**
 * Opens the note of a day (`YYYY-MM-DD`), creating it the first time. A note that was created
 * but never given its starting content (the app closed in between) gets it now; a note the
 * person has edited, even to empty it, is left alone.
 */
export async function openDailyNote(workspaceId: string, day: string): Promise<Page> {
  const { page } = await ipc.getOrCreateDailyNote(workspaceId, day, dailyNoteTitle(day));
  const saved = await ipc.getPageYjsDoc(page.id);
  const untouched = (saved.snapshot?.length ?? 0) === 0 && (saved.updates?.length ?? 0) === 0;
  if (untouched) {
    // Make sure the databases the note points to exist before it shows them.
    await ipc.getWorkflowDatabases(workspaceId);
    await ipc.getReferencesDatabase(workspaceId);
    await writeNewPageDocument(workspaceId, page.id, buildDailyNoteDoc(workspaceId));
  }
  return page;
}

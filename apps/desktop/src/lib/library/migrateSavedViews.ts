// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type Database,
  type DatabaseView,
  type LegacySavedView,
  parseLegacyViews,
  type TranslatedView,
  translateSavedView,
} from '@notebarn/core';
import {
  DEFAULT_LIBRARY_VIEWS,
  REFERENCE_FIELDS,
  referencePropertyId,
  referenceViewId,
} from '../database/referenceFields';
import { ipc } from '../ipc';

/** Where the Phase 2 library kept its saved views. Kept after the move as a backup. */
export const LEGACY_VIEWS_KEY = 'notebarn_library_saved_views';
export const LEGACY_ACTIVE_VIEW_KEY = 'notebarn_library_active_view';
const DONE_KEY = 'notebarn_library_views_migrated';
const PROGRESS_KEY = 'notebarn_library_views_migration_progress';
/** The key a database view uses to remember which tab was open. */
const ACTIVE_TAB_PREFIX = 'notebarn_database_view_';

export interface ViewMigrationResult {
  /** Views now stored in the database. */
  migrated: number;
  /** Things a view could not keep, with the name of the view. */
  notes: { view: string; note: string }[];
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* A browser that refuses storage simply asks again next time. */
  }
}

function readProgress(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(read(PROGRESS_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function hasMigratedViews(): boolean {
  return read(DONE_KEY) !== null;
}

function patchFor(view: TranslatedView) {
  return {
    name: view.name,
    // An empty string clears a part of the view, so a default view loses a filter it no longer has.
    filterQuery: view.filter ? JSON.stringify(view.filter) : '',
    sortQuery: view.sorts.length > 0 ? JSON.stringify(view.sorts) : '',
    groupBy: view.group ? JSON.stringify(view.group) : '',
    layoutConfig: JSON.stringify(view.layout),
  };
}

const ITEM_TYPES = (() => {
  const itemType = REFERENCE_FIELDS.find((f) => f.key === 'item_type');
  try {
    const parsed = JSON.parse(itemType?.config ?? '{}') as {
      options?: { id: string; name: string }[];
    };
    return parsed.options ?? [];
  } catch {
    return [];
  }
})();

/**
 * Copies the saved views of the Phase 2 library (kept in `localStorage`) into the References
 * database, once. The four default views are updated in place; views the person made are added.
 * `localStorage` is left as it is so the old views remain as a backup.
 */
export function migrateSavedViews(
  database: Database,
  workspaceId: string,
): Promise<ViewMigrationResult | null> {
  // The library can ask twice at once (React runs effects twice in development, and the library
  // can be reopened while the first run is still going). Both get the same run, so no view is
  // added twice.
  running ??= copyViews(database, workspaceId).finally(() => {
    running = null;
  });
  return running;
}

let running: Promise<ViewMigrationResult | null> | null = null;

async function copyViews(
  database: Database,
  workspaceId: string,
): Promise<ViewMigrationResult | null> {
  if (hasMigratedViews()) return null;
  const legacy = parseLegacyViews(read(LEGACY_VIEWS_KEY));
  if (legacy.length === 0) {
    write(DONE_KEY, JSON.stringify({ at: new Date().toISOString(), views: 0 }));
    return null;
  }

  const [tags, existing] = await Promise.all([
    ipc.listTags(workspaceId),
    ipc.listViews(database.id),
  ]);
  const context = {
    propertyId: (field: string) => referencePropertyId(database.id, field as never),
    tags: tags.map((t) => ({ id: t.id, name: t.name })),
    itemTypes: ITEM_TYPES,
  };
  const existingIds = new Set(existing.map((v: DatabaseView) => v.id));
  const defaults = new Set(DEFAULT_LIBRARY_VIEWS.map((v) => v.slug));
  const progress = readProgress();
  const result: ViewMigrationResult = { migrated: 0, notes: [] };

  for (const old of legacy as LegacySavedView[]) {
    const translated = translateSavedView(old, context);
    const done = progress[old.id];
    let target = done && existingIds.has(done) ? done : null;
    if (!target && defaults.has(old.id)) {
      const seeded = referenceViewId(database.id, old.id);
      if (existingIds.has(seeded)) target = seeded;
    }
    if (target) {
      await ipc.updateView(target, patchFor(translated));
    } else {
      const created = await ipc.createView({
        databaseId: database.id,
        name: translated.name,
        viewType: 'table',
        filterQuery: translated.filter ? JSON.stringify(translated.filter) : null,
        sortQuery: translated.sorts.length > 0 ? JSON.stringify(translated.sorts) : null,
        groupBy: translated.group ? JSON.stringify(translated.group) : null,
        layoutConfig: JSON.stringify(translated.layout),
      });
      target = created.id;
      existingIds.add(created.id);
    }
    progress[old.id] = target;
    write(PROGRESS_KEY, JSON.stringify(progress));
    result.migrated += 1;
    for (const note of translated.notes) result.notes.push({ view: translated.name, note });
  }

  // Open the view that was open before.
  const activeLegacy = read(LEGACY_ACTIVE_VIEW_KEY);
  const activeTarget = activeLegacy ? progress[activeLegacy] : undefined;
  if (activeTarget) write(`${ACTIVE_TAB_PREFIX}${database.id}`, activeTarget);

  write(DONE_KEY, JSON.stringify({ at: new Date().toISOString(), views: result.migrated }));
  return result;
}

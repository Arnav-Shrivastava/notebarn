// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AggregateResult,
  Database,
  DatabaseRow,
  DatabaseView,
  GroupSummary,
  Property,
  QuerySpec,
} from '@notebarn/core';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

export const ROW_CHUNK = 200;
export const CARD_VIEW_CAP = 5000;

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return typeof error === 'string' ? error : t('useDatabase.something_went_wrong_try_again');
}

export { messageOf };

/** Bumps a counter whenever the given database (or any database) changes. */
export function useDatabaseChanges(databaseId: string | null): number {
  const [version, setVersion] = React.useState(0);
  React.useEffect(() => {
    const onChange = (event: Event) => {
      const changed = (event as CustomEvent<{ databaseId: string | null }>).detail?.databaseId;
      if (changed === null || changed === undefined || changed === databaseId) {
        setVersion((v) => v + 1);
      }
    };
    window.addEventListener('notebarn:database-changed', onChange);
    return () => window.removeEventListener('notebarn:database-changed', onChange);
  }, [databaseId]);
  return version;
}

export interface DatabaseMeta {
  database: Database | null;
  properties: Property[];
  views: DatabaseView[];
  error: string | null;
  loading: boolean;
}

/** Loads a database with its properties and views, and reloads them when they change. */
export function useDatabaseMeta(databaseId: string): DatabaseMeta {
  const version = useDatabaseChanges(databaseId);
  const [meta, setMeta] = React.useState<DatabaseMeta>({
    database: null,
    properties: [],
    views: [],
    error: null,
    loading: true,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` triggers a reload on purpose.
  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      ipc.getDatabase(databaseId),
      ipc.listProperties(databaseId),
      ipc.listViews(databaseId),
    ])
      .then(([database, properties, views]) => {
        if (!cancelled) setMeta({ database, properties, views, error: null, loading: false });
      })
      .catch((e) => {
        if (!cancelled) setMeta((m) => ({ ...m, error: messageOf(e), loading: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [databaseId, version]);

  return meta;
}

export interface RowWindow {
  total: number;
  groups: GroupSummary[];
  aggregates: AggregateResult[];
  /** The row at a position of the filtered result, or undefined while its chunk is loading. */
  getRow: (index: number) => DatabaseRow | undefined;
  /** Loads the chunks that cover `start` to `end` (inclusive) if they are not loaded yet. */
  ensureRange: (start: number, end: number) => void;
  /** Changes whenever the loaded data was replaced. */
  version: number;
  loading: boolean;
  error: string | null;
}

interface WindowState {
  total: number;
  groups: GroupSummary[];
  aggregates: AggregateResult[];
  chunks: Map<number, DatabaseRow[]>;
  version: number;
  loading: boolean;
  error: string | null;
}

/**
 * Loads rows of a query in chunks as they scroll into view. While a changed query or an edit is
 * being reloaded the previous rows stay on screen, so the table never flashes empty.
 */
export function useRowWindow(databaseId: string, spec: QuerySpec | null): RowWindow {
  const changes = useDatabaseChanges(databaseId);
  const specKey = JSON.stringify(spec);
  const [state, setState] = React.useState<WindowState>({
    total: 0,
    groups: [],
    aggregates: [],
    chunks: new Map(),
    version: 0,
    loading: true,
    error: null,
  });
  const generation = React.useRef(0);
  const inFlight = React.useRef(new Set<number>());
  const specRef = React.useRef(spec);
  specRef.current = spec;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` and `specKey` trigger a reload on purpose.
  React.useEffect(() => {
    const current = specRef.current;
    if (!current) return;
    const mine = ++generation.current;
    inFlight.current = new Set();
    ipc
      .queryDatabaseRows(databaseId, { ...current, limit: ROW_CHUNK, offset: 0 })
      .then((result) => {
        if (generation.current !== mine) return;
        setState((s) => ({
          total: Number(result.total),
          groups: result.groups,
          aggregates: result.aggregates,
          chunks: new Map([[0, result.rows]]),
          version: s.version + 1,
          loading: false,
          error: null,
        }));
      })
      .catch((e) => {
        if (generation.current === mine) {
          setState((s) => ({ ...s, loading: false, error: messageOf(e) }));
        }
      });
  }, [databaseId, specKey, changes]);

  const ensureRange = React.useCallback(
    (start: number, end: number) => {
      const current = specRef.current;
      if (!current) return;
      const mine = generation.current;
      const first = Math.floor(Math.max(0, start) / ROW_CHUNK);
      const last = Math.floor(Math.max(0, end) / ROW_CHUNK);
      for (let chunk = first; chunk <= last; chunk++) {
        if (state.chunks.has(chunk) || inFlight.current.has(chunk)) continue;
        if (chunk * ROW_CHUNK >= state.total) continue;
        inFlight.current.add(chunk);
        ipc
          .queryDatabaseRows(databaseId, {
            ...current,
            limit: ROW_CHUNK,
            offset: chunk * ROW_CHUNK,
          })
          .then((result) => {
            if (generation.current !== mine) return;
            setState((s) => {
              const chunks = new Map(s.chunks);
              chunks.set(chunk, result.rows);
              return { ...s, chunks };
            });
          })
          .catch((e) => {
            if (generation.current === mine) setState((s) => ({ ...s, error: messageOf(e) }));
          })
          .finally(() => inFlight.current.delete(chunk));
      }
    },
    [databaseId, state.chunks, state.total],
  );

  const getRow = React.useCallback(
    (index: number) => state.chunks.get(Math.floor(index / ROW_CHUNK))?.[index % ROW_CHUNK],
    [state.chunks],
  );

  return {
    total: state.total,
    groups: state.groups,
    aggregates: state.aggregates,
    getRow,
    ensureRange,
    version: state.version,
    loading: state.loading,
    error: state.error,
  };
}

export interface AllRows {
  rows: DatabaseRow[];
  total: number;
  groups: GroupSummary[];
  truncated: boolean;
  loading: boolean;
  error: string | null;
}

/** Loads up to `CARD_VIEW_CAP` rows at once, for views that show every row (board, gallery...). */
export function useAllRows(databaseId: string, spec: QuerySpec | null): AllRows {
  const changes = useDatabaseChanges(databaseId);
  const specKey = JSON.stringify(spec);
  const [state, setState] = React.useState<AllRows>({
    rows: [],
    total: 0,
    groups: [],
    truncated: false,
    loading: true,
    error: null,
  });
  const generation = React.useRef(0);
  const specRef = React.useRef(spec);
  specRef.current = spec;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` and `specKey` trigger a reload on purpose.
  React.useEffect(() => {
    const current = specRef.current;
    if (!current) return;
    const mine = ++generation.current;
    ipc
      .queryDatabaseRows(databaseId, { ...current, limit: CARD_VIEW_CAP, offset: 0 })
      .then((result) => {
        if (generation.current !== mine) return;
        const total = Number(result.total);
        setState({
          rows: result.rows,
          total,
          groups: result.groups,
          truncated: total > result.rows.length,
          loading: false,
          error: null,
        });
      })
      .catch((e) => {
        if (generation.current === mine) {
          setState((s) => ({ ...s, loading: false, error: messageOf(e) }));
        }
      });
  }, [databaseId, specKey, changes]);

  return state;
}

export interface CellEdit {
  rowId: string;
  propertyId: string;
  before: unknown;
  after: unknown;
}

/** Undo and redo of cell edits. Each entry is one user action, possibly touching many cells. */
export function useUndoStack(
  apply: (edits: CellEdit[], direction: 'undo' | 'redo') => Promise<void>,
) {
  const [past, setPast] = React.useState<CellEdit[][]>([]);
  const [future, setFuture] = React.useState<CellEdit[][]>([]);
  const busy = React.useRef(false);

  const record = React.useCallback((edits: CellEdit[]) => {
    if (edits.length === 0) return;
    setPast((p) => [...p.slice(-99), edits]);
    setFuture([]);
  }, []);

  const undo = React.useCallback(async () => {
    if (busy.current) return;
    const entry = past[past.length - 1];
    if (!entry) return;
    busy.current = true;
    try {
      await apply(entry, 'undo');
      setPast((p) => p.slice(0, -1));
      setFuture((f) => [...f, entry]);
    } finally {
      busy.current = false;
    }
  }, [apply, past]);

  const redo = React.useCallback(async () => {
    if (busy.current) return;
    const entry = future[future.length - 1];
    if (!entry) return;
    busy.current = true;
    try {
      await apply(entry, 'redo');
      setFuture((f) => f.slice(0, -1));
      setPast((p) => [...p, entry]);
    } finally {
      busy.current = false;
    }
  }, [apply, future]);

  return { record, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0 };
}

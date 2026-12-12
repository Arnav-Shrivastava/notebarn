// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AggregateSpec,
  ChatPassage,
  DatabaseRow,
  DatabaseView as DatabaseViewRecord,
  FilterNode,
  GroupSpec,
  Page,
  Property,
  QuerySpec,
  SortSpec,
} from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useToast,
} from '@notebarn/ui';
import {
  ArrowUpDown,
  CalendarDays,
  ChartGantt,
  Columns3,
  Filter,
  Layers,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Redo2,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react';
import * as React from 'react';
import {
  canBoardGroup,
  DEFAULT_LAYOUT,
  filterIsEmpty,
  parseFilter,
  parseGroup,
  parseLayout,
  parseSorts,
  parseValues,
  VIEW_TYPES,
  type ViewLayout,
  type ViewType,
  visibleProperties,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { NoAiMenuButton } from '../ai/NoAiControl';
import { MatrixCellContext } from './AiCellMark';
import { BoardView } from './BoardView';
import { CalendarView } from './CalendarView';
import { GalleryView, ListView } from './CardViews';
import { useMatrixFill } from './MatrixFill';
import { type RowOpenMode, RowPage } from './RowPage';
import { RowDragContext, type RowDragSource } from './rowDrag';
import { type CellChange, EMPTY_SELECTION, type SelectionState, TableView } from './TableView';
import { TimelineView } from './TimelineView';
import {
  type CellEdit,
  messageOf,
  useAllRows,
  useDatabaseMeta,
  useRowWindow,
  useUndoStack,
} from './useDatabase';
import {
  FilterPanel,
  GroupPanel,
  PropertiesPanel,
  SortPanel,
  ValueField,
  ViewOptionsPanel,
} from './ViewControls';

const VIEW_ICONS: Record<ViewType, React.ComponentType<{ className?: string }>> = {
  table: Table2,
  board: Columns3,
  list: List,
  gallery: LayoutGrid,
  calendar: CalendarDays,
  timeline: ChartGantt,
};

/** What a custom selection bar needs to act on the rows that are selected. */
export interface SelectionApi {
  /** How many rows are selected, counting every matching row when "select all" was chosen. */
  count: number;
  /** How many rows match the view. */
  total: number;
  /** The ids of the selected rows. Loads them when every matching row is selected. */
  resolveIds: () => Promise<string[]>;
  selectAll: () => void;
  clear: () => void;
}

export interface DatabaseViewProps {
  databaseId: string;
  workspaceId: string;
  /**
   * A filter put on top of the open view's own filter and never saved with the view. The Library
   * uses it for the collection, tag and search that are selected.
   */
  baseFilter?: FilterNode | null;
  /** Opens a row in the app's own panel instead of the standard row page. */
  onOpenRow?: (row: DatabaseRow) => void;
  /** Controls shown in the toolbar after the view settings. */
  toolbarStart?: React.ReactNode;
  /** Controls shown at the right end of the toolbar, before undo and redo. */
  toolbarEnd?: React.ReactNode;
  /** Replaces the bar shown above a table while rows are selected. */
  renderSelectionBar?: (api: SelectionApi) => React.ReactNode;
  /** What the "New" button does, and what it is called. */
  onNewRow?: () => void;
  newLabel?: string;
  /** Names this button for the first-run tour (`data-tour`). */
  newTour?: string;
  /** Shown instead of the standard message when no row matches. */
  renderEmpty?: (api: { filtered: boolean; clearViewFilter: () => void }) => React.ReactNode;
  /** The accessible name of the table. */
  gridLabel?: string;
  /** Leave out the database's name above the view tabs. */
  hideTitle?: boolean;
  /** Show how many rows match in the toolbar. */
  showCount?: boolean;
  /** Only offer the simple property types, for databases whose rows are not stored as rows. */
  simplePropertiesOnly?: boolean;
  /** Called with the number of rows that match, whenever it changes. */
  onTotalChange?: (total: number) => void;
  /** Kept up to date with the current selection, so the app can act on it from outside. */
  selectionRef?: React.MutableRefObject<SelectionApi | null>;
  /** Show one specific view without tabs (a linked database view embedded in a page). */
  fixedViewId?: string;
  embedded?: boolean;
  onOpenRowPage?: (page: Page, title: string) => void;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
  onOpenItem?: (referenceId: string) => void;
  /** Opens a paper at a page with some words marked (where an AI-filled cell was read). */
  onOpenPassage?: (passage: ChatPassage) => void;
  onOpenPage?: (pageId: string) => void;
  /** Makes rows, board cards and gallery cards drag sources (the Library: a paper for a canvas). */
  rowDrag?: RowDragSource;
  /** A table that is only read (a selection from a canvas): no way to add rows. */
  readOnly?: boolean;
}

const STORAGE_PREFIX = 'notebarn_database_view_';

function readStoredView(databaseId: string): string | null {
  try {
    return localStorage.getItem(STORAGE_PREFIX + databaseId);
  } catch {
    return null;
  }
}

function storeView(databaseId: string, viewId: string): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + databaseId, viewId);
  } catch {
    /* remembering the tab is a convenience only */
  }
}

function NameDialog({
  title,
  label,
  initial,
  action,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial: string;
  action: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = React.useState(initial);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onSubmit(name.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <input
            autoFocus
            aria-label={label}
            className="my-4 h-9 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-page)] px-3 text-[14px]"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('databaseView.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={!name.trim()}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SIMPLE_PROPERTY_TYPES = [
  'text',
  'number',
  'select',
  'multi_select',
  'status',
  'date',
  'checkbox',
  'url',
  'email',
  'phone',
  'rating',
  'doi',
  'page_range',
];

export function DatabaseView({
  databaseId,
  workspaceId,
  baseFilter = null,
  onOpenRow: onOpenRowOverride,
  toolbarStart,
  toolbarEnd,
  renderSelectionBar,
  onNewRow,
  newLabel = t('databaseView.new'),
  newTour,
  renderEmpty,
  gridLabel = t('databaseView.database_table'),
  hideTitle = false,
  showCount = false,
  simplePropertiesOnly = false,
  onTotalChange,
  selectionRef,
  fixedViewId,
  embedded = false,
  onOpenRowPage,
  onOpenPdf,
  onOpenItem,
  onOpenPassage,
  onOpenPage,
  rowDrag,
  readOnly = false,
}: DatabaseViewProps) {
  const { toast } = useToast();
  const meta = useDatabaseMeta(databaseId);
  const [activeId, setActiveId] = React.useState<string | null>(() => readStoredView(databaseId));
  const view: DatabaseViewRecord | undefined =
    meta.views.find((v) => v.id === (fixedViewId ?? activeId)) ?? meta.views[0];
  const viewType = (view?.viewType ?? 'table') as ViewType;

  // Layout changes show immediately and are saved in the background.
  const [layoutOverride, setLayoutOverride] = React.useState<Partial<ViewLayout> | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a reloaded view replaces the local override.
  React.useEffect(() => setLayoutOverride(null), [view?.id, view?.layoutConfig]);
  const layout = React.useMemo<ViewLayout>(
    () => ({ ...parseLayout(view), ...(layoutOverride ?? {}) }),
    [view, layoutOverride],
  );

  const filter = React.useMemo(() => parseFilter(view), [view]);
  const sorts = React.useMemo(() => parseSorts(view), [view]);
  const groupBy = React.useMemo(() => parseGroup(view), [view]);

  const spec = React.useMemo<QuerySpec | null>(() => {
    if (!view) return null;
    const aggregates: AggregateSpec[] =
      viewType === 'table'
        ? Object.entries(layout.aggregates).map(([propertyId, op]) => ({ propertyId, op }))
        : [];
    const own = filterIsEmpty(filter) ? null : filter;
    const scoped = baseFilter && !filterIsEmpty(baseFilter) ? baseFilter : null;
    const combined: FilterNode | null =
      scoped && own ? { kind: 'group', logic: 'and', filters: [scoped, own] } : (scoped ?? own);
    return {
      filter: combined,
      sorts,
      groupBy,
      aggregates,
    };
  }, [view, viewType, layout.aggregates, filter, sorts, groupBy, baseFilter]);

  const tableRows = useRowWindow(databaseId, viewType === 'table' ? spec : null);
  const allRows = useAllRows(databaseId, viewType === 'table' ? null : spec);
  const queryError = viewType === 'table' ? tableRows.error : allRows.error;

  const shownProperties = React.useMemo(
    () => visibleProperties(meta.properties, layout),
    [meta.properties, layout],
  );

  const showError = React.useCallback(
    (message: string) =>
      toast({
        title: t('databaseView.that_did_not_work'),
        description: message,
        variant: 'danger',
      }),
    [toast],
  );

  // Saving a view

  const saveView = React.useCallback(
    async (patch: Parameters<typeof ipc.updateView>[1]) => {
      if (!view) return;
      try {
        await ipc.updateView(view.id, patch);
      } catch (e) {
        showError(messageOf(e));
      }
    },
    [view, showError],
  );

  const saveLayout = React.useCallback(
    (patch: Partial<ViewLayout>) => {
      setLayoutOverride((current) => ({ ...(current ?? {}), ...patch }));
      void saveView({ layoutConfig: JSON.stringify({ ...layout, ...patch }) });
    },
    [layout, saveView],
  );

  const saveFilter = (next: FilterNode | null) =>
    saveView({ filterQuery: next ? JSON.stringify(next) : '' });
  const saveSorts = (next: SortSpec[]) =>
    saveView({ sortQuery: next.length ? JSON.stringify(next) : '' });
  const saveGroup = (next: GroupSpec | null) =>
    saveView({ groupBy: next ? JSON.stringify(next) : '' });

  // Editing cells, with undo

  const applyUndoable = React.useCallback(
    async (edits: CellEdit[], direction: 'undo' | 'redo') => {
      const byRow = new Map<string, Record<string, unknown>>();
      for (const edit of edits) {
        const values = byRow.get(edit.rowId) ?? {};
        values[edit.propertyId] = direction === 'undo' ? edit.before : edit.after;
        byRow.set(edit.rowId, values);
      }
      try {
        for (const [rowId, values] of byRow) await ipc.updateRow(rowId, { values });
      } catch (e) {
        showError(messageOf(e));
        throw e;
      }
    },
    [showError],
  );
  const undo = useUndoStack(applyUndoable);

  const applyEdits = React.useCallback(
    async (changes: CellChange[]) => {
      const byRow = new Map<string, { values: Record<string, unknown>; edits: CellEdit[] }>();
      for (const { row, property, value } of changes) {
        const entry = byRow.get(row.id) ?? { values: {}, edits: [] };
        entry.values[property.id] = value;
        entry.edits.push({
          rowId: row.id,
          propertyId: property.id,
          before: parseValues(row)[property.id] ?? null,
          after: value,
        });
        byRow.set(row.id, entry);
      }
      const done: CellEdit[] = [];
      try {
        for (const [rowId, entry] of byRow) {
          await ipc.updateRow(rowId, { values: entry.values });
          done.push(...entry.edits);
        }
      } finally {
        undo.record(done);
      }
    },
    [undo],
  );

  const editOne = React.useCallback(
    (row: DatabaseRow, property: Property, value: unknown) =>
      applyEdits([{ row, property, value }]).catch((e) => {
        showError(messageOf(e));
        throw e;
      }),
    [applyEdits, showError],
  );

  // Rows

  const addRow = React.useCallback(
    async (initial?: Record<string, unknown>) => {
      try {
        await ipc.createRow({ databaseId, values: initial ?? {} });
      } catch (e) {
        showError(messageOf(e));
      }
    },
    [databaseId, showError],
  );

  const addRowInGroup = React.useCallback(
    (key?: unknown) => {
      const initial: Record<string, unknown> = {};
      if (groupBy && key !== null && key !== undefined) initial[groupBy.propertyId] = key;
      void addRow(initial);
    },
    [addRow, groupBy],
  );

  const [opened, setOpened] = React.useState<{ row: DatabaseRow; mode: RowOpenMode } | null>(null);
  const openRow = React.useCallback(
    async (row: DatabaseRow) => {
      if (onOpenRowOverride) {
        onOpenRowOverride(row);
        return;
      }
      const mode = layout.openMode;
      if (mode === 'page' && onOpenRowPage) {
        try {
          const page = await ipc.ensureRowPage(row.id);
          const title = meta.properties.find((p) => p.propertyType === 'title');
          const value = title ? parseValues(row)[title.id] : null;
          onOpenRowPage(
            page,
            typeof value === 'string' && value ? value : t('databaseView.untitled'),
          );
        } catch (e) {
          showError(messageOf(e));
        }
        return;
      }
      setOpened({ row, mode: mode === 'page' ? 'modal' : mode });
    },
    [layout.openMode, onOpenRowPage, onOpenRowOverride, meta.properties, showError],
  );

  // Keep an opened row fresh after edits.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the row id and the database change matter.
  React.useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    ipc
      .getRow(opened.row.id)
      .then((fresh) => {
        if (!cancelled) setOpened((o) => (o ? { ...o, row: fresh } : o));
      })
      .catch(() => {
        if (!cancelled) setOpened(null);
      });
    return () => {
      cancelled = true;
    };
  }, [meta.properties, tableRows.version, allRows.rows]);

  // Selection and bulk actions

  const [selection, setSelection] = React.useState<SelectionState>(EMPTY_SELECTION);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different view starts with no selection.
  React.useEffect(() => setSelection(EMPTY_SELECTION), [view?.id, viewType]);
  const selectedCount = selection.all ? tableRows.total : selection.ids.size;
  const [bulkEditOpen, setBulkEditOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [bulkProperty, setBulkProperty] = React.useState<string>('');
  const [bulkValue, setBulkValue] = React.useState<unknown>(null);

  const resolveSelectedRows = async (): Promise<DatabaseRow[]> => {
    if (selection.all && spec) {
      const result = await ipc.queryDatabaseRows(databaseId, {
        ...spec,
        aggregates: [],
        limit: 20000,
        offset: 0,
      });
      return result.rows;
    }
    return Promise.all([...selection.ids].map((id) => ipc.getRow(id)));
  };

  const bulkApply = async () => {
    const property = meta.properties.find((p) => p.id === bulkProperty);
    if (!property) return;
    try {
      const rows = await resolveSelectedRows();
      await applyEdits(rows.map((row) => ({ row, property, value: bulkValue })));
      setBulkEditOpen(false);
      setSelection(EMPTY_SELECTION);
    } catch (e) {
      showError(messageOf(e));
    }
  };

  const bulkDelete = async () => {
    try {
      const rows = await resolveSelectedRows();
      for (const row of rows) await ipc.deleteRow(row.id, databaseId);
      setConfirmDelete(false);
      setSelection(EMPTY_SELECTION);
      toast({ title: t('database.rows_deleted', { count: rows.length }) });
    } catch (e) {
      showError(messageOf(e));
    }
  };

  const selectionApi: SelectionApi = {
    count: selectedCount,
    total: tableRows.total,
    resolveIds: async () => {
      if (selection.all && spec) {
        const result = await ipc.queryDatabaseRows(databaseId, {
          ...spec,
          aggregates: [],
          groupBy: null,
          limit: 20000,
          offset: 0,
        });
        return result.rows.map((r) => r.id);
      }
      return [...selection.ids];
    },
    selectAll: () => setSelection({ ids: selection.ids, all: true }),
    clear: () => setSelection(EMPTY_SELECTION),
  };

  if (selectionRef) selectionRef.current = selectionApi;

  const matrix = useMatrixFill({
    databaseId,
    workspaceId,
    properties: meta.properties,
    totalCount: tableRows.total,
    selectedCount,
    resolveSelected: selectionApi.resolveIds,
    onOpenPassage,
  });

  const [propertiesOpen, setPropertiesOpen] = React.useState(false);
  const [focusNewProperty, setFocusNewProperty] = React.useState(false);

  const matchingTotal = viewType === 'table' ? tableRows.total : allRows.total;
  const matchingLoading = viewType === 'table' ? tableRows.loading : allRows.loading;
  React.useEffect(() => {
    if (!matchingLoading) onTotalChange?.(matchingTotal);
  }, [matchingTotal, matchingLoading, onTotalChange]);

  // Views: tabs and management

  const [naming, setNaming] = React.useState<
    { kind: 'create'; type: ViewType } | { kind: 'rename' } | null
  >(null);
  const [deletingView, setDeletingView] = React.useState(false);

  const selectView = (id: string) => {
    setActiveId(id);
    storeView(databaseId, id);
  };

  const defaultLayoutFor = (type: ViewType): Partial<ViewLayout> => {
    const date = meta.properties.find((p) => p.propertyType === 'date');
    return type === 'calendar' || type === 'timeline' ? { dateProperty: date?.id ?? null } : {};
  };

  const createView = async (type: ViewType, name: string) => {
    try {
      const board = meta.properties.find(
        (p) => canBoardGroup(p.propertyType) && p.propertyType !== 'checkbox',
      );
      const created = await ipc.createView({
        databaseId,
        name,
        viewType: type,
        groupBy:
          type === 'board' && board
            ? JSON.stringify({ propertyId: board.id, direction: 'asc' })
            : null,
        layoutConfig: JSON.stringify({ ...DEFAULT_LAYOUT, ...defaultLayoutFor(type) }),
      });
      selectView(created.id);
    } catch (e) {
      showError(messageOf(e));
    }
  };

  const changeType = async (type: ViewType) => {
    if (!view) return;
    const patch: Parameters<typeof ipc.updateView>[1] = { viewType: type };
    if (type === 'board' && !groupBy) {
      const board = meta.properties.find(
        (p) => canBoardGroup(p.propertyType) && p.propertyType !== 'checkbox',
      );
      if (board) patch.groupBy = JSON.stringify({ propertyId: board.id, direction: 'asc' });
    }
    const extra = defaultLayoutFor(type);
    if ((extra.dateProperty && !layout.dateProperty) || Object.keys(extra).length > 0) {
      if (!layout.dateProperty && extra.dateProperty)
        patch.layoutConfig = JSON.stringify({ ...layout, ...extra });
    }
    await saveView(patch);
  };

  const deleteProperty = async (property: Property) => {
    try {
      await ipc.deleteProperty(property.id, databaseId);
    } catch (e) {
      showError(messageOf(e));
    }
  };

  // Keyboard undo and redo for the whole database area

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      return;
    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      void undo.undo().catch(() => undefined);
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      void undo.redo().catch(() => undefined);
    }
  };

  if (meta.error && !meta.database) {
    return (
      <div role="alert" className="p-6 text-[14px] text-[var(--danger)]">
        {meta.error}
      </div>
    );
  }
  if (!meta.database || !view) {
    return (
      <div className="p-6 text-[14px] text-[var(--text-tertiary)]">
        {t('databaseView.loading_database')}
      </div>
    );
  }

  const filterCount = filter ? countConditions(filter) : 0;
  const total = viewType === 'table' ? tableRows.total : allRows.total;
  const loading = viewType === 'table' ? tableRows.loading : allRows.loading;

  return (
    <section
      aria-label={meta.database.name}
      data-testid="database-view"
      data-view-type={viewType}
      className="relative flex h-full min-h-0 flex-col bg-[var(--bg-page)]"
      onKeyDown={onKeyDown}
    >
      {/* Title and view tabs */}
      <header className={embedded ? 'px-3 pt-2' : 'px-6 pt-4'}>
        {!hideTitle && (
          <DatabaseTitle
            name={meta.database.name}
            embedded={embedded}
            onRename={(name) =>
              ipc.updateDatabase(databaseId, { name }).catch((e) => showError(messageOf(e)))
            }
          />
        )}
        {!fixedViewId && (
          <div className="mt-2 flex items-center gap-1 border-b border-[var(--border)]">
            <div
              role="tablist"
              aria-label={t('databaseView.views')}
              className="flex items-center gap-1"
            >
              {meta.views.map((v) => {
                const Icon =
                  VIEW_ICONS[
                    (v.viewType as ViewType) in VIEW_ICONS ? (v.viewType as ViewType) : 'table'
                  ];
                const active = v.id === view.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-view-id={v.id}
                    className={`-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-[13px] ${active ? 'border-[var(--accent)] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
                    onClick={() => selectView(v.id)}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {v.name}
                  </button>
                );
              })}
            </div>
            {/* Not modal: a modal menu rebuilds the node view when the database is embedded in a page. */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <IconButton
                  aria-label={t('databaseView.add_a_view')}
                  icon={<Plus className="h-3.5 w-3.5" />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>{t('databaseView.new_view')}</DropdownMenuLabel>
                {VIEW_TYPES.map(({ type, label }) => {
                  const Icon = VIEW_ICONS[type];
                  return (
                    <DropdownMenuItem
                      key={type}
                      onSelect={() => setNaming({ kind: 'create', type })}
                    >
                      <Icon className="mr-2 h-4 w-4" aria-hidden="true" />
                      {label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <IconButton
                  aria-label={t('databaseView.view_actions')}
                  icon={<MoreHorizontal className="h-3.5 w-3.5" />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>{t('databaseView.layout')}</DropdownMenuLabel>
                {VIEW_TYPES.map(({ type, label }) => (
                  <DropdownMenuItem key={type} onSelect={() => void changeType(type)}>
                    {label}
                    {type === viewType ? ' ✓' : ''}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setNaming({ kind: 'rename' })}>
                  {t('databaseView.rename_view')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    void ipc
                      .duplicateView(view.id)
                      .then((copy) => selectView(copy.id))
                      .catch((e) => showError(messageOf(e)))
                  }
                >
                  {t('databaseView.duplicate_view')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={meta.views.length <= 1}
                  onSelect={() => setDeletingView(true)}
                >
                  {t('databaseView.delete_view')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>

      {/* Toolbar */}
      <div
        className={`flex flex-wrap items-center gap-1 py-2 ${embedded ? 'px-3' : 'px-6'}`}
        role="toolbar"
        aria-label={t('databaseView.view_controls')}
      >
        <ControlPopover
          label={t('databaseView.filter')}
          icon={<Filter className="h-3.5 w-3.5" />}
          badge={filterCount}
        >
          <FilterPanel
            filter={filter}
            properties={meta.properties}
            onChange={(f) => void saveFilter(f)}
          />
        </ControlPopover>
        <ControlPopover
          label={t('databaseView.sort')}
          icon={<ArrowUpDown className="h-3.5 w-3.5" />}
          badge={sorts.length}
        >
          <SortPanel
            sorts={sorts}
            properties={meta.properties}
            onChange={(s) => void saveSorts(s)}
          />
        </ControlPopover>
        <ControlPopover
          label={t('databaseView.group')}
          icon={<Layers className="h-3.5 w-3.5" />}
          badge={groupBy ? 1 : 0}
        >
          <GroupPanel
            group={groupBy}
            properties={meta.properties}
            onChange={(g) => void saveGroup(g)}
          />
        </ControlPopover>
        <NoAiMenuButton
          workspaceId={workspaceId}
          entityType="database"
          entityId={databaseId}
          className="inline-flex h-7 items-center rounded-md px-2 text-xs text-text-secondary hover:bg-hover"
        />
        <ControlPopover
          label={t('databaseView.properties')}
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          badge={0}
          open={propertiesOpen}
          onOpenChange={(open) => {
            setPropertiesOpen(open);
            if (!open) setFocusNewProperty(false);
          }}
        >
          <PropertiesPanel
            workspaceId={workspaceId}
            properties={meta.properties}
            layout={layout}
            allowedTypes={simplePropertiesOnly ? SIMPLE_PROPERTY_TYPES : undefined}
            autoFocusNew={focusNewProperty}
            onToggleHidden={(id) =>
              saveLayout({
                hidden: layout.hidden.includes(id)
                  ? layout.hidden.filter((h) => h !== id)
                  : [...layout.hidden, id],
              })
            }
            onCreate={async (form) => {
              try {
                if (form.type === 'relation') {
                  await ipc.createRelationProperty({
                    databaseId,
                    name: form.name,
                    targetDatabaseId: form.targetDatabaseId ?? '',
                    twoWay: form.twoWay ?? false,
                  });
                } else if (form.type === 'rollup') {
                  await ipc.createRollupProperty({
                    databaseId,
                    name: form.name,
                    relationPropertyId: form.relationPropertyId ?? '',
                    targetPropertyId: form.targetPropertyId ?? '',
                    calculation: form.calculation ?? 'count',
                  });
                } else {
                  await ipc.createProperty({
                    databaseId,
                    name: form.name,
                    propertyType: form.type,
                    config:
                      form.type === 'formula'
                        ? JSON.stringify({ expression: form.expression ?? '' })
                        : form.options
                          ? JSON.stringify({ options: form.options })
                          : null,
                  });
                }
              } catch (e) {
                showError(messageOf(e));
              }
            }}
            onRename={async (property, name) => {
              try {
                await ipc.updateProperty(property.id, { name });
              } catch (e) {
                showError(messageOf(e));
              }
            }}
            onSaveOptions={async (property, options) => {
              try {
                await ipc.updateProperty(property.id, { config: JSON.stringify({ options }) });
              } catch (e) {
                showError(messageOf(e));
              }
            }}
            onDelete={deleteProperty}
          />
        </ControlPopover>
        <ControlPopover
          label={t('databaseView.options')}
          icon={<Settings2 className="h-3.5 w-3.5" />}
          badge={0}
        >
          <ViewOptionsPanel
            viewType={viewType}
            layout={layout}
            properties={meta.properties}
            onChange={saveLayout}
          />
        </ControlPopover>
        {fixedViewId && (
          <select
            aria-label={t('databaseView.layout')}
            className="h-7 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
            value={viewType}
            onChange={(e) => void changeType(e.target.value as ViewType)}
          >
            {VIEW_TYPES.map(({ type, label }) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        )}
        {toolbarStart}
        <div className="flex-1" />
        {showCount && (
          <span
            className="px-1 text-[12px] text-[var(--text-tertiary)]"
            data-testid="item-count"
            aria-live="polite"
          >
            {t('count.items', { count: total, n: total.toLocaleString() })}
          </span>
        )}
        {toolbarEnd}
        {matrix.enabled && !readOnly && viewType === 'table' ? (
          <Button
            size="sm"
            variant="secondary"
            data-testid="matrix-fill-button"
            onClick={() => matrix.open()}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {t('matrix.fill_button')}
          </Button>
        ) : null}
        <IconButton
          aria-label={t('databaseView.undo')}
          disabled={!undo.canUndo}
          icon={<Undo2 className="h-3.5 w-3.5" />}
          onClick={() => void undo.undo().catch(() => undefined)}
        />
        <IconButton
          aria-label={t('databaseView.redo')}
          disabled={!undo.canRedo}
          icon={<Redo2 className="h-3.5 w-3.5" />}
          onClick={() => void undo.redo().catch(() => undefined)}
        />
        {readOnly ? null : (
          <Button
            size="sm"
            variant="primary"
            data-tour={newTour}
            onClick={() => (onNewRow ? onNewRow() : addRowInGroup())}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {newLabel}
          </Button>
        )}
      </div>

      {selectedCount > 0 && viewType === 'table' && renderSelectionBar?.(selectionApi)}
      {selectedCount > 0 && viewType === 'table' && !renderSelectionBar && (
        <div
          className={`mb-1 flex items-center gap-2 bg-[var(--bg-selected)] py-1.5 text-[13px] ${embedded ? 'px-3' : 'px-6'}`}
          role="status"
          data-testid="bulk-bar"
        >
          <span>
            {t('database.rows_selected', {
              count: selectedCount,
              n: selectedCount.toLocaleString(),
            })}
          </span>
          {!selection.all && selection.ids.size < tableRows.total && (
            <button
              type="button"
              className="underline"
              onClick={() => setSelection({ ids: selection.ids, all: true })}
            >
              {t('databaseView.select_all', { total: tableRows.total.toLocaleString() })}
            </button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setBulkEditOpen(true);
              setBulkProperty('');
              setBulkValue(null);
            }}
          >
            {t('databaseView.set_property')}
          </Button>
          {matrix.enabled && !readOnly ? (
            <Button
              size="sm"
              variant="ghost"
              data-testid="matrix-fill-selected"
              onClick={() => matrix.open({ selected: true })}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('matrix.fill_button')}
            </Button>
          ) : null}
          <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('databaseView.delete')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelection(EMPTY_SELECTION)}>
            {t('databaseView.clear_selection')}
          </Button>
        </div>
      )}

      {matrix.surfaces}

      {queryError && (
        <div
          role="alert"
          className={`mb-2 flex items-center gap-3 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-2 text-[13px] text-[var(--danger)] ${embedded ? 'mx-3' : 'mx-6'}`}
        >
          <span className="flex-1">{queryError}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void saveView({ filterQuery: '', sortQuery: '', groupBy: '' })}
          >
            {t('databaseView.reset_filter_sorts_and_grouping')}
          </Button>
        </div>
      )}

      {/* The layout */}
      <RowDragContext.Provider value={rowDrag ?? null}>
        <div className="relative min-h-0 flex-1">
          {viewType === 'table' ? (
            <MatrixCellContext.Provider value={matrix.cells}>
              <TableView
                properties={shownProperties}
                layout={layout}
                rows={tableRows}
                groupBy={groupBy}
                selection={selection}
                onSelectionChange={setSelection}
                onEdit={applyEdits}
                onOpenRow={(row) => void openRow(row)}
                onAddRow={readOnly ? undefined : addRowInGroup}
                onLayoutChange={saveLayout}
                onError={showError}
                ariaLabel={gridLabel}
                onAddProperty={() => {
                  setFocusNewProperty(true);
                  setPropertiesOpen(true);
                }}
              />
            </MatrixCellContext.Provider>
          ) : viewType === 'board' ? (
            <BoardView
              properties={meta.properties}
              layout={layout}
              data={allRows}
              groupBy={groupBy}
              onOpenRow={(row) => void openRow(row)}
              onEdit={applyEdits}
              onAddRow={(initial) => void addRow(initial)}
              onLayoutChange={saveLayout}
              onPickGroup={(propertyId) => void saveGroup({ propertyId, direction: 'asc' })}
            />
          ) : viewType === 'list' ? (
            <ListView
              properties={meta.properties}
              layout={layout}
              data={allRows}
              onOpenRow={(row) => void openRow(row)}
            />
          ) : viewType === 'gallery' ? (
            <GalleryView
              properties={meta.properties}
              layout={layout}
              data={allRows}
              onOpenRow={(row) => void openRow(row)}
            />
          ) : viewType === 'calendar' ? (
            <CalendarView
              properties={meta.properties}
              layout={layout}
              data={allRows}
              onOpenRow={(row) => void openRow(row)}
              onEdit={applyEdits}
              onLayoutChange={saveLayout}
              onAddRow={(initial) => void addRow(initial)}
            />
          ) : (
            <TimelineView
              properties={meta.properties}
              layout={layout}
              data={allRows}
              onOpenRow={(row) => void openRow(row)}
              onEdit={applyEdits}
              onLayoutChange={saveLayout}
            />
          )}
          {loading && total === 0 && (
            <p className="absolute left-6 top-3 text-[13px] text-[var(--text-tertiary)]">
              {t('databaseView.loading_rows')}
            </p>
          )}
          {!loading && total === 0 && !queryError && renderEmpty && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg-page)] p-8">
              {renderEmpty({
                filtered: Boolean(filter) || Boolean(baseFilter),
                clearViewFilter: () => void saveView({ filterQuery: '' }),
              })}
            </div>
          )}
          {!loading && total === 0 && !queryError && !renderEmpty && (
            <p
              className="pointer-events-none absolute inset-x-0 top-16 text-center text-[13px] text-[var(--text-tertiary)]"
              data-testid="empty-rows"
            >
              {filter
                ? t('databaseView.no_rows_match_these_filters')
                : t('databaseView.no_rows_yet_choose_new_to')}
            </p>
          )}
          {opened && (
            <RowPage
              row={opened.row}
              properties={meta.properties}
              mode={opened.mode}
              onClose={() => setOpened(null)}
              onEdit={editOne}
              onOpenFullPage={
                onOpenRowPage
                  ? (page, title) => {
                      setOpened(null);
                      onOpenRowPage(page, title);
                    }
                  : undefined
              }
              onOpenPdf={onOpenPdf}
              onOpenItem={onOpenItem}
              onOpenPage={onOpenPage}
            />
          )}
        </div>
      </RowDragContext.Provider>

      {/* Dialogs */}
      {naming && (
        <NameDialog
          title={
            naming.kind === 'create' ? t('databaseView.new_view') : t('databaseView.rename_view')
          }
          label={t('databaseView.view_name')}
          initial={
            naming.kind === 'create'
              ? (VIEW_TYPES.find((t) => t.type === naming.type)?.label ?? t('databaseView.view'))
              : view.name
          }
          action={
            naming.kind === 'create' ? t('databaseView.create_view') : t('databaseView.rename')
          }
          onClose={() => setNaming(null)}
          onSubmit={(name) => {
            const current = naming;
            setNaming(null);
            if (current.kind === 'create') void createView(current.type, name);
            else void saveView({ name });
          }}
        />
      )}
      <Dialog open={deletingView} onOpenChange={setDeletingView}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('databaseView.delete_this_view')}</DialogTitle>
            <DialogDescription>
              {t('databaseView.will_be_removed_the_rows_in', { name: view.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeletingView(false)}>
              {t('databaseView.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDeletingView(false);
                void ipc
                  .deleteView(view.id, databaseId)
                  .then(() => setActiveId(null))
                  .catch((e) => showError(messageOf(e)));
              }}
            >
              {t('databaseView.delete_view')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('database.delete_rows_title', {
                count: selectedCount,
                n: selectedCount.toLocaleString(),
              })}
            </DialogTitle>
            <DialogDescription>
              {t('databaseView.the_rows_are_removed_from_this')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {t('databaseView.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void bulkDelete()}>
              {t('databaseView.delete_rows')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('databaseView.set_a_property_on_rows', { count: selectedCount.toLocaleString() })}
            </DialogTitle>
            <DialogDescription>
              {t('databaseView.choose_a_property_and_the_value')}
            </DialogDescription>
          </DialogHeader>
          <div className="my-3 flex flex-wrap items-center gap-2">
            <select
              aria-label={t('databaseView.bulk_property')}
              className="h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
              value={bulkProperty}
              onChange={(e) => {
                setBulkProperty(e.target.value);
                setBulkValue(null);
              }}
            >
              <option value="">{t('databaseView.choose_a_property')}</option>
              {meta.properties
                .filter(
                  (p) =>
                    p.propertyType !== 'title' &&
                    ![
                      'created_time',
                      'last_edited_time',
                      'id',
                      'relation',
                      'rollup',
                      'formula',
                      'files',
                    ].includes(p.propertyType),
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            {bulkProperty && (
              <ValueField
                property={meta.properties.find((p) => p.id === bulkProperty) as Property}
                label={t('databaseView.bulk_value')}
                value={bulkValue}
                onChange={setBulkValue}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkEditOpen(false)}>
              {t('databaseView.cancel')}
            </Button>
            <Button variant="primary" disabled={!bulkProperty} onClick={() => void bulkApply()}>
              {t('databaseView.apply_to_rows')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <span className="sr-only" aria-live="polite" data-testid="row-count">
        {t('count.rows', { count: total, n: total.toLocaleString() })}
      </span>
      {/* workspaceId is kept for callers that embed the view */}
      <span hidden data-workspace={workspaceId} />
    </section>
  );
}

function countConditions(node: FilterNode): number {
  return node.kind === 'condition' ? 1 : node.filters.reduce((n, f) => n + countConditions(f), 0);
}

function DatabaseTitle({
  name,
  embedded,
  onRename,
}: {
  name: string;
  embedded: boolean;
  onRename: (name: string) => void;
}) {
  const [text, setText] = React.useState(name);
  React.useEffect(() => setText(name), [name]);
  return (
    <input
      aria-label={t('databaseView.database_name')}
      className={`w-full border-0 bg-transparent font-semibold text-[var(--text-primary)] outline-none ${embedded ? 'text-[16px]' : 'text-[28px]'}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const next = text.trim();
        if (next && next !== name) onRename(next);
        else setText(name);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function ControlPopover({
  label,
  icon,
  badge,
  children,
  open,
  onOpenChange,
}: {
  label: string;
  icon: React.ReactNode;
  badge: number;
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={badge > 0 ? 'secondary' : 'ghost'}
          aria-label={badge > 0 ? t('databaseView.active', { label, badge }) : label}
          className={badge > 0 ? 'border-[var(--accent)] text-[var(--accent)]' : ''}
        >
          {icon}
          {label}
          {badge > 0 && ' '}
          {badge > 0 && <span className="text-[11px]">{badge}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        {children}
      </PopoverContent>
    </Popover>
  );
}

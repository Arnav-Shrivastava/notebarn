// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import type { AggregateOp, DatabaseRow, GroupSpec, Property } from '@notebarn/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, GripVertical, Maximize2, Plus, Sparkles } from 'lucide-react';
import * as React from 'react';
import {
  asDateValue,
  editorKindFor,
  filterKindFor,
  parseOptions,
  parseValues,
  type ViewLayout,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { AiCellMark, MatrixCellContext } from './AiCellMark';
import { ColumnAccessoryContext } from './ColumnAccessoryContext';
import { CellEditor, CellView, isEditableProperty, parseTyped } from './cells';
import { useRowDragProps } from './rowDrag';
import type { RowWindow } from './useDatabase';

export interface SelectionState {
  ids: Set<string>;
  /** Every row that matches the view is selected, including rows that are not loaded. */
  all: boolean;
}

export const EMPTY_SELECTION: SelectionState = { ids: new Set(), all: false };

export interface CellChange {
  row: DatabaseRow;
  property: Property;
  value: unknown;
}

export interface TableViewProps {
  properties: Property[];
  layout: ViewLayout;
  rows: RowWindow;
  groupBy: GroupSpec | null;
  selection: SelectionState;
  onSelectionChange: (next: SelectionState) => void;
  /** Saves cell edits as one undoable action. Rejects with a readable message. */
  onEdit: (changes: CellChange[]) => Promise<void>;
  onOpenRow: (row: DatabaseRow) => void;
  /** Leave out to show a table that cannot get new rows. */
  onAddRow?: (groupKey?: unknown) => void;
  onLayoutChange: (patch: Partial<ViewLayout>) => void;
  onError: (message: string) => void;
  /** The accessible name of the grid. */
  ariaLabel?: string;
  /** When given, a `+` at the end of the header row asks for a new property. */
  onAddProperty?: () => void;
}

const ROW_HEIGHTS = { compact: 28, normal: 34, tall: 52 } as const;
const HEADER_HEIGHT = 34;
const FOOTER_HEIGHT = 34;
const SELECT_COLUMN = 40;
const ADD_COLUMN = 40;
const MIN_COLUMN = 80;

function defaultWidth(property: Property): number {
  switch (property.propertyType) {
    case 'title':
      return 280;
    case 'checkbox':
    case 'id':
      return 90;
    case 'number':
    case 'rating':
      return 130;
    case 'date':
    case 'created_time':
    case 'last_edited_time':
      return 190;
    case 'select':
    case 'status':
    case 'multi_select':
      return 190;
    default:
      return 200;
  }
}

export const AGGREGATE_LABELS: Record<AggregateOp, string> = {
  count: t('tableView.count_all'),
  count_empty: t('tableView.count_empty'),
  count_not_empty: t('tableView.count_not_empty'),
  count_unique: t('tableView.count_unique'),
  sum: t('tableView.sum'),
  average: t('tableView.average'),
  min: t('tableView.min'),
  max: t('tableView.max'),
  percent_checked: t('tableView.percent_checked'),
};

export function aggregatesFor(property: Property): AggregateOp[] {
  const kind = filterKindFor(property.propertyType);
  const ops: AggregateOp[] = ['count', 'count_empty', 'count_not_empty'];
  if (kind !== 'multi' && kind !== 'relation' && kind !== 'files') ops.push('count_unique');
  if (kind === 'number') ops.push('sum', 'average', 'min', 'max');
  if (kind === 'date') ops.push('min', 'max');
  if (kind === 'bool') ops.push('percent_checked');
  return ops;
}

function formatAggregate(op: AggregateOp, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    const text = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return op === 'percent_checked' ? `${text}%` : text;
  }
  return String(value);
}

type Item =
  | { kind: 'header'; id: string; key: unknown; count: number; collapsed: boolean }
  | { kind: 'row'; index: number }
  | { kind: 'add' };

function groupId(key: unknown): string {
  return JSON.stringify(key ?? null);
}

function groupLabel(property: Property | undefined, key: unknown): string {
  if (key === null || key === undefined) return t('tableView.no_value');
  if (!property) return String(key);
  if (property.propertyType === 'checkbox')
    return key === true ? t('tableView.checked') : t('tableView.unchecked');
  if (property.propertyType === 'select' || property.propertyType === 'status') {
    return parseOptions(property).find((o) => o.id === key)?.name ?? String(key);
  }
  if (property.propertyType === 'date') {
    const d = asDateValue(key);
    return d ? d.start : String(key);
  }
  return String(key);
}

interface RowProps {
  row: DatabaseRow | undefined;
  index: number;
  columns: Property[];
  widths: number[];
  height: number;
  selected: boolean;
  activeColumn: number;
  editing: boolean;
  editSeed: string | undefined;
  onSelectToggle: (row: DatabaseRow, shift: boolean) => void;
  onActivate: (index: number, column: number) => void;
  onStartEdit: (index: number, column: number) => void;
  onCommit: (row: DatabaseRow, property: Property, value: unknown) => Promise<void>;
  onCancelEdit: () => void;
  onOpenRow: (row: DatabaseRow) => void;
}

const TableRow = React.memo(function TableRow({
  row,
  index,
  columns,
  widths,
  height,
  selected,
  activeColumn,
  editing,
  editSeed,
  onSelectToggle,
  onActivate,
  onStartEdit,
  onCommit,
  onCancelEdit,
  onOpenRow,
}: RowProps) {
  const values = React.useMemo(() => (row ? parseValues(row) : {}), [row]);
  const drag = useRowDragProps(row);
  const bg = selected
    ? 'bg-[var(--bg-selected)]'
    : 'bg-[var(--bg-page)] hover:bg-[var(--bg-hover)]';
  return (
    <div
      role="row"
      tabIndex={-1}
      aria-rowindex={index + 2}
      aria-selected={selected}
      data-row-index={index}
      {...drag}
      className={`group flex border-b border-[var(--border)] ${bg}`}
      // Layout containment keeps a row's layout from affecting the rows around it while scrolling.
      style={{ height, contain: 'layout style' }}
    >
      <div
        role="gridcell"
        tabIndex={-1}
        className={`sticky left-0 z-[3] flex shrink-0 items-center justify-center border-r border-[var(--border)] ${selected ? 'bg-[var(--bg-selected)]' : 'bg-[var(--bg-page)]'}`}
        style={{ width: SELECT_COLUMN }}
      >
        {row && (
          <input
            type="checkbox"
            aria-label={t('tableView.select_row', { value: index + 1 })}
            checked={selected}
            onClick={(e) => {
              e.stopPropagation();
              onSelectToggle(row, (e as unknown as MouseEvent).shiftKey);
            }}
            onChange={() => undefined}
          />
        )}
      </div>
      {columns.map((property, col) => {
        const isTitle = col === 0;
        const isActive = activeColumn === col;
        const cellEditing = isActive && editing && row !== undefined;
        const editable = isEditableProperty(property);
        const kind = editorKindFor(property.propertyType);
        return (
          <div
            key={property.id}
            role="gridcell"
            aria-colindex={col + 2}
            aria-selected={isActive}
            tabIndex={-1}
            data-column={property.id}
            className={`relative flex shrink-0 items-center overflow-hidden border-r border-[var(--border)] px-2 text-[14px] text-[var(--text-primary)] ${
              isTitle
                ? `sticky z-[2] ${selected ? 'bg-[var(--bg-selected)]' : 'bg-[var(--bg-page)]'}`
                : ''
            } ${isActive ? 'outline outline-2 -outline-offset-2 outline-[var(--focus-ring)]' : ''}`}
            style={{
              width: widths[col],
              left: isTitle ? SELECT_COLUMN : undefined,
              height,
            }}
            // Editors open in portals, and React events bubble through portals: only react to
            // clicks that landed inside this cell.
            // A press inside the editor that is open (a star, a date) is part of editing it and
            // must not reset the cell, or the editor closes before the click lands.
            onMouseDown={(e) => {
              if (!cellEditing && e.currentTarget.contains(e.target as Node))
                onActivate(index, col);
            }}
            onDoubleClick={(e) => {
              if (!e.currentTarget.contains(e.target as Node)) return;
              if (row && editable && kind !== 'checkbox') onStartEdit(index, col);
            }}
          >
            {!row ? (
              <span
                className="h-3 w-3/5 animate-pulse rounded bg-[var(--bg-active)]"
                aria-hidden="true"
              />
            ) : cellEditing && editable && kind !== 'checkbox' ? (
              <CellEditor
                property={property}
                value={values[property.id]}
                initialText={editSeed}
                onCommit={(value) => onCommit(row, property, value)}
                onCancel={onCancelEdit}
              />
            ) : kind === 'checkbox' && editable ? (
              <button
                type="button"
                className="flex h-full w-full items-center"
                aria-label={t('tableView.toggle', {
                  name: property.name,
                  value: values[property.id] === true ? 'checked' : 'unchecked',
                })}
                onClick={() =>
                  void onCommit(row, property, values[property.id] === true ? null : true)
                }
              >
                <CellView property={property} value={values[property.id] ?? false} />
              </button>
            ) : (
              <>
                <div className="flex min-w-0 flex-1 items-center">
                  <CellView property={property} value={values[property.id]} />
                  <AiCellMark rowId={row.id} property={property} value={values[property.id]} />
                </div>
                {isTitle && (
                  <button
                    type="button"
                    aria-label={t('tableView.open_2', {
                      value:
                        typeof values[property.id] === 'string' && values[property.id]
                          ? String(values[property.id])
                          : 'row',
                    })}
                    className="ml-1 hidden shrink-0 items-center gap-1 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] group-hover:flex focus-visible:flex"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRow(row);
                    }}
                  >
                    <Maximize2 className="h-3 w-3" aria-hidden="true" />
                    {t('tableView.open')}
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
});

function SortableHeader({
  property,
  width,
  frozen,
  onResize,
  onResizeEnd,
}: {
  property: Property;
  width: number;
  frozen: boolean;
  onResize: (id: string, width: number) => void;
  onResizeEnd: (id: string, width: number) => void;
}) {
  const sortable = useSortable({ id: property.id, disabled: frozen });
  const matrix = React.useContext(MatrixCellContext);
  const accessory = React.useContext(ColumnAccessoryContext);
  const style: React.CSSProperties = {
    width,
    height: HEADER_HEIGHT,
    transform: sortable.transform
      ? `translate3d(${Math.round(sortable.transform.x)}px, 0, 0)`
      : undefined,
    transition: sortable.transition,
    left: frozen ? SELECT_COLUMN : undefined,
    zIndex: sortable.isDragging ? 6 : frozen ? 5 : 1,
  };
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = width;
    let latest = startWidth;
    const move = (ev: PointerEvent) => {
      latest = Math.max(MIN_COLUMN, startWidth + ev.clientX - startX);
      onResize(property.id, latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onResizeEnd(property.id, latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div
      ref={sortable.setNodeRef}
      role="columnheader"
      tabIndex={-1}
      data-column-header={property.id}
      className={`relative flex shrink-0 items-center border-r border-[var(--border)] bg-[var(--bg-page)] px-2 text-[12px] font-medium text-[var(--text-secondary)] ${frozen ? 'sticky' : ''}`}
      style={style}
    >
      {!frozen && (
        <button
          type="button"
          ref={sortable.setActivatorNodeRef}
          {...sortable.attributes}
          {...sortable.listeners}
          aria-label={t('tableView.reorder', { name: property.name })}
          className="mr-1 cursor-grab rounded-sm p-0.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]"
        >
          <GripVertical className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
      <span className="truncate">{property.name}</span>
      {accessory?.(property.id)}
      {matrix?.fillableIds.has(property.id) ? (
        <button
          type="button"
          aria-label={t('matrix.fill_column', { column: property.name })}
          title={t('matrix.fill_button')}
          data-testid={`matrix-fill-column-${property.name}`}
          className="ml-1 shrink-0 rounded-sm p-0.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          onClick={() => matrix.fillColumn(property.id)}
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('tableView.resize', { name: property.name })}
        className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--accent)]"
        onPointerDown={startResize}
      />
    </div>
  );
}

function parsePasted(property: Property, text: string): unknown {
  const trimmed = text.trim();
  const kind = editorKindFor(property.propertyType);
  if (trimmed === '') return null;
  if (kind === 'checkbox')
    return ['true', 'yes', 'y', '1', 'checked', 'x'].includes(trimmed.toLowerCase());
  if (kind === 'option') {
    const option = parseOptions(property).find(
      (o) => o.name.toLowerCase() === trimmed.toLowerCase() || o.id === trimmed,
    );
    if (!option) throw new Error(`'${trimmed}' is not an option of '${property.name}'.`);
    return option.id;
  }
  if (kind === 'multi-option') {
    const options = parseOptions(property);
    return trimmed.split(/[,;]/).map((part) => {
      const found = options.find((o) => o.name.toLowerCase() === part.trim().toLowerCase());
      if (!found) throw new Error(`'${part.trim()}' is not an option of '${property.name}'.`);
      return found.id;
    });
  }
  if (kind === 'date') return trimmed;
  return parseTyped(property, trimmed);
}

export function TableView({
  properties,
  layout,
  rows,
  groupBy,
  selection,
  onSelectionChange,
  onEdit,
  onOpenRow,
  onAddRow,
  onLayoutChange,
  onError,
  ariaLabel = t('tableView.database_table'),
  onAddProperty,
}: TableViewProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const columns = React.useMemo(() => {
    const title = properties.find((p) => p.propertyType === 'title');
    return title ? [title, ...properties.filter((p) => p.id !== title.id)] : properties;
  }, [properties]);
  const groupProperty = groupBy ? properties.find((p) => p.id === groupBy.propertyId) : undefined;
  const rowHeight = ROW_HEIGHTS[layout.rowHeight];

  const [liveWidths, setLiveWidths] = React.useState<Record<string, number>>({});
  const widths = React.useMemo(
    () => columns.map((p) => liveWidths[p.id] ?? layout.widths[p.id] ?? defaultWidth(p)),
    [columns, liveWidths, layout.widths],
  );
  const totalWidth =
    SELECT_COLUMN + widths.reduce((a, b) => a + b, 0) + (onAddProperty ? ADD_COLUMN : 0);

  const [active, setActive] = React.useState<{ index: number; column: number } | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [editSeed, setEditSeed] = React.useState<string | undefined>(undefined);
  const lastClicked = React.useRef<number | null>(null);

  // Display items: group headers, rows (unless collapsed) and the "new row" line.
  const items = React.useMemo<Item[]>(() => {
    const list: Item[] = [];
    if (groupBy && rows.groups.length > 0) {
      let offset = 0;
      for (const g of rows.groups) {
        const id = groupId(g.key);
        const collapsed = layout.collapsedGroups.includes(id);
        list.push({ kind: 'header', id, key: g.key, count: Number(g.count), collapsed });
        if (!collapsed) {
          for (let i = 0; i < Number(g.count); i++) list.push({ kind: 'row', index: offset + i });
        }
        offset += Number(g.count);
      }
    } else {
      for (let i = 0; i < rows.total; i++) list.push({ kind: 'row', index: i });
    }
    list.push({ kind: 'add' });
    return list;
  }, [rows.groups, rows.total, groupBy, layout.collapsedGroups]);

  const itemOfRow = React.useMemo(() => {
    const map = new Map<number, number>();
    items.forEach((item, i) => {
      if (item.kind === 'row') map.set(item.index, i);
    });
    return map;
  }, [items]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.kind === 'header' ? 32 : rowHeight),
    overscan: 12,
  });
  const virtualItems = virtualizer.getVirtualItems();

  // Row recycling: a row that scrolls out of view hands its element to a row that scrolls in, so
  // scrolling updates existing DOM instead of building new DOM for every row.
  const slots = React.useRef(new Map<number, number>());
  const slotOf = (() => {
    const map = slots.current;
    const visible = new Set<number>();
    for (const v of virtualItems) {
      const item = items[v.index];
      if (item?.kind === 'row') visible.add(item.index);
    }
    const taken = new Set<number>();
    for (const [dataIndex, slot] of map) {
      if (visible.has(dataIndex)) taken.add(slot);
      else map.delete(dataIndex);
    }
    let next = 0;
    for (const dataIndex of visible) {
      if (map.has(dataIndex)) continue;
      while (taken.has(next)) next += 1;
      map.set(dataIndex, next);
      taken.add(next);
    }
    return map;
  })();

  // Load the chunks that are on screen.
  const firstRow = virtualItems.find((v) => items[v.index]?.kind === 'row');
  const lastRow = [...virtualItems].reverse().find((v) => items[v.index]?.kind === 'row');
  const firstIndex = firstRow ? (items[firstRow.index] as { index: number }).index : 0;
  const lastIndex = lastRow ? (items[lastRow.index] as { index: number }).index : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `rows.version` re-checks coverage after a reload.
  React.useEffect(() => {
    if (rows.total > 0) rows.ensureRange(firstIndex, lastIndex);
  }, [firstIndex, lastIndex, rows.total, rows.ensureRange, rows.version]);

  const isSelected = (row: DatabaseRow | undefined) =>
    row !== undefined && (selection.all || selection.ids.has(row.id));

  const toggleSelect = React.useCallback(
    (row: DatabaseRow, shift: boolean) => {
      if (selection.all) {
        onSelectionChange({ ids: new Set([row.id]), all: false });
        return;
      }
      const ids = new Set(selection.ids);
      if (shift && lastClicked.current !== null && active) {
        const a = Math.min(lastClicked.current, active.index);
        const b = Math.max(lastClicked.current, active.index);
        for (let i = a; i <= b; i++) {
          const r = rows.getRow(i);
          if (r) ids.add(r.id);
        }
      } else if (ids.has(row.id)) ids.delete(row.id);
      else ids.add(row.id);
      onSelectionChange({ ids, all: false });
    },
    [selection, onSelectionChange, rows, active],
  );

  const commit = React.useCallback(
    async (row: DatabaseRow, property: Property, value: unknown) => {
      try {
        await onEdit([{ row, property, value }]);
        setEditing(false);
        setEditSeed(undefined);
        scrollRef.current?.focus();
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
        throw e;
      }
    },
    [onEdit, onError],
  );

  const stopEditing = React.useCallback(() => {
    setEditing(false);
    setEditSeed(undefined);
    scrollRef.current?.focus();
  }, []);

  const activate = React.useCallback((index: number, column: number) => {
    setActive({ index, column });
    lastClicked.current = index;
    setEditing(false);
  }, []);

  const startEdit = React.useCallback((index: number, column: number) => {
    setActive({ index, column });
    setEditing(true);
    setEditSeed(undefined);
  }, []);

  const move = (rowDelta: number, colDelta: number) => {
    if (!active) {
      setActive({ index: 0, column: 0 });
      return;
    }
    let index = active.index;
    if (rowDelta !== 0) {
      let next = index + rowDelta;
      while (next >= 0 && next < rows.total && !itemOfRow.has(next)) next += rowDelta;
      if (next >= 0 && next < rows.total) index = next;
    }
    const column = Math.min(columns.length - 1, Math.max(0, active.column + colDelta));
    setActive({ index, column });
    const itemIndex = itemOfRow.get(index);
    if (itemIndex !== undefined) virtualizer.scrollToIndex(itemIndex, { align: 'auto' });
  };

  const copyActive = async () => {
    if (!active) return;
    const row = rows.getRow(active.index);
    const property = columns[active.column];
    if (!row || !property) return;
    const value = parseValues(row)[property.id];
    const text =
      typeof value === 'string'
        ? value
        : value === null || value === undefined
          ? ''
          : JSON.stringify(value);
    await navigator.clipboard?.writeText(text);
  };

  const pasteText = async (text: string) => {
    if (!active) return;
    const grid = text
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => line.split('\t'));
    const changes: CellChange[] = [];
    let skipped = 0;
    try {
      grid.forEach((cells, r) => {
        const row = rows.getRow(active.index + r);
        if (!row) {
          skipped += 1;
          return;
        }
        cells.forEach((cell, c) => {
          const property = columns[active.column + c];
          if (!property || !isEditableProperty(property)) return;
          changes.push({ row, property, value: parsePasted(property, cell) });
        });
      });
      if (changes.length > 0) await onEdit(changes);
      if (skipped > 0) onError(t('database.paste_skipped', { count: skipped }));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const mod = e.metaKey || e.ctrlKey;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1, 0);
        return;
      case 'ArrowUp':
        e.preventDefault();
        move(-1, 0);
        return;
      case 'ArrowRight':
        e.preventDefault();
        move(0, 1);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        move(0, -1);
        return;
      case 'Enter':
      case 'F2': {
        e.preventDefault();
        if (!active) return;
        const property = columns[active.column];
        const row = rows.getRow(active.index);
        if (row && e.shiftKey && e.key === 'Enter') {
          onOpenRow(row);
          return;
        }
        if (!property || !row || !isEditableProperty(property)) return;
        if (editorKindFor(property.propertyType) === 'checkbox') {
          const current = parseValues(row)[property.id] === true;
          void commit(row, property, current ? null : true).catch(() => undefined);
        } else setEditing(true);
        return;
      }
      case ' ': {
        if (!active) return;
        const property = columns[active.column];
        const row = rows.getRow(active.index);
        if (
          property &&
          row &&
          editorKindFor(property.propertyType) === 'checkbox' &&
          isEditableProperty(property)
        ) {
          e.preventDefault();
          const current = parseValues(row)[property.id] === true;
          void commit(row, property, current ? null : true).catch(() => undefined);
        }
        return;
      }
      case 'Delete':
      case 'Backspace': {
        if (!active) return;
        const property = columns[active.column];
        const row = rows.getRow(active.index);
        if (property && row && isEditableProperty(property)) {
          e.preventDefault();
          void commit(row, property, null).catch(() => undefined);
        }
        return;
      }
      case 'Escape':
        setActive(null);
        return;
      default:
    }
    if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void copyActive();
      return;
    }
    if (!mod && e.key.length === 1 && active) {
      const property = columns[active.column];
      const kind = property ? editorKindFor(property.propertyType) : 'none';
      if (property && isEditableProperty(property) && (kind === 'text' || kind === 'number')) {
        e.preventDefault();
        setEditSeed(e.key);
        setEditing(true);
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    void pasteText(text);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const reorderable = columns.slice(1).map((p) => p.id);
  const onDragEnd = (event: DragEndEvent) => {
    const { active: dragged, over } = event;
    if (!over || dragged.id === over.id) return;
    const from = reorderable.indexOf(String(dragged.id));
    const to = reorderable.indexOf(String(over.id));
    if (from === -1 || to === -1) return;
    const next = [...reorderable];
    next.splice(to, 0, ...next.splice(from, 1));
    onLayoutChange({ order: [columns[0]?.id ?? '', ...next].filter(Boolean) });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={scrollRef}
        role="grid"
        aria-label={ariaLabel}
        aria-description={t('database.grid_keys')}
        aria-rowcount={rows.total + 1}
        aria-colcount={columns.length + 1}
        tabIndex={0}
        data-testid="database-table"
        className="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      >
        <div
          className="flex flex-col"
          style={{ width: totalWidth, minWidth: '100%', minHeight: '100%' }}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={onDragEnd}
            accessibility={{ container: document.body }}
          >
            <SortableContext items={reorderable} strategy={horizontalListSortingStrategy}>
              <div
                role="row"
                tabIndex={-1}
                className="sticky top-0 z-10 flex border-b border-[var(--border-strong)] bg-[var(--bg-page)]"
                style={{ height: HEADER_HEIGHT }}
              >
                <div
                  role="columnheader"
                  tabIndex={-1}
                  aria-label={t('tableView.select')}
                  className="sticky left-0 z-[6] flex shrink-0 items-center justify-center border-r border-[var(--border)] bg-[var(--bg-page)]"
                  style={{ width: SELECT_COLUMN }}
                >
                  <input
                    type="checkbox"
                    aria-label={t('tableView.select_all_rows')}
                    checked={
                      selection.all || (selection.ids.size > 0 && selection.ids.size >= rows.total)
                    }
                    onChange={(e) => {
                      if (!e.target.checked) {
                        onSelectionChange(EMPTY_SELECTION);
                        return;
                      }
                      const ids = new Set<string>();
                      for (let i = 0; i < rows.total; i++) {
                        const r = rows.getRow(i);
                        if (r) ids.add(r.id);
                      }
                      onSelectionChange({ ids, all: ids.size < rows.total });
                    }}
                  />
                </div>
                {columns.map((property, col) => (
                  <SortableHeader
                    key={property.id}
                    property={property}
                    width={widths[col] ?? MIN_COLUMN}
                    frozen={col === 0}
                    onResize={(id, w) => setLiveWidths((s) => ({ ...s, [id]: w }))}
                    onResizeEnd={(id, w) => {
                      onLayoutChange({ widths: { ...layout.widths, [id]: w } });
                      setLiveWidths((s) => {
                        const { [id]: _removed, ...rest } = s;
                        return rest;
                      });
                    }}
                  />
                ))}
                {onAddProperty && (
                  <div
                    role="columnheader"
                    tabIndex={-1}
                    aria-label={t('tableView.new_property')}
                    className="flex shrink-0 items-center justify-center bg-[var(--bg-page)]"
                    style={{ width: ADD_COLUMN, height: HEADER_HEIGHT }}
                  >
                    <button
                      type="button"
                      aria-label={t('tableView.add_a_property')}
                      className="rounded-sm p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      onClick={onAddProperty}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </SortableContext>
          </DndContext>

          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualItems.map((v) => {
              const item = items[v.index];
              if (!item) return null;
              const style: React.CSSProperties = {
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: v.size,
                transform: `translateY(${v.start}px)`,
              };
              if (item.kind === 'header') {
                return (
                  <div key={`h-${item.id}`} style={style} role="row" tabIndex={-1}>
                    <div
                      role="gridcell"
                      tabIndex={-1}
                      className="sticky left-0 flex h-full w-max items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px] font-medium"
                    >
                      <button
                        type="button"
                        aria-expanded={!item.collapsed}
                        aria-label={t('tableView.group', {
                          value: item.collapsed ? t('tableView.expand') : t('tableView.collapse'),
                          value2: groupLabel(groupProperty, item.key),
                        })}
                        className="rounded-sm p-0.5 hover:bg-[var(--bg-hover)]"
                        onClick={() =>
                          onLayoutChange({
                            collapsedGroups: item.collapsed
                              ? layout.collapsedGroups.filter((g) => g !== item.id)
                              : [...layout.collapsedGroups, item.id],
                          })
                        }
                      >
                        {item.collapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <span>{groupLabel(groupProperty, item.key)}</span>
                      <span className="text-[var(--text-tertiary)]">{item.count}</span>
                      {onAddRow ? (
                        <button
                          type="button"
                          aria-label={t('tableView.new_row_in', {
                            value: groupLabel(groupProperty, item.key),
                          })}
                          className="rounded-sm p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          onClick={() => onAddRow(item.key)}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              }
              if (item.kind === 'add') {
                if (!onAddRow) return null;
                return (
                  <div key="add" style={style} role="row" tabIndex={-1}>
                    <div role="gridcell" tabIndex={-1} className="h-full">
                      <button
                        type="button"
                        className="sticky left-0 flex h-full w-max items-center gap-1.5 px-3 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        onClick={() => onAddRow()}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('tableView.new_row')}
                      </button>
                    </div>
                  </div>
                );
              }
              const row = rows.getRow(item.index);
              const isActiveRow = active?.index === item.index;
              return (
                <div key={`row-slot-${slotOf.get(item.index) ?? item.index}`} style={style}>
                  <TableRow
                    row={row}
                    index={item.index}
                    columns={columns}
                    widths={widths}
                    height={rowHeight}
                    selected={isSelected(row)}
                    activeColumn={isActiveRow ? active.column : -1}
                    editing={isActiveRow && editing}
                    editSeed={isActiveRow ? editSeed : undefined}
                    onSelectToggle={toggleSelect}
                    onActivate={activate}
                    onStartEdit={startEdit}
                    onCommit={commit}
                    onCancelEdit={stopEditing}
                    onOpenRow={onOpenRow}
                  />
                </div>
              );
            })}
          </div>
          <TableFooter
            columns={columns}
            widths={widths}
            chosen={layout.aggregates}
            results={rows.aggregates}
            total={rows.total}
            onChange={(aggregates) => onLayoutChange({ aggregates })}
          />
        </div>
      </div>
    </div>
  );
}

const TableFooter = React.memo(function TableFooter({
  columns,
  widths,
  chosen,
  results,
  total,
  onChange,
}: {
  columns: Property[];
  widths: number[];
  chosen: Record<string, AggregateOp>;
  results: RowWindow['aggregates'];
  total: number;
  onChange: (aggregates: Record<string, AggregateOp>) => void;
}) {
  return (
    <div
      role="row"
      tabIndex={-1}
      className="sticky bottom-0 z-[8] mt-auto flex shrink-0 border-t border-[var(--border-strong)] bg-[var(--bg-page)] text-[12px] text-[var(--text-secondary)]"
      style={{ height: FOOTER_HEIGHT }}
      data-testid="table-footer"
    >
      <div
        role="gridcell"
        tabIndex={-1}
        className="sticky left-0 z-[3] flex shrink-0 items-center bg-[var(--bg-page)] px-2"
        style={{ width: SELECT_COLUMN }}
      />
      {columns.map((property, col) => {
        const op = chosen[property.id];
        const result = op ? results.find((a) => a.propertyId === property.id) : undefined;
        return (
          <div
            key={property.id}
            role="gridcell"
            tabIndex={-1}
            className={`flex shrink-0 items-center border-r border-[var(--border)] bg-[var(--bg-page)] px-2 ${col === 0 ? 'sticky z-[2]' : ''}`}
            style={{ width: widths[col], left: col === 0 ? SELECT_COLUMN : undefined }}
          >
            <select
              aria-label={t('tableView.calculation_for', { name: property.name })}
              className="h-6 max-w-full truncate rounded-sm border-0 bg-transparent px-1 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              value={op ?? ''}
              onChange={(e) => {
                const next = { ...chosen };
                if (e.target.value) next[property.id] = e.target.value as AggregateOp;
                else delete next[property.id];
                onChange(next);
              }}
            >
              <option value="">
                {col === 0
                  ? t('tableView.rows', { value: total.toLocaleString() })
                  : t('tableView.calculate')}
              </option>
              {aggregatesFor(property).map((a) => (
                <option key={a} value={a}>
                  {AGGREGATE_LABELS[a]}
                </option>
              ))}
            </select>
            {op && (
              <span
                className="ml-1 truncate font-medium text-[var(--text-primary)]"
                data-testid={`aggregate-${property.name}`}
              >
                {formatAggregate(op, result?.value)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});

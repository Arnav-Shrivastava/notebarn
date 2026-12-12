// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DatabaseRow, GroupSpec, Property } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { ChevronLeft, ChevronRight, GripVertical, Plus } from 'lucide-react';
import * as React from 'react';
import {
  canBoardGroup,
  parseOptions,
  parseValues,
  rowTitle,
  type SelectOption,
  type ViewLayout,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { RowCard } from './CardViews';
import { OptionPill } from './cells';
import { useRowDragProps } from './rowDrag';
import type { CellChange } from './TableView';
import type { AllRows } from './useDatabase';

interface BoardColumn {
  id: string;
  key: unknown;
  label: string;
  option?: SelectOption;
}

/** One arrow key press moves a dragged card by a whole column (width 280 plus the 12 gap). */
const COLUMN_STEP = 292;
const keyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  switch (event.code) {
    case 'ArrowRight':
      return { ...currentCoordinates, x: currentCoordinates.x + COLUMN_STEP };
    case 'ArrowLeft':
      return { ...currentCoordinates, x: currentCoordinates.x - COLUMN_STEP };
    case 'ArrowDown':
      return { ...currentCoordinates, y: currentCoordinates.y + 48 };
    case 'ArrowUp':
      return { ...currentCoordinates, y: currentCoordinates.y - 48 };
    default:
      return undefined;
  }
};

function columnsFor(property: Property): BoardColumn[] {
  if (property.propertyType === 'checkbox') {
    return [
      { id: 'false', key: false, label: t('boardView.unchecked') },
      { id: 'true', key: true, label: t('boardView.checked') },
    ];
  }
  return [
    ...parseOptions(property).map((o) => ({ id: o.id, key: o.id, label: o.name, option: o })),
    { id: 'none', key: null, label: t('boardView.no_value') },
  ];
}

function keyOfRow(row: DatabaseRow, property: Property): unknown {
  const value = parseValues(row)[property.id];
  if (property.propertyType === 'checkbox') return value === true;
  return value === undefined || value === '' ? null : value;
}

function columnIdOf(key: unknown): string {
  return key === null || key === undefined ? 'none' : String(key);
}

function DraggableCard({
  row,
  properties,
  layout,
  skip,
  onOpen,
}: {
  row: DatabaseRow;
  properties: Property[];
  layout: ViewLayout;
  skip: string[];
  onOpen: (row: DatabaseRow) => void;
}) {
  const drag = useDraggable({ id: row.id });
  // A paper in the Library can also be carried to a canvas. That is the browser's own drag, so it
  // has its own handle and does not start the board's drag between columns.
  const refDrag = useRowDragProps(row);
  return (
    <div
      ref={drag.setNodeRef}
      {...drag.attributes}
      {...drag.listeners}
      role="button"
      tabIndex={0}
      aria-label={t('boardView.press_space_to_pick_up_arrow', { value: rowTitle(row, properties) })}
      data-testid="board-card"
      data-row-id={row.id}
      className={`relative cursor-grab touch-none rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-2.5 shadow-sm active:cursor-grabbing ${drag.isDragging ? 'opacity-40' : ''}`}
    >
      {refDrag.draggable ? (
        <span
          {...refDrag}
          role="img"
          aria-label={t('library.drag_reference')}
          title={t('library.drag_reference')}
          data-testid="board-card-grip"
          className="absolute right-1 top-1 flex h-6 w-5 cursor-grab items-center justify-center rounded text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      ) : null}
      <RowCard row={row} properties={properties} layout={layout} skip={skip} onOpen={onOpen} />
    </div>
  );
}

function ColumnBox({
  column,
  count,
  collapsed,
  onToggle,
  onAdd,
  children,
}: {
  column: BoardColumn;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  onAdd: () => void;
  children: React.ReactNode;
}) {
  const drop = useDroppable({ id: column.id });
  return (
    <section
      ref={drop.setNodeRef}
      aria-label={`${column.label}, ${t('count.cards', { count })}`}
      data-testid="board-column"
      data-column-id={column.id}
      className={`flex shrink-0 flex-col rounded-[var(--r-lg)] bg-[var(--bg-sidebar)] p-2 transition-colors ${collapsed ? 'w-12' : 'w-[280px]'} ${drop.isOver ? 'ring-2 ring-[var(--accent)]' : ''}`}
    >
      <div className={`flex items-center gap-1.5 pb-2 ${collapsed ? 'flex-col' : ''}`}>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? t('boardView.expand') : t('boardView.collapse')} ${column.label}`}
          className="rounded-sm p-0.5 hover:bg-[var(--bg-hover)]"
          onClick={onToggle}
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
        <span className={collapsed ? '[writing-mode:vertical-rl]' : 'min-w-0 flex-1 truncate'}>
          {column.option ? (
            <OptionPill option={column.option} />
          ) : (
            <span className="text-[13px] font-medium">{column.label}</span>
          )}
        </span>
        <span className="text-[12px] text-[var(--text-tertiary)]">{count}</span>
        {!collapsed && (
          <button
            type="button"
            aria-label={t('boardView.new_card_in', { label: column.label })}
            className="rounded-sm p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            onClick={onAdd}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="flex min-h-[60px] flex-1 flex-col gap-2 overflow-y-auto">{children}</div>
      )}
    </section>
  );
}

export function BoardView({
  properties,
  layout,
  data,
  groupBy,
  onOpenRow,
  onEdit,
  onAddRow,
  onLayoutChange,
  onPickGroup,
}: {
  properties: Property[];
  layout: ViewLayout;
  data: AllRows;
  groupBy: GroupSpec | null;
  onOpenRow: (row: DatabaseRow) => void;
  onEdit: (changes: CellChange[]) => Promise<void>;
  onAddRow: (initial: Record<string, unknown>) => void;
  onLayoutChange: (patch: Partial<ViewLayout>) => void;
  onPickGroup: (propertyId: string) => void;
}) {
  const groupProperty = groupBy ? properties.find((p) => p.id === groupBy.propertyId) : undefined;
  const [moved, setMoved] = React.useState<Map<string, unknown>>(new Map());
  const [dragging, setDragging] = React.useState<DatabaseRow | null>(null);

  // A moved card stays where it was dropped until the saved rows arrive.
  // biome-ignore lint/correctness/useExhaustiveDependencies: fresh rows replace the local moves.
  React.useEffect(() => setMoved(new Map()), [data.rows]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );

  if (!groupProperty || !canBoardGroup(groupProperty.propertyType)) {
    const candidates = properties.filter((p) => canBoardGroup(p.propertyType));
    return (
      <div className="p-6" data-testid="board-setup">
        <p className="mb-2 text-[14px]">{t('boardView.a_board_groups_cards_into_columns')}</p>
        {candidates.length === 0 ? (
          <p className="text-[13px] text-[var(--text-secondary)]">
            {t('boardView.add_a_status_or_select_property')}
          </p>
        ) : (
          <label className="text-[13px] text-[var(--text-secondary)]">
            {t('boardView.group_this_board_by')}
            <select
              aria-label={t('boardView.group_board_by')}
              className="ml-2 h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px] text-[var(--text-primary)]"
              value=""
              onChange={(e) => e.target.value && onPickGroup(e.target.value)}
            >
              <option value="">{t('boardView.choose_a_property')}</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }

  const columns = columnsFor(groupProperty);
  const buckets = new Map<string, DatabaseRow[]>(columns.map((c) => [c.id, []]));
  for (const row of data.rows) {
    const key = moved.has(row.id) ? moved.get(row.id) : keyOfRow(row, groupProperty);
    const id = columnIdOf(key);
    (buckets.get(id) ?? buckets.get('none') ?? []).push(row);
  }
  const visibleColumns = columns.filter(
    (c) => c.id !== 'none' || (buckets.get('none')?.length ?? 0) > 0,
  );

  const onDragStart = (event: DragStartEvent) => {
    setDragging(data.rows.find((r) => r.id === event.active.id) ?? null);
  };

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const row = data.rows.find((r) => r.id === event.active.id);
    const target = columns.find((c) => c.id === event.over?.id);
    if (!row || !target) return;
    if (columnIdOf(keyOfRow(row, groupProperty)) === target.id) return;
    setMoved((m) => new Map(m).set(row.id, target.key));
    onEdit([{ row, property: groupProperty, value: target.key }]).catch(() => {
      setMoved((m) => {
        const next = new Map(m);
        next.delete(row.id);
        return next;
      });
    });
  };

  return (
    <div className="h-full overflow-auto px-6 pb-6" data-testid="board-view">
      {data.truncated && (
        <p role="status" className="py-2 text-[12px] text-[var(--text-secondary)]">
          {t('boardView.showing_the_first_of_cards_add', {
            count: data.rows.length.toLocaleString(),
            total: data.total.toLocaleString(),
          })}
        </p>
      )}
      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="flex items-start gap-3">
          {visibleColumns.map((column) => {
            const rows = buckets.get(column.id) ?? [];
            const collapsed = layout.collapsedGroups.includes(column.id);
            return (
              <ColumnBox
                key={column.id}
                column={column}
                count={rows.length}
                collapsed={collapsed}
                onToggle={() =>
                  onLayoutChange({
                    collapsedGroups: collapsed
                      ? layout.collapsedGroups.filter((id) => id !== column.id)
                      : [...layout.collapsedGroups, column.id],
                  })
                }
                onAdd={() =>
                  onAddRow(column.key === null ? {} : { [groupProperty.id]: column.key })
                }
              >
                {rows.map((row) => (
                  <DraggableCard
                    key={row.id}
                    row={row}
                    properties={properties}
                    layout={layout}
                    skip={[groupProperty.id]}
                    onOpen={onOpenRow}
                  />
                ))}
                {rows.length === 0 && (
                  <p className="px-1 py-2 text-[12px] text-[var(--text-tertiary)]">
                    {t('boardView.no_cards')}
                  </p>
                )}
              </ColumnBox>
            );
          })}
          <Button size="sm" variant="ghost" className="shrink-0" onClick={() => onAddRow({})}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('boardView.new_card')}
          </Button>
        </div>
        <DragOverlay>
          {dragging ? (
            <div className="rounded-[var(--r-md)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-popover)]">
              <RowCard
                row={dragging}
                properties={properties}
                layout={layout}
                skip={[groupProperty.id]}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

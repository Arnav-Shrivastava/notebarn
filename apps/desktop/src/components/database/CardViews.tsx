// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DatabaseRow, Property } from '@notebarn/core';
import { Image as ImageIcon } from 'lucide-react';
import * as React from 'react';
import { parseValues, rowTitle, titleProperty, type ViewLayout } from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { CellView } from './cells';
import { useRowDragProps } from './rowDrag';
import type { AllRows } from './useDatabase';

export interface CardViewProps {
  properties: Property[];
  layout: ViewLayout;
  data: AllRows;
  onOpenRow: (row: DatabaseRow) => void;
}

/** Image addresses that are safe to load: nothing leaves the device. */
export function isLocalImageUrl(url: string): boolean {
  return /^(data:image\/|blob:|asset:|\/|https?:\/\/(asset\.localhost|localhost|127\.0\.0\.1)[:/])/i.test(
    url.trim(),
  );
}

function shownProperties(
  properties: Property[],
  layout: ViewLayout,
  skip: string[] = [],
): Property[] {
  return properties.filter(
    (p) => p.propertyType !== 'title' && !layout.hidden.includes(p.id) && !skip.includes(p.id),
  );
}

function hasValue(value: unknown): boolean {
  return !(
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** A row as a card: its title and the properties the view shows. */
export function RowCard({
  row,
  properties,
  layout,
  skip,
  onOpen,
}: {
  row: DatabaseRow;
  properties: Property[];
  layout: ViewLayout;
  skip?: string[];
  onOpen?: (row: DatabaseRow) => void;
}) {
  const values = React.useMemo(() => parseValues(row), [row]);
  const title = rowTitle(row, properties);
  return (
    <div className="space-y-1.5 text-[14px]" data-testid="row-card">
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium text-[var(--text-primary)]">{title}</span>
        {onOpen && (
          <button
            type="button"
            aria-label={t('cardViews.open_2', { title })}
            className="shrink-0 rounded-[var(--r-sm)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(row);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {t('cardViews.open')}
          </button>
        )}
      </div>
      {shownProperties(properties, layout, skip)
        .filter((p) => hasValue(values[p.id]))
        .map((p) => (
          <div
            key={p.id}
            className="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--text-secondary)]"
          >
            <span className="shrink-0 text-[var(--text-tertiary)]">{p.name}</span>
            <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
              <CellView property={p} value={values[p.id]} />
            </span>
          </div>
        ))}
    </div>
  );
}

function TruncatedNotice({ data }: { data: AllRows }) {
  if (!data.truncated) return null;
  return (
    <p role="status" className="px-6 py-2 text-[12px] text-[var(--text-secondary)]">
      {t('cardViews.showing_the_first_of_rows_add', {
        count: data.rows.length.toLocaleString(),
        total: data.total.toLocaleString(),
      })}
    </p>
  );
}

export function ListView({ properties, layout, data, onOpenRow }: CardViewProps) {
  return (
    <div className="h-full overflow-auto px-6 pb-6" data-testid="list-view">
      <TruncatedNotice data={data} />
      <ul aria-label={t('cardViews.rows')}>
        {data.rows.map((row) => {
          const values = parseValues(row);
          const title = rowTitle(row, properties);
          return (
            <li key={row.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 border-b border-[var(--border)] px-2 py-2 text-left hover:bg-[var(--bg-hover)]"
                aria-label={t('cardViews.open_2', { title })}
                onClick={() => onOpenRow(row)}
              >
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{title}</span>
                <span className="flex min-w-0 shrink-0 items-center gap-3 text-[12px] text-[var(--text-secondary)]">
                  {shownProperties(properties, layout)
                    .filter((p) => hasValue(values[p.id]))
                    .map((p) => (
                      <span key={p.id} className="flex max-w-[200px] items-center">
                        <CellView property={p} value={values[p.id]} />
                      </span>
                    ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const CARD_MIN = { small: 180, medium: 240, large: 320 } as const;

function coverOf(row: DatabaseRow, layout: ViewLayout, properties: Property[]): string | null {
  if (!layout.coverPropertyId) return null;
  const property = properties.find((p) => p.id === layout.coverPropertyId);
  if (!property) return null;
  const value = parseValues(row)[property.id];
  if (property.propertyType === 'url' && typeof value === 'string') return value;
  if (property.propertyType === 'files' && Array.isArray(value)) {
    const file = value.find((f) => typeof (f as { url?: string }).url === 'string') as
      | { url: string }
      | undefined;
    return file?.url ?? null;
  }
  return null;
}

function GalleryCard({
  row,
  properties,
  layout,
  size,
  onOpenRow,
}: {
  row: DatabaseRow;
  properties: Property[];
  layout: ViewLayout;
  size: number;
  onOpenRow: (row: DatabaseRow) => void;
}) {
  const drag = useRowDragProps(row);
  const cover = coverOf(row, layout, properties);
  const title = titleProperty(properties) ? rowTitle(row, properties) : t('cardViews.untitled');
  return (
    <button
      type="button"
      aria-label={t('cardViews.open_2', { title })}
      data-testid="gallery-card"
      data-row-id={row.id}
      {...drag}
      className="flex flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--bg-elevated)] text-left shadow-sm transition-colors hover:bg-[var(--bg-hover)]"
      onClick={() => onOpenRow(row)}
    >
      <div
        className="flex items-center justify-center bg-[var(--bg-sidebar)]"
        style={{ height: Math.round(size * 0.55) }}
      >
        {cover && isLocalImageUrl(cover) ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImageIcon className="h-6 w-6 text-[var(--text-tertiary)]" aria-hidden="true" />
        )}
      </div>
      <div className="p-3">
        <RowCard row={row} properties={properties} layout={layout} />
      </div>
    </button>
  );
}

export function GalleryView({ properties, layout, data, onOpenRow }: CardViewProps) {
  const size = CARD_MIN[layout.cardSize];
  return (
    <div className="h-full overflow-auto px-6 pb-6" data-testid="gallery-view">
      <TruncatedNotice data={data} />
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}
      >
        {data.rows.map((row) => (
          <GalleryCard
            key={row.id}
            row={row}
            properties={properties}
            layout={layout}
            size={size}
            onOpenRow={onOpenRow}
          />
        ))}
      </div>
    </div>
  );
}

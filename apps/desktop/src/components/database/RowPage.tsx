// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DatabaseRow, Page, Property } from '@notebarn/core';
import { Button, Dialog, DialogContent, DialogTitle } from '@notebarn/ui';
import { Maximize2, X } from 'lucide-react';
import * as React from 'react';
import { editorKindFor, parseValues, rowTitle } from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { BlockEditor } from '../editor/BlockEditor';
import { CellEditor, CellView, isEditableProperty } from './cells';

export type RowOpenMode = 'peek' | 'modal' | 'page';

interface RowPageProps {
  row: DatabaseRow;
  properties: Property[];
  mode: RowOpenMode;
  onClose: () => void;
  onEdit: (row: DatabaseRow, property: Property, value: unknown) => Promise<void>;
  /** Moves a peek or modal into a full page tab. */
  onOpenFullPage?: (page: Page, title: string) => void;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
  onOpenItem?: (referenceId: string) => void;
  onOpenPage?: (pageId: string) => void;
}

/** One property of a row: its name and a value that can be edited in place. */
export function Field({
  property,
  value,
  onCommit,
}: {
  property: Property;
  value: unknown;
  onCommit: (value: unknown) => Promise<void>;
}) {
  const [editing, setEditing] = React.useState(false);
  const editable = isEditableProperty(property);
  const kind = editorKindFor(property.propertyType);
  return (
    <div
      className="grid grid-cols-[140px_1fr] items-center gap-2 py-0.5"
      data-testid="row-property"
    >
      <span className="truncate text-[13px] text-[var(--text-secondary)]">{property.name}</span>
      <div className="relative min-h-8 rounded-[var(--r-sm)] hover:bg-[var(--bg-hover)]">
        {editing && editable && kind !== 'checkbox' ? (
          <div className="h-8">
            <CellEditor
              property={property}
              value={value}
              onCommit={async (v) => {
                try {
                  await onCommit(v);
                  setEditing(false);
                } catch {
                  /* the container shows the message */
                }
              }}
              onCancel={() => setEditing(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            disabled={!editable}
            aria-label={t('rowPage.edit', { name: property.name })}
            className="flex min-h-8 w-full items-center px-2 text-left text-[14px] disabled:cursor-default"
            onClick={() => {
              if (!editable) return;
              if (kind === 'checkbox')
                void onCommit(value === true ? null : true).catch(() => undefined);
              else setEditing(true);
            }}
          >
            <CellView property={property} value={kind === 'checkbox' ? (value ?? false) : value} />
          </button>
        )}
      </div>
    </div>
  );
}

function RowPageBody({
  row,
  properties,
  onEdit,
  onOpenFullPage,
  onClose,
  onOpenPdf,
  onOpenItem,
  onOpenPage,
  showFullPageButton,
}: Omit<RowPageProps, 'mode'> & { showFullPageButton: boolean }) {
  const [page, setPage] = React.useState<Page | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const values = React.useMemo(() => parseValues(row), [row]);
  const title = properties.find((p) => p.propertyType === 'title');
  const shownTitle = rowTitle(row, properties);
  const [titleText, setTitleText] = React.useState(shownTitle);

  React.useEffect(() => setTitleText(shownTitle), [shownTitle]);

  React.useEffect(() => {
    let cancelled = false;
    setPage(null);
    ipc
      .ensureRowPage(row.id)
      .then((p) => {
        if (!cancelled) setPage(p);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [row.id]);

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="row-page">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-2">
        <div className="flex-1" />
        {showFullPageButton && page && onOpenFullPage && (
          <Button size="sm" variant="ghost" onClick={() => onOpenFullPage(page, shownTitle)}>
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('rowPage.open_as_page')}
          </Button>
        )}
        <button
          type="button"
          aria-label={t('rowPage.close_row')}
          className="rounded-sm p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        {title && (
          <input
            aria-label={t('rowPage.row_title')}
            className="mb-3 w-full border-0 bg-transparent text-[28px] font-semibold leading-tight text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            placeholder={t('rowPage.untitled')}
            value={titleText === t('model.untitled') && !values[title.id] ? '' : titleText}
            onChange={(e) => setTitleText(e.target.value)}
            onBlur={() => {
              const next = titleText.trim();
              if (
                next !== (typeof values[title.id] === 'string' ? (values[title.id] as string) : '')
              ) {
                void onEdit(row, title, next === '' ? null : next).catch(() => undefined);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
        )}
        <div className="mb-4 border-b border-[var(--border)] pb-3">
          {properties
            .filter((p) => p.propertyType !== 'title')
            .map((p) => (
              <Field
                key={p.id}
                property={p}
                value={values[p.id]}
                onCommit={(v) => onEdit(row, p, v)}
              />
            ))}
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-[var(--danger)]">
            {error}
          </p>
        )}
        {page ? (
          <BlockEditor
            key={page.id}
            pageId={page.id}
            workspaceId={page.workspaceId}
            isLocked={page.isLocked}
            pageFont={page.pageFont}
            width="default"
            onOpenPdf={onOpenPdf}
            onOpenItem={onOpenItem}
            onOpenPage={onOpenPage}
          />
        ) : (
          !error && (
            <p className="text-[13px] text-[var(--text-tertiary)]">
              {t('rowPage.opening_the_rows_page')}
            </p>
          )
        )}
      </div>
    </div>
  );
}

/** A database row opened as a page: its properties on top and the full block editor below. */
export function RowPage(props: RowPageProps) {
  const { mode, onClose } = props;
  if (mode === 'modal') {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="h-[80vh] w-[min(820px,92vw)] max-w-none overflow-hidden p-0">
          <DialogTitle className="sr-only">{t('rowPage.row')}</DialogTitle>
          <RowPageBody {...props} showFullPageButton />
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <aside
      aria-label={t('rowPage.row_peek')}
      className={
        mode === 'peek'
          ? 'absolute inset-y-0 right-0 z-30 flex w-[min(480px,100%)] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-page)] shadow-[var(--shadow-popover)]'
          : 'flex h-full w-full flex-col bg-[var(--bg-page)]'
      }
    >
      <RowPageBody {...props} showFullPageButton={mode === 'peek'} />
    </aside>
  );
}

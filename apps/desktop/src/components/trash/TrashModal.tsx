// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page, TrashContents } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@notebarn/ui';
import { RotateCcw, Trash2 } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { listText } from '../../lib/listText';

interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  /** Called after a page (and the sub-pages deleted with it) was restored. */
  onPageRestored: (page: Page) => void;
}

type Kind = 'page' | 'reference' | 'row' | 'database' | 'canvas' | 'canvas_items';

interface Confirming {
  kind: Kind;
  id: string;
  title: string;
  /** What else goes with it, in words: "and its 2 sub-pages". */
  extra: string;
}

const EMPTY: TrashContents = {
  pages: [],
  references: [],
  rows: [],
  databases: [],
  canvases: [],
  canvasItems: [],
};
const PURGE_CHOICES = [7, 30, 60, 90];

function deletedText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${t('trash.item_deleted_at')} ${date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}`;
}

/** Days left before automatic removal, or null when it is off or already due. */
function daysLeft(deletedAt: string, purgeAfter: number | null): number | null {
  if (purgeAfter === null) return null;
  const age = (Date.now() - new Date(deletedAt).getTime()) / 86_400_000;
  const left = Math.ceil(purgeAfter - age);
  return Number.isFinite(left) && left > 0 ? left : null;
}

/** Deleted pages, references, databases, rows and canvases: restore them, or delete them for good. */
export function TrashModal({ isOpen, onClose, workspaceId, onPageRestored }: TrashModalProps) {
  const [contents, setContents] = React.useState<TrashContents>(EMPTY);
  const [isLoading, setIsLoading] = React.useState(false);
  const [confirming, setConfirming] = React.useState<Confirming | null>(null);
  const [purgeAfter, setPurgeAfter] = React.useState<number | null>(30);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const fetchTrash = React.useCallback(async () => {
    if (!workspaceId) return;
    setIsLoading(true);
    try {
      const [items, days] = await Promise.all([
        ipc.listTrashContents(workspaceId),
        ipc.getTrashAutoPurgeDays(),
      ]);
      setContents(items);
      setPurgeAfter(days);
    } catch (err) {
      console.error('Failed to list trash:', err);
      setError(t('trashModal.could_not_load_the_trash_close'));
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId]);

  React.useEffect(() => {
    if (isOpen) {
      setError(null);
      setNotice(null);
      setConfirming(null);
      void fetchTrash();
    }
  }, [isOpen, fetchTrash]);

  const run = async (action: () => Promise<string | null>) => {
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (e) {
      setError(
        e instanceof Error && e.message ? e.message : t('trashModal.that_did_not_work_nothing_was'),
      );
    } finally {
      await fetchTrash();
    }
  };

  const restorePage = (page: Page, descendants: number) =>
    run(async () => {
      const restored = await ipc.restorePage(page.id);
      onPageRestored(restored);
      return descendants > 0
        ? t('trash.restored_with', {
            title: page.title || t('page.untitled'),
            count: descendants,
          })
        : t('trash.restored', { title: page.title || t('page.untitled') });
    });

  const restoreReference = (id: string, title: string) =>
    run(async () => {
      await ipc.restoreReference(id);
      return t('trashModal.restored_to_your_library', { title });
    });

  const restoreRow = (id: string, title: string) =>
    run(async () => {
      await ipc.restoreRow(id);
      return t('trashModal.restored', { value: title || t('trashModal.untitled_2') });
    });

  const restoreDatabase = (id: string, name: string) =>
    run(async () => {
      await ipc.restoreDatabase(id);
      return t('trash.restored', { title: name });
    });

  const restoreCanvas = (id: string, name: string) =>
    run(async () => {
      await ipc.restoreCanvas(id);
      return t('trash.canvas_restored').replace('{name}', name);
    });

  const restoreCanvasEntry = (canvasId: string, deletedAt: string, canvasName: string) =>
    run(async () => {
      const count = await ipc.restoreCanvasTrashEntry(canvasId, deletedAt);
      return t('trash.canvas_items_restored', { count, name: canvasName });
    });

  const purge = (item: Confirming) =>
    run(async () => {
      await ipc.purgeTrashItem(item.kind, item.id);
      setConfirming(null);
      return t('trashModal.deleted_for_good', { title: item.title });
    });

  const changePurge = (value: string) =>
    run(async () => {
      const days = value === 'off' ? null : Number(value);
      await ipc.setTrashAutoPurgeDays(days);
      return days === null
        ? t('trashModal.items_now_stay_in_the_trash')
        : t('trashModal.items_will_be_deleted_for_good', { days });
    });

  const hint = (deletedAt: string) => {
    const left = daysLeft(deletedAt, purgeAfter);
    return left === null ? null : (
      <span className="text-text-tertiary">
        {' · '}
        {t('trash.removed_in', { count: left })}
      </span>
    );
  };

  const empty = (what: string) => (
    <EmptyState
      icon={<Trash2 className="h-8 w-8 text-text-tertiary" />}
      title={t('trashModal.no_in_the_trash', { what })}
      description={t('trash.empty_state_desc')}
      className="py-6"
    />
  );

  const rowShell = (
    key: string,
    title: string,
    detail: React.ReactNode,
    restore: () => void,
    remove: () => void,
  ) => (
    <li
      key={key}
      data-testid="trash-item"
      className="flex items-center justify-between rounded p-2 text-sm transition-colors hover:bg-hover"
    >
      <div className="min-w-0">
        <p className="truncate font-medium text-text-primary">{title}</p>
        <p className="text-[11px] text-text-secondary">{detail}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={restore}
          className="flex items-center gap-1 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5 text-accent" />
          <span>{t('action.restore')}</span>
        </Button>
        <Button size="sm" variant="ghost" onClick={remove} className="text-xs text-danger">
          {t('trashModal.delete_forever')}
        </Button>
      </div>
    </li>
  );

  const counts = {
    pages: contents.pages.length,
    references: contents.references.length,
    rows: contents.rows.length,
    databases: contents.databases.length,
    canvases: contents.canvases.length,
    canvasItems: contents.canvasItems.length,
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl" data-testid="trash-modal">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Trash2 className="h-5 w-5 text-accent" />
            <DialogTitle>{t('trash.title')}</DialogTitle>
          </div>
          <DialogDescription>{t('trashModal.deleted_items_wait_here_until_you')}</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="pages">
          <TabsList className="h-auto w-full flex-wrap justify-start">
            <TabsTrigger value="pages">
              {t('trashModal.pages', { pages: counts.pages })}
            </TabsTrigger>
            <TabsTrigger value="references">
              {t('trashModal.references', { references: counts.references })}
            </TabsTrigger>
            <TabsTrigger value="rows">
              {t('trashModal.database_rows', { rows: counts.rows })}
            </TabsTrigger>
            <TabsTrigger value="databases">
              {t('trash.databases_tab', { databases: counts.databases })}
            </TabsTrigger>
            <TabsTrigger value="canvases">
              {t('trash.canvases_tab')} ({counts.canvases})
            </TabsTrigger>
            <TabsTrigger value="canvasItems">
              {t('trash.canvas_items_tab')} ({counts.canvasItems})
            </TabsTrigger>
          </TabsList>

          {isLoading ? (
            <div className="space-y-2 p-2">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : (
            <>
              <TabsContent value="pages" className="max-h-[300px] overflow-y-auto py-2">
                {contents.pages.length === 0 ? (
                  empty('pages')
                ) : (
                  <ul className="space-y-1">
                    {contents.pages.map(({ page, descendants }) =>
                      rowShell(
                        page.id,
                        `${page.icon ?? ''} ${page.title || t('page.untitled')}`.trim(),
                        <>
                          {deletedText(page.deletedAt ?? '')}
                          {descendants > 0
                            ? ` · ${t('trash.with_subpages', { count: descendants })}`
                            : ''}
                          {hint(page.deletedAt ?? '')}
                        </>,
                        () => void restorePage(page, descendants),
                        () =>
                          setConfirming({
                            kind: 'page',
                            id: page.id,
                            title: page.title || t('page.untitled'),
                            extra:
                              descendants > 0
                                ? ` ${t('trash.and_subpages', { count: descendants })}`
                                : '',
                          }),
                      ),
                    )}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="references" className="max-h-[300px] overflow-y-auto py-2">
                {contents.references.length === 0 ? (
                  empty('references')
                ) : (
                  <ul className="space-y-1">
                    {contents.references.map((ref) =>
                      rowShell(
                        ref.id,
                        ref.title || t('trashModal.untitled_2'),
                        <>
                          {deletedText(ref.deletedAt)}
                          {hint(ref.deletedAt)}
                        </>,
                        () => void restoreReference(ref.id, ref.title),
                        () =>
                          setConfirming({
                            kind: 'reference',
                            id: ref.id,
                            title: ref.title || t('trashModal.untitled'),
                            extra: '',
                          }),
                      ),
                    )}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="rows" className="max-h-[300px] overflow-y-auto py-2">
                {contents.rows.length === 0 ? (
                  empty(t('trashModal.database_rows_2'))
                ) : (
                  <ul className="space-y-1">
                    {contents.rows.map((row) =>
                      rowShell(
                        row.id,
                        row.title || t('trashModal.untitled_2'),
                        <>
                          {t('trashModal.from', { databaseName: row.databaseName })} ·{' '}
                          {deletedText(row.deletedAt)}
                          {hint(row.deletedAt)}
                        </>,
                        () => void restoreRow(row.id, row.title),
                        () =>
                          setConfirming({
                            kind: 'row',
                            id: row.id,
                            title: row.title || t('trashModal.untitled'),
                            extra: '',
                          }),
                      ),
                    )}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="databases" className="max-h-[300px] overflow-y-auto py-2">
                {contents.databases.length === 0 ? (
                  empty(t('trash.databases_word'))
                ) : (
                  <ul className="space-y-1">
                    {contents.databases.map((database) =>
                      rowShell(
                        database.id,
                        database.name,
                        <>
                          {t('trash.database_row_count', { count: database.rowCount })} ·{' '}
                          {deletedText(database.deletedAt)}
                          {hint(database.deletedAt)}
                        </>,
                        () => void restoreDatabase(database.id, database.name),
                        () =>
                          setConfirming({
                            kind: 'database',
                            id: database.id,
                            title: database.name,
                            extra: ` ${t('trash.and_database_rows', { count: database.rowCount })}`,
                          }),
                      ),
                    )}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="canvases" className="max-h-[300px] overflow-y-auto py-2">
                {contents.canvases.length === 0 ? (
                  empty('canvases')
                ) : (
                  <ul className="space-y-1">
                    {contents.canvases.map((canvas) =>
                      rowShell(
                        canvas.id,
                        `${canvas.icon ?? ''} ${canvas.name}`.trim(),
                        <>
                          {t('count.items', { count: canvas.itemCount, n: canvas.itemCount })} ·{' '}
                          {deletedText(canvas.deletedAt)}
                          {hint(canvas.deletedAt)}
                        </>,
                        () => void restoreCanvas(canvas.id, canvas.name),
                        () =>
                          setConfirming({
                            kind: 'canvas',
                            id: canvas.id,
                            title: canvas.name,
                            extra:
                              canvas.itemCount > 0
                                ? ` ${t('trash.and_items', { count: canvas.itemCount })}`
                                : '',
                          }),
                      ),
                    )}
                  </ul>
                )}
              </TabsContent>
              <TabsContent value="canvasItems" className="max-h-[300px] overflow-y-auto py-2">
                {contents.canvasItems.length === 0 ? (
                  empty('canvas items')
                ) : (
                  <ul className="space-y-1">
                    {contents.canvasItems.map((entry) => {
                      const what = [
                        entry.itemCount > 0
                          ? t('count.items', { count: entry.itemCount, n: entry.itemCount })
                          : null,
                        entry.connectorCount > 0
                          ? t('count.connectors', { count: entry.connectorCount })
                          : null,
                      ].filter((part): part is string => part !== null);
                      const key = `${entry.canvasId}|${entry.deletedAt}`;
                      return rowShell(
                        key,
                        t('trash.canvas_items_title', {
                          what: listText(what),
                          name: entry.canvasName,
                        }),
                        <>
                          {entry.titles.join(', ')} · {deletedText(entry.deletedAt)}
                          {hint(entry.deletedAt)}
                        </>,
                        () =>
                          void restoreCanvasEntry(
                            entry.canvasId,
                            entry.deletedAt,
                            entry.canvasName,
                          ),
                        () =>
                          setConfirming({
                            kind: 'canvas_items',
                            id: key,
                            title: t('trash.canvas_items_title', {
                              what: listText(what),
                              name: entry.canvasName,
                            }),
                            extra: '',
                          }),
                      );
                    })}
                  </ul>
                )}
              </TabsContent>
            </>
          )}
        </Tabs>

        {confirming ? (
          <div
            role="alertdialog"
            aria-label={t('trashModal.delete_for_good')}
            data-testid="trash-confirm"
            className="rounded-md border border-[var(--danger)] p-3 text-sm"
          >
            <p className="mb-2 text-text-primary">
              {t('trashModal.delete_for_good_this_cannot_be', {
                title: confirming.title,
                extra: confirming.extra,
              })}
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => void purge(confirming)}>
                {t('trashModal.delete_forever')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                {t('trashModal.keep_it')}
              </Button>
            </div>
          </div>
        ) : null}

        {notice ? (
          <p role="status" className="text-xs text-text-secondary">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-xs">
          <label htmlFor="trash-auto-purge" className="text-text-secondary">
            {t('trashModal.delete_items_for_good_after')}
          </label>
          <select
            id="trash-auto-purge"
            className="h-8 rounded border border-border bg-page px-2 text-xs"
            value={purgeAfter === null ? 'off' : String(purgeAfter)}
            onChange={(e) => void changePurge(e.target.value)}
          >
            <option value="off">{t('trashModal.never_i_will_delete_them_myself')}</option>
            {PURGE_CHOICES.map((days) => (
              <option key={days} value={days}>
                {t('trashModal.days', { days })}
              </option>
            ))}
          </select>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CollectionWithCount,
  Database,
  DatabaseRow,
  ItemSummary,
  ReferenceDragPayload,
  SavedSearch,
  TagWithCount,
} from '@notebarn/core';
import { Button, EmptyState, Skeleton, useToast } from '@notebarn/ui';
import { BookOpen, FilterX, LayoutGrid, Plus, Search, Table2 } from 'lucide-react';
import * as React from 'react';
import { parseValues } from '../../lib/database/model';
import { referencePropertyId } from '../../lib/database/referenceFields';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { libraryScopeFilter, smartCountFilters } from '../../lib/library/baseFilter';
import { migrateSavedViews } from '../../lib/library/migrateSavedViews';
import { FindAndCollect } from '../ai/collect/FindAndCollect';
import { ColumnAccessoryContext } from '../database/ColumnAccessoryContext';
import { DatabaseView, type SelectionApi } from '../database/DatabaseView';
import { useDatabaseChanges } from '../database/useDatabase';
import { FindRelatedDialog } from '../discovery/FindRelatedDialog';
import { MissingDialog } from '../discovery/MissingDialog';
import { CheckReferencesDialog } from '../integrity/CheckReferencesDialog';
import { BetaMarker } from '../integrity/useMaturity';
import { VerificationResultsDialog } from '../integrity/VerificationResultsDialog';
import { AddItemDialog, detectIdentifierType } from '../library/AddItemDialog';
import { BulkActionBar } from '../library/BulkActionBar';
import { CollectionsTree } from '../library/CollectionsTree';
import { ExportDialog } from '../library/ExportDialog';
import { ImportWizardDialog } from '../library/ImportWizardDialog';
import { ItemDetailPanel } from '../library/ItemDetailPanel';
import type { ReadingStatus } from '../library/types';

interface LibraryViewProps {
  workspaceId: string;
  onOpenPeek?: (itemId: string) => void;
  onOpenFullItem?: (itemId: string) => void;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
  onNavigateToDuplicates?: () => void;
  /** Opens a database in its own tab, for the literature review that was just created. */
  onOpenDatabase?: (database: Database) => void;
  /** Asks to make a canvas from a collection (the app shows the options). */
  onCreateCanvasFromCollection?: (collectionId: string, collectionName: string) => void;
}

interface Counts {
  totalAll: number;
  unfiled: number;
  trash: number;
  readingQueue: number;
  recent: number;
  pdf: number;
}

const NO_COUNTS: Counts = {
  totalAll: 0,
  unfiled: 0,
  trash: 0,
  readingQueue: 0,
  recent: 0,
  pdf: 0,
};

const SKELETON_KEYS = [
  'skeleton-1',
  'skeleton-2',
  'skeleton-3',
  'skeleton-4',
  'skeleton-5',
  'skeleton-6',
  'skeleton-7',
  'skeleton-8',
  'skeleton-9',
  'skeleton-10',
  'skeleton-11',
  'skeleton-12',
];

/** How long typing in the search box waits before the table is asked again. */
const SEARCH_DELAY_MS = 200;

/** What the item panel shows before the full item has loaded, read from a table row. */
function summaryFromRow(row: DatabaseRow, databaseId: string, tags: TagWithCount[]): ItemSummary {
  const cells = parseValues(row);
  const text = (field: string): string | null => {
    const value = cells[referencePropertyId(databaseId, field as never)];
    return typeof value === 'string' && value ? value : null;
  };
  const list = (field: string): string[] => {
    const value = cells[referencePropertyId(databaseId, field as never)];
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  };
  const attachments = cells[referencePropertyId(databaseId, 'attachments' as never)];
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    itemType: text('item_type') ?? 'journalArticle',
    title: text('title') ?? '',
    creatorsSummary: text('creators') ?? '',
    date: text('date'),
    publicationTitle: text('publication_title'),
    citationKey: text('citation_key'),
    doi: text('doi'),
    status: text('status') ?? 'to_read',
    tags: list('tags')
      .map((id) => tags.find((t) => t.id === id)?.name)
      .filter((name): name is string => Boolean(name)),
    collectionIds: list('collections'),
    attachmentsCount: BigInt(typeof attachments === 'number' ? attachments : 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** What dragging a library row carries to a canvas: the paper, with the words its card shows. */
function referenceDragOf(row: DatabaseRow, databaseId: string): ReferenceDragPayload {
  const summary = summaryFromRow(row, databaseId, []);
  return {
    id: row.id,
    title: summary.title,
    authors: summary.creatorsSummary || null,
    year: summary.date?.slice(0, 4) || null,
    citationKey: summary.citationKey,
  };
}

function LibrarySearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative flex w-64 items-center">
      <Search
        className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label={t('libraryView.search_the_library')}
        placeholder={t('libraryView.search_items_authors_tags')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-full rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-card)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]"
      />
    </div>
  );
}

/** The "Beta" marker beside a check's column name, read from the maturity registry. */
function checkMarker(propertyId: string): React.ReactNode {
  if (propertyId.endsWith(':verification')) {
    return <BetaMarker checkId="reference_verification" />;
  }
  return propertyId.endsWith(':source_notes') ? <BetaMarker checkId="source_hints" /> : null;
}

export function LibraryView({
  workspaceId,
  onOpenPeek,
  onOpenFullItem,
  onOpenPdf,
  onNavigateToDuplicates,
  onOpenDatabase,
  onCreateCanvasFromCollection,
}: LibraryViewProps) {
  const { toast } = useToast();

  // The library is the built-in References database of the workspace.
  const [database, setDatabase] = React.useState<Database | null>(null);
  const rowDrag = React.useCallback(
    (row: DatabaseRow) => (database ? referenceDragOf(row, database.id) : null),
    [database],
  );
  const [setupError, setSetupError] = React.useState<string | null>(null);

  const [collections, setCollections] = React.useState<CollectionWithCount[]>([]);
  const [tags, setTags] = React.useState<TagWithCount[]>([]);
  const [savedSearches, setSavedSearches] = React.useState<SavedSearch[]>([]);
  const [counts, setCounts] = React.useState<Counts>(NO_COUNTS);

  // The "Has source notes" filter.
  const [onlyWithNotes, setOnlyWithNotes] = React.useState(false);
  // What the collections tree and the search box select.
  const [activeCollectionId, setActiveCollectionId] = React.useState<string>('all');
  // The collections tree names the selected tag by its name, which is unique in a workspace.
  const [activeTagName, setActiveTagName] = React.useState<string | null>(null);
  const [searchText, setSearchText] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchText), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  // Source notes, duplicates included, are worked out on this computer when the Library opens and
  // when references are added or removed. No request is made.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the count is the reason to run again
  React.useEffect(() => {
    void ipc.refreshSourceNotes(workspaceId).catch(() => undefined);
  }, [workspaceId, counts.totalAll]);

  // The item panel
  const [detailRow, setDetailRow] = React.useState<DatabaseRow | null>(null);
  const [detailMode, setDetailMode] = React.useState<'peek' | 'full'>('peek');

  // Add, import and export
  const [isAddItemOpen, setIsAddItemOpen] = React.useState(false);
  const [isImportOpen, setIsImportOpen] = React.useState(false);
  const [isCollectOpen, setIsCollectOpen] = React.useState(false);
  const [isCheckOpen, setIsCheckOpen] = React.useState(false);
  const [isResultsOpen, setIsResultsOpen] = React.useState(false);
  const [checkIds, setCheckIds] = React.useState<string[]>([]);
  const [isRelatedOpen, setIsRelatedOpen] = React.useState(false);
  const [isMissingOpen, setIsMissingOpen] = React.useState(false);
  const [relatedIds, setRelatedIds] = React.useState<string[]>([]);
  const [isExportOpen, setIsExportOpen] = React.useState(false);
  const selectionRef = React.useRef<SelectionApi | null>(null);
  const [exportIds, setExportIds] = React.useState<string[]>([]);

  const changes = useDatabaseChanges(database?.id ?? null);

  // 1. Find the References database and bring the saved views of the old library across, once.
  React.useEffect(() => {
    let cancelled = false;
    setDatabase(null);
    setSetupError(null);
    (async () => {
      try {
        const found = await ipc.getReferencesDatabase(workspaceId);
        const migrated = await migrateSavedViews(found, workspaceId);
        if (cancelled) return;
        if (migrated && migrated.migrated > 0) {
          const notes = migrated.notes.map((n) => `${n.view}: ${n.note}`);
          toast({
            title: t('libraryView.your_saved_library_views_moved'),
            description:
              notes.length > 0
                ? t('libraryView.views_were_copied', {
                    migrated: migrated.migrated,
                    value: notes.join(' '),
                  })
                : t('libraryView.views_were_copied_and_look_the', { migrated: migrated.migrated }),
          });
        }
        setDatabase(found);
      } catch (err: unknown) {
        if (!cancelled) setSetupError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, toast]);

  // 2. The lists next to the table. They reload whenever references, tags or collections change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` triggers a reload on purpose.
  React.useEffect(() => {
    if (!database) return;
    let cancelled = false;
    (async () => {
      try {
        const [cols, tgs, saved] = await Promise.all([
          ipc.listCollections(workspaceId),
          ipc.listTags(workspaceId),
          ipc.listSavedSearches(workspaceId),
        ]);
        if (cancelled) return;
        setCollections(cols);
        setTags(tgs);
        setSavedSearches(saved);

        const filters = smartCountFilters(database.id);
        const entries = await Promise.all(
          Object.entries(filters).map(async ([key, filter]) => {
            const result = await ipc.queryDatabaseRows(database.id, {
              filter,
              sorts: [],
              groupBy: null,
              aggregates: [],
              limit: 1,
              offset: 0,
            });
            return [key, Number(result.total)] as const;
          }),
        );
        if (!cancelled) setCounts({ ...NO_COUNTS, ...Object.fromEntries(entries) });
      } catch (err: unknown) {
        if (!cancelled) {
          toast({
            title: t('libraryView.error_loading_library'),
            description: (err as Error).message,
            variant: 'danger',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [database, workspaceId, changes, toast]);

  // 3. Global paste handler: a DOI, arXiv id or URL in the clipboard becomes a reference.
  React.useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      // Don't intercept if typing in an input, textarea, or contentEditable
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }

      const text = e.clipboardData?.getData('text')?.trim();
      if (!text) return;

      const detected = detectIdentifierType(text);
      if (detected) {
        e.preventDefault();
        toast({
          title: t('libraryView.detected_in_clipboard', { detected: detected.toUpperCase() }),
          description: t('libraryView.importing', { text }),
        });

        try {
          const res = await ipc.addItemByIdentifier(workspaceId, text);
          toast({
            title: t('libraryView.added_to_library'),
            description: res.item.reference.title,
          });
        } catch (err: unknown) {
          toast({
            title: t('libraryView.could_not_import_from_clipboard'),
            description: (err as Error).message,
            variant: 'danger',
          });
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [workspaceId, toast]);

  // The filter that the collection, tag and search put on top of the open view.
  const scopeFilter = React.useMemo(
    () =>
      database
        ? libraryScopeFilter({
            databaseId: database.id,
            selection: activeCollectionId,
            tagId: tags.find((t) => t.name === activeTagName)?.id ?? null,
            search: searchQuery,
            tags: tags.map((t) => ({ id: t.id, name: t.name })),
            withSourceNotes: onlyWithNotes,
          })
        : null,
    [database, activeCollectionId, activeTagName, searchQuery, tags, onlyWithNotes],
  );

  // Bulk operations on the selected references
  const failed = React.useCallback(
    (title: string, err: unknown) =>
      toast({ title, description: (err as Error).message, variant: 'danger' }),
    [toast],
  );

  const bulkStatus = async (api: SelectionApi, status: ReadingStatus) => {
    try {
      const ids = await api.resolveIds();
      await ipc.bulkUpdateStatus(ids, status);
      toast({
        title: t('libraryView.status_updated'),
        description: t('libraryView.updated_items_to', {
          count: ids.length,
          status: status.replace('_', ' '),
        }),
      });
    } catch (err) {
      failed(t('libraryView.failed_to_update_status_in_bulk'), err);
    }
  };

  const bulkAddCollection = async (api: SelectionApi, collectionId: string) => {
    try {
      const ids = await api.resolveIds();
      await ipc.bulkAddCollection(ids, collectionId);
      toast({
        title: t('libraryView.added_to_collection'),
        description: t('libraryView.added_items_to_collection', { count: ids.length }),
      });
    } catch (err) {
      failed(t('libraryView.failed_to_add_items_to_collection'), err);
    }
  };

  const bulkAddTag = async (api: SelectionApi, tagName: string) => {
    try {
      const ids = await api.resolveIds();
      await ipc.bulkAddTag(ids, tagName);
      toast({
        title: t('libraryView.tag_added'),
        description: t('libraryView.tagged_items_with', { count: ids.length, tagName }),
      });
    } catch (err) {
      failed(t('libraryView.failed_to_add_tag_in_bulk'), err);
    }
  };

  const bulkDelete = async (api: SelectionApi) => {
    try {
      const ids = await api.resolveIds();
      await ipc.bulkDeleteItems(ids);
      api.clear();
      toast({
        title: t('libraryView.items_moved_to_trash'),
        description: t('libraryView.deleted_items', { count: ids.length }),
      });
    } catch (err) {
      failed(t('libraryView.failed_to_delete_items'), err);
    }
  };

  // Collections and tags
  const reloadCollections = async () => setCollections(await ipc.listCollections(workspaceId));
  const reloadTags = async () => setTags(await ipc.listTags(workspaceId));

  const handleCreateCollection = async (name: string, parentId?: string | null) => {
    try {
      await ipc.createCollection(workspaceId, name, parentId);
      await reloadCollections();
      toast({ title: t('libraryView.collection_created'), description: name });
    } catch (err) {
      failed(t('libraryView.error_creating_collection'), err);
    }
  };

  const handleRenameCollection = async (id: string, name: string) => {
    try {
      await ipc.updateCollection(id, name);
      await reloadCollections();
    } catch (err) {
      failed(t('libraryView.error_renaming_collection'), err);
    }
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await ipc.deleteCollection(id);
      await reloadCollections();
      if (activeCollectionId === id) setActiveCollectionId('all');
      toast({ title: t('libraryView.collection_deleted') });
    } catch (err) {
      failed(t('libraryView.error_deleting_collection'), err);
    }
  };

  const handleMoveCollection = async (id: string, newParentId: string | null) => {
    try {
      await ipc.updateCollection(id, undefined, newParentId);
      await reloadCollections();
    } catch (err) {
      failed(t('libraryView.error_moving_collection'), err);
    }
  };

  const handleCreateTag = async (name: string, color?: string) => {
    try {
      await ipc.createTag(workspaceId, name, color);
      await reloadTags();
    } catch (err) {
      failed(t('libraryView.error_creating_tag'), err);
    }
  };

  const handleDeleteTag = async (id: string) => {
    try {
      const deleted = tags.find((t) => t.id === id);
      await ipc.deleteTag(id);
      await reloadTags();
      if (deleted && activeTagName === deleted.name) setActiveTagName(null);
    } catch (err) {
      failed(t('libraryView.error_deleting_tag'), err);
    }
  };

  // Literature review: a matrix of the papers of a collection
  const handleCreateLiteratureReview = async (collectionId: string | null) => {
    try {
      const review = await ipc.createLiteratureReview(workspaceId, collectionId);
      const rows = Number(review.rowCount);
      toast({
        title: t('libraryView.literature_review_created'),
        description:
          rows > 0
            ? t('library.review_ready', { count: rows, name: review.database.name })
            : t('libraryView.is_ready_add_papers_by_choosing', { name: review.database.name }),
      });
      onOpenDatabase?.(review.database);
    } catch (err) {
      failed(t('libraryView.could_not_create_the_literature_review'), err);
    }
  };

  // The item panel
  const openItem = (row: DatabaseRow) => {
    setDetailRow(row);
    setDetailMode('peek');
    onOpenPeek?.(row.id);
  };

  const toggleFullPage = () => {
    setDetailMode((mode) => {
      const next = mode === 'peek' ? 'full' : 'peek';
      if (next === 'full' && detailRow) onOpenFullItem?.(detailRow.id);
      return next;
    });
  };

  const closeItem = () => setDetailRow(null);

  const openExport = async () => {
    const api = selectionRef.current;
    try {
      setExportIds(api && api.count > 0 ? await api.resolveIds() : []);
    } catch {
      setExportIds([]);
    }
    setIsExportOpen(true);
  };

  /** One selected reference is checked at once; anything else shows the plan first. */
  // The first-run tour asks for the Check references dialog, which still asks before it sends.
  React.useEffect(() => {
    const open = () => {
      setCheckIds([]);
      setIsCheckOpen(true);
    };
    window.addEventListener('notebarn:tour-open-check', open);
    return () => window.removeEventListener('notebarn:tour-open-check', open);
  }, []);

  const openCheck = async () => {
    const api = selectionRef.current;
    let ids: string[] = [];
    try {
      ids = api && api.count > 0 ? await api.resolveIds() : [];
    } catch {
      ids = [];
    }
    if (ids.length === 1) {
      try {
        await ipc.startVerification(workspaceId, ids);
        toast({ title: t('verify.checking') });
      } catch (err) {
        failed(t('verify.check_failed', { message: String(err) }), err);
      }
      return;
    }
    setCheckIds(ids);
    setIsCheckOpen(true);
  };

  /** Seeds for "Find related to these": the selected papers, or the open collection's. */
  const openRelated = async () => {
    const api = selectionRef.current;
    try {
      setRelatedIds(api && api.count > 0 ? await api.resolveIds() : []);
    } catch {
      setRelatedIds([]);
    }
    setIsRelatedOpen(true);
  };

  const activeCollection = collections.find((c) => c.id === activeCollectionId);
  const realCollectionId =
    activeCollection && !['all', 'unfiled', 'trash'].includes(activeCollection.id)
      ? activeCollection.id
      : null;
  const realCollectionName = activeCollection?.name ?? '';
  const realCollectionCount = Number(activeCollection?.itemCount ?? 0);
  const realCollection = React.useMemo(
    () =>
      realCollectionId
        ? { id: realCollectionId, name: realCollectionName, count: realCollectionCount }
        : null,
    [realCollectionId, realCollectionName, realCollectionCount],
  );
  const collectionPaperIds = React.useCallback(async () => {
    if (!realCollection) return [];
    const items = await ipc.listItems(workspaceId);
    return items.filter((item) => item.collectionIds.includes(realCollection.id)).map((i) => i.id);
  }, [realCollection, workspaceId]);

  if (setupError) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <EmptyState
          icon={<FilterX className="h-10 w-10 text-text-tertiary" />}
          title={t('libraryView.the_library_could_not_be_opened')}
          description={t('libraryView.restart_notebarn_your_references_are_saf', { setupError })}
          className="max-w-md"
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-surface">
      {/* 1. Left Collections Tree */}
      <CollectionsTree
        collections={collections}
        tags={tags}
        activeCollectionId={activeCollectionId}
        activeTagId={activeTagName}
        onSelectCollection={setActiveCollectionId}
        onSelectTag={setActiveTagName}
        onCreateCollection={handleCreateCollection}
        onRenameCollection={handleRenameCollection}
        onDeleteCollection={handleDeleteCollection}
        onMoveCollection={handleMoveCollection}
        onCreateTag={handleCreateTag}
        onDeleteTag={handleDeleteTag}
        totalAllCount={counts.totalAll}
        unfiledCount={counts.unfiled}
        trashCount={counts.trash}
        readingQueueCount={counts.readingQueue}
        recentCount={counts.recent}
        pdfCount={counts.pdf}
        savedSearches={savedSearches}
        onSelectSavedSearch={(saved) => {
          setActiveCollectionId(`saved:${saved.id}`);
          setSearchText(saved.query);
          setSearchQuery(saved.query);
        }}
        onDeleteSavedSearch={async (id) => {
          await ipc.deleteSavedSearch(workspaceId, id);
          setSavedSearches((prev) => prev.filter((s) => s.id !== id));
        }}
        onNavigateToDuplicates={onNavigateToDuplicates}
        onCreateLiteratureReview={(collectionId) => void handleCreateLiteratureReview(collectionId)}
        onCreateCanvasFromCollection={
          onCreateCanvasFromCollection
            ? (collectionId) => {
                const name = collections.find((c) => c.id === collectionId)?.name ?? '';
                onCreateCanvasFromCollection(collectionId, name);
              }
            : undefined
        }
      />

      {/* 2. The library table, boards and galleries: the References database */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {!database ? (
          <div className="flex h-full flex-col space-y-3 p-4">
            <Skeleton className="h-9 w-full rounded" />
            {SKELETON_KEYS.map((key) => (
              <Skeleton key={key} className="h-8 w-full rounded" />
            ))}
          </div>
        ) : (
          <ColumnAccessoryContext.Provider value={checkMarker}>
            <DatabaseView
              key={database.id}
              databaseId={database.id}
              workspaceId={workspaceId}
              hideTitle
              showCount
              simplePropertiesOnly
              gridLabel={t('libraryView.library_references_database')}
              baseFilter={scopeFilter}
              selectionRef={selectionRef}
              newLabel={t('libraryView.add_item')}
              newTour="library-add"
              onNewRow={() => setIsAddItemOpen(true)}
              onOpenRow={openItem}
              onOpenPdf={onOpenPdf}
              rowDrag={rowDrag}
              toolbarStart={<LibrarySearch value={searchText} onChange={setSearchText} />}
              toolbarEnd={
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setIsCollectOpen(true)}
                    title={t('collect.open_hint')}
                    data-testid="library-find-papers"
                  >
                    {t('collect.open')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => void openCheck()}
                    title={t('verify.check_references_hint')}
                    data-testid="library-check-references"
                    data-tour="check-references"
                  >
                    {t('verify.check_references')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => void openRelated()}
                    title={t('seeds.open_hint')}
                    data-testid="library-find-related"
                  >
                    {t('seeds.open')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setIsMissingOpen(true)}
                    title={t('missing.open_hint')}
                    data-testid="library-missing"
                  >
                    {t('missing.open')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setIsResultsOpen(true)}
                    data-testid="library-verification-results"
                    data-tour="verify-results"
                  >
                    {t('verify.results_open')}
                  </Button>
                  <Button
                    variant={onlyWithNotes ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    aria-pressed={onlyWithNotes}
                    onClick={() => setOnlyWithNotes((on) => !on)}
                    data-testid="library-has-source-notes"
                  >
                    {t('source.filter')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setIsImportOpen(true)}
                    title={t('libraryView.import_references_from_zotero_bibtex_ris')}
                  >
                    {t('libraryView.import')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => void openExport()}
                    title={t('libraryView.export_references_or_the_whole_library')}
                  >
                    {t('libraryView.export')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() =>
                      void handleCreateLiteratureReview(
                        activeCollection ? activeCollection.id : null,
                      )
                    }
                    title={
                      activeCollection
                        ? t('libraryView.compare_the_papers_of_in_a', {
                            name: activeCollection.name,
                          })
                        : t('libraryView.start_an_empty_literature_review_table')
                    }
                  >
                    <Table2 className="h-3 w-3" aria-hidden="true" />
                    {t('libraryView.literature_review')}
                  </Button>
                  {onCreateCanvasFromCollection && activeCollection ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1.5 text-xs"
                      data-testid="library-canvas-from-collection"
                      onClick={() =>
                        onCreateCanvasFromCollection(activeCollection.id, activeCollection.name)
                      }
                      title={t('canvas.from_collection_desc')}
                    >
                      <LayoutGrid className="h-3 w-3" aria-hidden="true" />
                      {t('canvas.from_collection')}
                    </Button>
                  ) : null}
                </>
              }
              renderSelectionBar={(api) => (
                <BulkActionBar
                  selectedCount={api.count}
                  totalFilteredCount={api.total}
                  collections={collections}
                  tags={tags}
                  onSelectAll={api.selectAll}
                  onClearSelection={api.clear}
                  onBulkStatus={(status) => void bulkStatus(api, status)}
                  onBulkAddCollection={(id) => void bulkAddCollection(api, id)}
                  onBulkAddTag={(name) => void bulkAddTag(api, name)}
                  onBulkDelete={() => void bulkDelete(api)}
                />
              )}
              renderEmpty={({ filtered, clearViewFilter }) =>
                counts.totalAll === 0 && !filtered ? (
                  <EmptyState
                    icon={<BookOpen className="h-10 w-10 text-accent" />}
                    title={t('libraryView.your_library_is_empty')}
                    description={t('libraryView.add_references_by_pasting_a_doi')}
                    action={
                      <Button
                        variant="primary"
                        onClick={() => setIsAddItemOpen(true)}
                        className="gap-2"
                      >
                        <Plus className="h-4 w-4" />
                        {t('libraryView.add_reference')}
                      </Button>
                    }
                    className="max-w-md"
                  />
                ) : (
                  <EmptyState
                    icon={<FilterX className="h-10 w-10 text-text-tertiary" />}
                    title={t('libraryView.no_items_match_your_filter')}
                    description={t('libraryView.try_clearing_search_query_resetting_filt')}
                    action={
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSearchText('');
                          setSearchQuery('');
                          clearViewFilter();
                          setActiveCollectionId('all');
                          setActiveTagName(null);
                          setOnlyWithNotes(false);
                        }}
                      >
                        {t('libraryView.clear_all_filters')}
                      </Button>
                    }
                    className="max-w-md"
                  />
                )
              }
            />
          </ColumnAccessoryContext.Provider>
        )}
      </div>

      {/* 3. Right Peek Panel / Full Detail Overlay */}
      {database && detailRow && (
        <ItemDetailPanel
          itemId={detailRow.id}
          initialSummary={summaryFromRow(detailRow, database.id, tags)}
          mode={detailMode}
          onClose={closeItem}
          onToggleFullPage={toggleFullPage}
          allCollections={collections}
          allTags={tags}
          onOpenPdf={onOpenPdf}
          onReviewDuplicates={onNavigateToDuplicates}
        />
      )}

      {/* 4. Add Item Dialog */}
      <AddItemDialog
        isOpen={isAddItemOpen}
        onClose={() => setIsAddItemOpen(false)}
        workspaceId={workspaceId}
        onItemAdded={() => undefined}
        initialIdentifier=""
      />

      {/* 4b. Find and collect */}
      <FindAndCollect
        open={isCollectOpen}
        onOpenChange={setIsCollectOpen}
        workspaceId={workspaceId}
        onOpenDatabase={
          onOpenDatabase
            ? (databaseId) => {
                setIsCollectOpen(false);
                void ipc.getDatabase(databaseId).then(onOpenDatabase);
              }
            : undefined
        }
      />

      {/* 4c. Check references */}
      <CheckReferencesDialog
        open={isCheckOpen}
        onOpenChange={setIsCheckOpen}
        workspaceId={workspaceId}
        selectedIds={checkIds}
        collection={
          activeCollection && !['all', 'unfiled', 'trash'].includes(activeCollection.id)
            ? { id: activeCollection.id, name: activeCollection.name }
            : null
        }
        onShowResults={() => setIsResultsOpen(true)}
      />
      <FindRelatedDialog
        open={isRelatedOpen}
        onOpenChange={setIsRelatedOpen}
        workspaceId={workspaceId}
        selectedIds={relatedIds}
        collection={realCollection}
        collections={collections.map((c) => ({ id: c.id, name: c.name }))}
        collectionIds={collectionPaperIds}
      />
      <MissingDialog
        open={isMissingOpen}
        onOpenChange={setIsMissingOpen}
        workspaceId={workspaceId}
        libraryCount={counts.totalAll}
        collection={realCollection}
      />
      <VerificationResultsDialog
        open={isResultsOpen}
        onOpenChange={setIsResultsOpen}
        workspaceId={workspaceId}
        onOpenReference={(id) => (onOpenFullItem ?? onOpenPeek)?.(id)}
      />

      {/* 5. Import Wizard Dialog */}
      <ImportWizardDialog
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        workspaceId={workspaceId}
        onImportComplete={() => undefined}
      />

      {/* 6. Export dialog */}
      <ExportDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        workspaceId={workspaceId}
        selectedItemIds={exportIds}
        totalItemCount={counts.totalAll}
        currentCollectionId={
          activeCollectionId &&
          !['all', 'unfiled', 'trash'].includes(activeCollectionId) &&
          !activeCollectionId.startsWith('smart:') &&
          !activeCollectionId.startsWith('saved:')
            ? activeCollectionId
            : null
        }
        currentCollectionName={activeCollection?.name ?? null}
      />
    </div>
  );
}

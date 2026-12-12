// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CollectionWithCount, SavedSearch, TagWithCount } from '@notebarn/core';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@notebarn/ui';
import {
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronRight,
  CopyCheck,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Library,
  MoreHorizontal,
  Paperclip,
  Plus,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { t } from '../../lib/i18n';
import { requestAskSources } from '../ai/chat/askEvents';
import { NoAiBadge, NoAiMenuItem } from '../ai/NoAiControl';

interface CollectionsTreeProps {
  collections: CollectionWithCount[];
  tags: TagWithCount[];
  activeCollectionId: string;
  activeTagId: string | null;
  onSelectCollection: (colId: string) => void;
  onSelectTag: (tagId: string | null) => void;
  onCreateCollection: (name: string, parentId?: string | null) => void;
  onRenameCollection: (id: string, name: string) => void;
  onDeleteCollection: (id: string) => void;
  onMoveCollection: (id: string, newParentId: string | null) => void;
  onCreateTag: (name: string, color?: string) => void;
  onDeleteTag: (id: string) => void;
  totalAllCount: number;
  unfiledCount: number;
  trashCount: number;
  readingQueueCount: number;
  recentCount: number;
  pdfCount: number;
  savedSearches?: SavedSearch[];
  onSelectSavedSearch?: (saved: SavedSearch) => void;
  onDeleteSavedSearch?: (id: string) => void;
  onNavigateToDuplicates?: () => void;
  /** Builds a literature-review table from the papers of a collection. */
  onCreateLiteratureReview?: (collectionId: string) => void;
  /** Makes a canvas with a card for every paper of a collection. */
  onCreateCanvasFromCollection?: (collectionId: string) => void;
}

export function CollectionsTree({
  collections,
  tags,
  activeCollectionId,
  activeTagId,
  onSelectCollection,
  onSelectTag,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onMoveCollection,
  onCreateTag,
  onDeleteTag,
  totalAllCount,
  unfiledCount,
  trashCount,
  readingQueueCount,
  recentCount,
  pdfCount,
  savedSearches = [],
  onSelectSavedSearch,
  onDeleteSavedSearch,
  onNavigateToDuplicates,
  onCreateCanvasFromCollection,
  onCreateLiteratureReview,
}: CollectionsTreeProps) {
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(() => new Set());
  const [newColParentId, setNewColParentId] = React.useState<string | null | undefined>(undefined);
  const [newColName, setNewColName] = React.useState('');
  const [editingColId, setEditingColId] = React.useState<string | null>(null);
  const [editingColName, setEditingColName] = React.useState('');

  const [isCreatingTag, setIsCreatingTag] = React.useState(false);
  const [newTagName, setNewTagName] = React.useState('');

  // Drag and drop state for reorganizing
  const [draggedColId, setDraggedColId] = React.useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = React.useState<string | null>(null);

  const toggleExpand = (id: string, e: React.SyntheticEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartCreateCol = (parentId: string | null = null, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setNewColParentId(parentId);
    setNewColName('');
    if (parentId) {
      setExpandedIds((prev) => new Set(prev).add(parentId));
    }
  };

  const handleCreateColSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newColName.trim() && newColParentId !== undefined) {
      onCreateCollection(newColName.trim(), newColParentId);
      setNewColParentId(undefined);
      setNewColName('');
    }
  };

  const handleRenameColSubmit = (id: string, e: React.FormEvent) => {
    e.preventDefault();
    if (editingColName.trim()) {
      onRenameCollection(id, editingColName.trim());
      setEditingColId(null);
    }
  };

  const handleCreateTagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newTagName.trim()) {
      onCreateTag(newTagName.trim());
      setNewTagName('');
      setIsCreatingTag(false);
    }
  };

  // Build tree hierarchy
  const rootCollections = React.useMemo(() => {
    return collections.filter((c) => !c.parentId);
  }, [collections]);

  const getChildren = (parentId: string) => {
    return collections.filter((c) => c.parentId === parentId);
  };

  const renderCollectionItem = (col: CollectionWithCount, depth = 0) => {
    const children = getChildren(col.id);
    const hasChildren = children.length > 0;
    const isExpanded = expandedIds.has(col.id);
    const isActive = activeCollectionId === col.id;
    const isEditing = editingColId === col.id;
    const isDragOver = dragOverColId === col.id;

    return (
      <div key={col.id} className="flex flex-col">
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              role="treeitem"
              tabIndex={0}
              aria-selected={isActive}
              aria-expanded={hasChildren ? isExpanded : undefined}
              aria-level={depth + 1}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectCollection(col.id);
                  onSelectTag(null);
                } else if (e.key === 'ArrowRight' && hasChildren && !isExpanded) {
                  e.preventDefault();
                  toggleExpand(col.id, e);
                } else if (e.key === 'ArrowLeft' && hasChildren && isExpanded) {
                  e.preventDefault();
                  toggleExpand(col.id, e);
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const rows = [
                    ...(e.currentTarget
                      .closest('[role="tree"]')
                      ?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []),
                  ];
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  rows[rows.indexOf(e.currentTarget) + step]?.focus();
                }
              }}
              draggable
              onDragStart={(e) => {
                setDraggedColId(col.id);
                e.dataTransfer.setData('text/plain', col.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (draggedColId && draggedColId !== col.id) {
                  setDragOverColId(col.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverColId === col.id) setDragOverColId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverColId(null);
                if (draggedColId && draggedColId !== col.id) {
                  onMoveCollection(draggedColId, col.id);
                  setDraggedColId(null);
                }
              }}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className={`group relative flex h-7 items-center justify-between pr-2 text-xs rounded-[var(--r-sm)] cursor-pointer select-none transition-colors duration-fast ${
                isActive
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              } ${isDragOver ? 'ring-2 ring-[var(--accent)]' : ''}`}
              onClick={() => {
                onSelectCollection(col.id);
                onSelectTag(null);
              }}
            >
              <div className="flex items-center gap-1.5 overflow-hidden flex-1">
                {hasChildren ? (
                  <button
                    type="button"
                    aria-label={
                      isExpanded
                        ? t('collectionsTree.collapse', { name: col.name })
                        : t('collectionsTree.expand', { name: col.name })
                    }
                    onClick={(e) => toggleExpand(col.id, e)}
                    className="-mx-1 h-6 w-6 shrink-0 rounded flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)]"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>
                ) : (
                  <span className="w-4 shrink-0" />
                )}

                {isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)] opacity-80" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] opacity-70" />
                )}

                {isEditing ? (
                  <form
                    onSubmit={(e) => handleRenameColSubmit(col.id, e)}
                    className="flex-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={editingColName}
                      onChange={(e) => setEditingColName(e.target.value)}
                      onBlur={() => setEditingColId(null)}
                      className="h-5 w-full rounded border border-[var(--border)] bg-[var(--bg-page)] px-1 text-xs text-[var(--text-primary)] outline-none"
                    />
                  </form>
                ) : (
                  <>
                    <span className="truncate">{col.name}</span>
                    <NoAiBadge entityType="collection" entityId={col.id} compact />
                  </>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums group-hover:hidden group-focus-within:hidden">
                  {Number(col.itemCount)}
                </span>

                {/* Hover Actions */}
                <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={(e) => handleStartCreateCol(col.id, e)}
                    className="h-6 w-6 rounded flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    title={t('collectionsTree.add_subcollection')}
                    aria-label={t('collectionsTree.add_a_subcollection_to', { name: col.name })}
                  >
                    <Plus className="h-3 w-3" />
                  </button>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t('collectionsTree.actions_for', { name: col.name })}
                        onClick={(e) => e.stopPropagation()}
                        className="h-6 w-6 rounded flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                      >
                        <MoreHorizontal className="h-3 w-3" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="p-1 w-56 text-xs">
                      {onCreateLiteratureReview && (
                        <DropdownMenuItem onSelect={() => onCreateLiteratureReview(col.id)}>
                          {t('collectionsTree.create_literature_review_table')}
                        </DropdownMenuItem>
                      )}
                      {onCreateCanvasFromCollection && (
                        <DropdownMenuItem
                          data-testid="collection-menu-canvas"
                          onSelect={() => onCreateCanvasFromCollection(col.id)}
                        >
                          {t('canvas.from_collection')}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onSelect={() => {
                          setEditingColId(col.id);
                          setEditingColName(col.name);
                        }}
                      >
                        {t('collectionsTree.rename')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onMoveCollection(col.id, null)}>
                        {t('collectionsTree.move_to_root')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          requestAskSources({ scopeType: 'collection', scopeId: col.id })
                        }
                      >
                        {t('chat.open_collection')}
                      </DropdownMenuItem>
                      <NoAiMenuItem
                        variant="dropdown"
                        workspaceId={requireActiveWorkspaceId()}
                        entityType="collection"
                        entityId={col.id}
                        name={col.name}
                      />
                      <DropdownMenuItem
                        onSelect={() => onDeleteCollection(col.id)}
                        className="text-[var(--danger)]"
                      >
                        {t('collectionsTree.delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-56 text-xs">
            {onCreateLiteratureReview && (
              <ContextMenuItem onSelect={() => onCreateLiteratureReview(col.id)}>
                {t('collectionsTree.create_literature_review_table')}
              </ContextMenuItem>
            )}
            {onCreateCanvasFromCollection && (
              <ContextMenuItem
                data-testid="collection-context-canvas"
                onSelect={() => onCreateCanvasFromCollection(col.id)}
              >
                {t('canvas.from_collection')}
              </ContextMenuItem>
            )}
            <ContextMenuItem
              onSelect={() => {
                setEditingColId(col.id);
                setEditingColName(col.name);
              }}
            >
              {t('collectionsTree.rename')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onMoveCollection(col.id, null)}>
              {t('collectionsTree.move_to_root')}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => requestAskSources({ scopeType: 'collection', scopeId: col.id })}
            >
              {t('chat.open_collection')}
            </ContextMenuItem>
            <NoAiMenuItem
              variant="context"
              workspaceId={requireActiveWorkspaceId()}
              entityType="collection"
              entityId={col.id}
              name={col.name}
            />
            <ContextMenuItem onSelect={() => onDeleteCollection(col.id)}>
              {t('collectionsTree.delete')}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        {/* Render child collections if expanded */}
        {hasChildren && isExpanded && (
          <div role="group" className="flex flex-col">
            {children.map((child) => renderCollectionItem(child, depth + 1))}
          </div>
        )}

        {/* Inline subcollection input */}
        {newColParentId === col.id && (
          <form
            onSubmit={handleCreateColSubmit}
            style={{ paddingLeft: `${24 + (depth + 1) * 14}px` }}
            className="flex items-center pr-2 py-0.5"
          >
            <input
              type="text"
              placeholder={t('collectionsTree.collection_name')}
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              onBlur={() => setNewColParentId(undefined)}
              className="h-5 w-full rounded border border-[var(--border)] bg-[var(--bg-page)] px-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </form>
        )}
      </div>
    );
  };

  return (
    <aside
      role="region"
      aria-label={t('collectionsTree.library_collections_and_tags_navigation')}
      className="flex h-full w-56 flex-col border-r border-[var(--border)] bg-[var(--bg-sidebar)] text-xs select-none"
    >
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-4">
        {/* Section 1: Standard Views */}
        <div className="flex flex-col gap-0.5">
          <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            {t('collectionsTree.library')}
          </span>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('all');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'all' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Library className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>{t('collectionsTree.all_items')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
              {totalAllCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('unfiled');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'unfiled' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Inbox className="h-3.5 w-3.5 opacity-70" />
              <span>{t('collectionsTree.unfiled')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
              {unfiledCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('trash');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'trash' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5 opacity-70" />
              <span>{t('collectionsTree.trash')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
              {trashCount}
            </span>
          </button>

          {onNavigateToDuplicates && (
            <button
              type="button"
              onClick={onNavigateToDuplicates}
              className="flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span className="flex items-center gap-2">
                <CopyCheck className="h-3.5 w-3.5 opacity-70" />
                <span>{t('collectionsTree.duplicate_items')}</span>
              </span>
            </button>
          )}
        </div>

        {/* Section 2: Smart Collections */}
        <div className="flex flex-col gap-0.5">
          <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            {t('collectionsTree.smart_searches')}
          </span>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('smart:reading');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'smart:reading' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Bookmark className="h-3.5 w-3.5 text-[var(--info)] opacity-80" />
              <span>{t('collectionsTree.reading_queue')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
              {readingQueueCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('smart:recent');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'smart:recent' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 text-[var(--warning)] opacity-80" />
              <span>{t('collectionsTree.recently_added')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
              {recentCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectCollection('smart:pdf');
              onSelectTag(null);
            }}
            className={`flex h-7 w-full shrink-0 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
              activeCollectionId === 'smart:pdf' && !activeTagId
                ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Paperclip className="h-3.5 w-3.5 text-[var(--success)] opacity-80" />
              <span>{t('collectionsTree.with_attachments')}</span>
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">{pdfCount}</span>
          </button>

          {/* User Saved Searches (Smart Collections) */}
          {savedSearches.map((s) => (
            <div
              key={s.id}
              data-pointer-shortcut
              onClick={() => {
                if (onSelectSavedSearch) {
                  onSelectSavedSearch(s);
                } else {
                  onSelectCollection(`saved:${s.id}`);
                }
                onSelectTag(null);
              }}
              className={`group flex h-7 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
                activeCollectionId === `saved:${s.id}` && !activeTagId
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                <Bookmark className="h-3.5 w-3.5 text-[var(--accent)] opacity-90 shrink-0" />
                <button type="button" className="truncate">
                  {s.name}
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {s.count !== undefined && s.count !== null && (
                  <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
                    {s.count}
                  </span>
                )}
                {onDeleteSavedSearch && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSavedSearch(s.id);
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded opacity-0 group-hover:opacity-100 hover:text-[var(--danger)]"
                    title={t('collectionsTree.delete_saved_search')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Section 3: Collections Tree */}
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              {t('collectionsTree.collections')}
            </span>
            <button
              type="button"
              onClick={(e) => handleStartCreateCol(null, e)}
              className="h-6 w-6 rounded flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              title={t('collectionsTree.add_collection')}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {rootCollections.length > 0 && (
            <div
              role="tree"
              aria-label={t('collectionsTree.collections')}
              className="flex flex-col gap-0.5"
            >
              {rootCollections.map((col) => renderCollectionItem(col, 0))}
            </div>
          )}

          {/* Root new collection form */}
          {newColParentId === null && (
            <form onSubmit={handleCreateColSubmit} className="flex items-center px-2 py-0.5">
              <input
                type="text"
                placeholder={t('collectionsTree.collection_name')}
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                onBlur={() => setNewColParentId(undefined)}
                className="h-6 w-full rounded border border-[var(--border)] bg-[var(--bg-page)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </form>
          )}

          {collections.length === 0 && newColParentId === undefined && (
            <div className="px-2 py-1 text-[11px] text-[var(--text-tertiary)] italic">
              {t('collectionsTree.no_collections_yet')}
            </div>
          )}
        </div>

        {/* Section 4: Tags */}
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              {t('collectionsTree.tags')}
            </span>
            <button
              type="button"
              onClick={() => setIsCreatingTag(true)}
              className="h-6 w-6 rounded flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              title={t('collectionsTree.add_tag')}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {isCreatingTag && (
            <form onSubmit={handleCreateTagSubmit} className="flex items-center px-2 py-0.5">
              <input
                type="text"
                placeholder={t('collectionsTree.tag_name')}
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onBlur={() => setIsCreatingTag(false)}
                className="h-6 w-full rounded border border-[var(--border)] bg-[var(--bg-page)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </form>
          )}

          {tags.map((tag) => {
            const isTagActive = activeTagId === tag.name;
            return (
              <div
                key={tag.id}
                data-pointer-shortcut
                onClick={() => onSelectTag(isTagActive ? null : tag.name)}
                className={`group flex h-6 items-center justify-between px-2 rounded-[var(--r-sm)] cursor-pointer transition-colors ${
                  isTagActive
                    ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="flex items-center gap-1.5 overflow-hidden">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: tag.color || '#3b82f6' }}
                  />
                  <button type="button" aria-pressed={isTagActive} className="truncate">
                    {tag.name}
                  </button>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[10px] text-[var(--text-tertiary)] tabular-nums group-hover:hidden group-focus-within:hidden">
                    {Number(tag.itemCount)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTag(tag.id);
                    }}
                    className="hidden group-hover:flex group-focus-within:flex h-6 w-6 rounded items-center justify-center hover:text-[var(--danger)] text-[var(--text-tertiary)]"
                    title={t('collectionsTree.delete_tag')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CollectionWithCount, TagWithCount } from '@notebarn/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@notebarn/ui';
import { Clock, Folder, FolderPlus, Tag as TagIcon, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import type { ReadingStatus } from './types';

interface BulkActionBarProps {
  selectedCount: number;
  totalFilteredCount: number;
  collections: CollectionWithCount[];
  tags: TagWithCount[];
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBulkStatus: (status: ReadingStatus) => void;
  onBulkAddCollection: (collectionId: string) => void;
  onBulkAddTag: (tagName: string) => void;
  onBulkDelete: () => void;
}

export function BulkActionBar({
  selectedCount,
  totalFilteredCount,
  collections,
  tags,
  onSelectAll,
  onClearSelection,
  onBulkStatus,
  onBulkAddCollection,
  onBulkAddTag,
  onBulkDelete,
}: BulkActionBarProps) {
  const [tagInputOpen, setTagInputOpen] = React.useState(false);
  const [newTagName, setNewTagName] = React.useState('');

  if (selectedCount === 0) return null;

  return (
    <div
      role="toolbar"
      aria-label={t('bulkActionBar.bulk_actions_toolbar')}
      className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-lg border border-border bg-surface-elevated/95 px-4 py-2.5 shadow-xl backdrop-blur-md animate-in fade-in-0 slide-in-from-bottom-2 duration-200"
    >
      <div className="flex items-center gap-2 border-r border-border pr-3">
        <span className="text-xs font-semibold text-text-primary">
          {t('library.selected', { count: selectedCount })}
        </span>
        {selectedCount < totalFilteredCount && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onSelectAll}
            className="h-6 text-[11px] text-accent hover:text-accent-hover px-1.5"
          >
            {t('bulkActionBar.select_all', { count: totalFilteredCount })}
          </Button>
        )}
      </div>

      {/* 1. Status Dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-text-primary">
            <Clock className="h-3.5 w-3.5 text-text-secondary" />
            {t('bulkActionBar.status')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-40">
          <DropdownMenuItem onClick={() => onBulkStatus('to_read')} className="gap-2 text-xs">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            {t('bulkActionBar.to_read')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onBulkStatus('reading')} className="gap-2 text-xs">
            <span className="h-2 w-2 rounded-full bg-blue-500" />
            {t('bulkActionBar.reading')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onBulkStatus('done')} className="gap-2 text-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {t('bulkActionBar.done')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 2. Collections Dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-text-primary">
            <FolderPlus className="h-3.5 w-3.5 text-text-secondary" />
            {t('bulkActionBar.add_to_collection')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-56 max-h-60 overflow-y-auto">
          {collections.length === 0 ? (
            <div className="p-2 text-center text-xs text-text-tertiary">
              {t('bulkActionBar.no_collections_yet')}
            </div>
          ) : (
            collections.map((col) => (
              <DropdownMenuItem
                key={col.id}
                onClick={() => onBulkAddCollection(col.id)}
                className="gap-2 text-xs"
              >
                <Folder className="h-3.5 w-3.5 text-text-tertiary shrink-0" />
                <span className="truncate">{col.name}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 3. Tags Dropdown */}
      <DropdownMenu open={tagInputOpen} onOpenChange={setTagInputOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-text-primary">
            <TagIcon className="h-3.5 w-3.5 text-text-secondary" />
            {t('bulkActionBar.add_tag')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-52 p-2">
          <div className="space-y-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newTagName.trim()) {
                  onBulkAddTag(newTagName.trim());
                  setNewTagName('');
                  setTagInputOpen(false);
                }
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder={t('bulkActionBar.new_tag')}
                className="flex-1 h-7 rounded border border-border bg-surface px-2 text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-accent"
              />
              <Button type="submit" size="sm" className="h-7 px-2 text-xs">
                {t('bulkActionBar.add')}
              </Button>
            </form>
            {tags.length > 0 && (
              <div className="max-h-40 overflow-y-auto pt-1 space-y-0.5">
                <span className="text-[10px] uppercase font-semibold text-text-tertiary px-1">
                  {t('bulkActionBar.existing_tags')}
                </span>
                {tags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => {
                      onBulkAddTag(tag.name);
                      setTagInputOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded px-2 py-1 text-xs text-left text-text-primary hover:bg-surface-hover"
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color || '#3b82f6' }}
                    />
                    <span className="truncate">{tag.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 4. Delete Action */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onBulkDelete}
        className="h-7 gap-1.5 text-xs text-[var(--danger)] hover:text-[var(--danger)] hover:bg-red-500/10"
      >
        <Trash2 className="h-3.5 w-3.5" />
        {t('bulkActionBar.delete')}
      </Button>

      {/* 5. Clear selection */}
      <IconButton
        icon={<X className="h-3.5 w-3.5" />}
        aria-label={t('bulkActionBar.clear_selection')}
        variant="ghost"
        size="sm"
        onClick={onClearSelection}
        className="ml-1 h-7 w-7 text-text-tertiary hover:text-text-primary"
      />
    </div>
  );
}

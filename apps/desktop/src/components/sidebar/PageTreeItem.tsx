// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { PAGE_DRAG_MIME, type Page, type PageDragPayload } from '@notebarn/core';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  cn,
  IconButton,
  SidebarItem,
} from '@notebarn/ui';
import {
  ExternalLink,
  FileText,
  FolderPlus,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { requestAddToCanvas } from '../../lib/canvasSources';
import { t } from '../../lib/i18n';
import { openContextMenu } from './openContextMenu';

interface PageTreeItemProps {
  page: Page;
  childrenPages: Page[];
  allPages: Page[];
  level: number;
  activePageId: string | null;
  expandedPages: Set<string>;
  onToggleExpand: (pageId: string) => void;
  onSelectPage: (page: Page) => void;
  onOpenInNewTab: (page: Page) => void;
  onCreateSubpage: (parentPageId: string) => void;
  onRenamePage: (pageId: string, newTitle: string) => void;
  onDeletePage: (page: Page) => void;
  onToggleFavorite: (page: Page) => void;
  onDropMove: (
    draggedId: string,
    targetId: string,
    dropPosition: 'above' | 'below' | 'inside',
  ) => void;
}

export function PageTreeItem({
  page,
  childrenPages,
  allPages,
  level,
  activePageId,
  expandedPages,
  onToggleExpand,
  onSelectPage,
  onOpenInNewTab,
  onCreateSubpage,
  onRenamePage,
  onDeletePage,
  onToggleFavorite,
  onDropMove,
}: PageTreeItemProps) {
  const [isRenaming, setIsRenaming] = React.useState(false);
  const [editTitle, setEditTitle] = React.useState(page.title);
  const [dragOverState, setDragOverState] = React.useState<'above' | 'below' | 'inside' | null>(
    null,
  );

  const isExpanded = expandedPages.has(page.id);
  const hasChildren = childrenPages.length > 0;
  const isActive = activePageId === page.id;

  const handleRenameSubmit = () => {
    setIsRenaming(false);
    const trimmed = editTitle.trim();
    if (trimmed && trimmed !== page.title) {
      onRenamePage(page.id, trimmed);
    } else {
      setEditTitle(page.title);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleRenameSubmit();
    } else if (e.key === 'Escape') {
      setEditTitle(page.title);
      setIsRenaming(false);
    }
  };

  // Drag and Drop handling
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData('application/notebarn-page-id', page.id);
    // The same drag can also be dropped on a canvas, which makes a card linked to this page.
    e.dataTransfer.setData(
      PAGE_DRAG_MIME,
      JSON.stringify({ id: page.id, title: page.title } satisfies PageDragPayload),
    );
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;

    if (relY < rect.height * 0.25) {
      setDragOverState('above');
    } else if (relY > rect.height * 0.75) {
      setDragOverState('below');
    } else {
      setDragOverState('inside');
    }
  };

  const handleDragLeave = () => {
    setDragOverState(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const draggedId = e.dataTransfer.getData('application/notebarn-page-id');
    const pos = dragOverState;
    setDragOverState(null);

    if (draggedId && draggedId !== page.id && pos) {
      onDropMove(draggedId, page.id, pos);
    }
  };

  const displayIcon = page.icon ? (
    <span className="text-xs">{page.icon}</span>
  ) : (
    <FileText className="h-3.5 w-3.5 text-text-tertiary" />
  );

  return (
    // This wrapper only carries drag and drop; the tree item inside it is the one that is read out.
    <div
      role="none"
      className={cn(
        'relative select-none',
        dragOverState === 'above' && 'border-t-2 border-accent',
        dragOverState === 'below' && 'border-b-2 border-accent',
        dragOverState === 'inside' && 'bg-accent/10 rounded',
      )}
      draggable={!isRenaming}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div>
            <SidebarItem
              level={level}
              icon={displayIcon}
              label={
                isRenaming ? (
                  <input
                    type="text"
                    className="w-full rounded bg-page px-1 py-0.5 text-xs text-text-primary border border-accent focus:outline-none"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onBlur={handleRenameSubmit}
                    onKeyDown={handleKeyDown}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  page.title || t('page.untitled')
                )
              }
              active={isActive}
              hasChildren={hasChildren}
              expanded={isExpanded}
              onToggleExpand={() => onToggleExpand(page.id)}
              onClick={() => onSelectPage(page)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setIsRenaming(true);
              }}
              actions={
                <span className="flex items-center gap-0.5">
                  <IconButton
                    icon={<FolderPlus className="h-3 w-3" />}
                    aria-label={t('sidebar.add_subpage')}
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateSubpage(page.id);
                    }}
                  />
                  <IconButton
                    icon={<MoreHorizontal className="h-3 w-3" />}
                    aria-label={t('page.more_actions')}
                    aria-haspopup="menu"
                    size="sm"
                    variant="ghost"
                    onClick={openContextMenu}
                    onKeyDown={(e) => {
                      // Enter and Space open this menu, not the page around it.
                      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
                    }}
                  />
                </span>
              }
            />
          </div>
        </ContextMenuTrigger>

        <ContextMenuContent className="w-48">
          <ContextMenuItem
            onClick={() => onOpenInNewTab(page)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{t('action.open_in_new_tab')}</span>
          </ContextMenuItem>

          <ContextMenuItem
            onClick={() =>
              requestAddToCanvas({
                kind: 'source',
                what: 'page',
                drop: { kind: 'page', payload: { id: page.id, title: page.title } },
              })
            }
            className="flex items-center gap-2 cursor-pointer"
            data-testid="page-add-to-canvas"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>{t('page.add_to_canvas')}</span>
          </ContextMenuItem>

          <ContextMenuItem
            onClick={() => onCreateSubpage(page.id)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t('sidebar.add_subpage')}</span>
          </ContextMenuItem>

          <ContextMenuItem
            onClick={() => onToggleFavorite(page)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Star className={`h-3.5 w-3.5 ${page.isFavorite ? 'fill-accent text-accent' : ''}`} />
            <span>{page.isFavorite ? t('page.unfavorite') : t('page.favorite')}</span>
          </ContextMenuItem>

          <ContextMenuItem
            onClick={() => setIsRenaming(true)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>{t('action.rename')}</span>
          </ContextMenuItem>

          <ContextMenuSeparator />

          <ContextMenuItem
            onClick={() => onDeletePage(page)}
            className="flex items-center gap-2 cursor-pointer text-danger focus:text-danger"
          >
            <Trash2 className="h-3.5 w-3.5 text-danger" />
            <span>{t('action.move_to_trash')}</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {/* Render nested children if expanded */}
      {isExpanded && hasChildren && (
        <div role="group">
          {childrenPages.map((child) => (
            <PageTreeItem
              key={child.id}
              page={child}
              childrenPages={allPages.filter((p) => p.parentPageId === child.id)}
              allPages={allPages}
              level={level + 1}
              activePageId={activePageId}
              expandedPages={expandedPages}
              onToggleExpand={onToggleExpand}
              onSelectPage={onSelectPage}
              onOpenInNewTab={onOpenInNewTab}
              onCreateSubpage={onCreateSubpage}
              onRenamePage={onRenamePage}
              onDeletePage={onDeletePage}
              onToggleFavorite={onToggleFavorite}
              onDropMove={onDropMove}
            />
          ))}
        </div>
      )}
    </div>
  );
}

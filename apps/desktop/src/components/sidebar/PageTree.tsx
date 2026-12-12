// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@notebarn/core';
import { IconButton } from '@notebarn/ui';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { PageTreeItem } from './PageTreeItem';

interface PageTreeProps {
  pages: Page[];
  activePageId: string | null;
  onSelectPage: (page: Page) => void;
  onOpenInNewTab: (page: Page) => void;
  onCreatePage: (parentPageId?: string | null) => void;
  onRenamePage: (pageId: string, newTitle: string) => void;
  onDeletePage: (page: Page) => void;
  onToggleFavorite: (page: Page) => void;
  onUpdatePageHierarchy: (pageId: string, parentPageId: string | null, position: number) => void;
}

const STORAGE_KEY_EXPANDED = 'notebarn_expanded_pages';

export function PageTree({
  pages,
  activePageId,
  onSelectPage,
  onOpenInNewTab,
  onCreatePage,
  onRenamePage,
  onDeletePage,
  onToggleFavorite,
  onUpdatePageHierarchy,
}: PageTreeProps) {
  const [isSectionOpen, setIsSectionOpen] = React.useState(true);

  // Expanded pages set stored in localStorage
  const [expandedPages, setExpandedPages] = React.useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_EXPANDED);
      if (saved) {
        return new Set(JSON.parse(saved));
      }
    } catch (e) {
      console.debug('Failed to load expanded pages state', e);
    }
    return new Set<string>();
  });

  const toggleExpand = React.useCallback((pageId: string) => {
    setExpandedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) {
        next.delete(pageId);
      } else {
        next.add(pageId);
      }
      try {
        localStorage.setItem(STORAGE_KEY_EXPANDED, JSON.stringify(Array.from(next)));
      } catch (e) {
        console.debug('Failed to save expanded pages state', e);
      }
      return next;
    });
  }, []);

  // Fractional indexing calculation on drag & drop
  const handleDropMove = React.useCallback(
    (draggedId: string, targetId: string, dropPosition: 'above' | 'below' | 'inside') => {
      const target = pages.find((p) => p.id === targetId);
      if (!target) return;

      if (dropPosition === 'inside') {
        // Nest inside target
        const siblings = pages
          .filter((p) => p.parentPageId === targetId)
          .sort((a, b) => a.position - b.position);
        const lastSibling = siblings[siblings.length - 1];
        const newPos = lastSibling ? lastSibling.position + 1.0 : 1.0;

        // Auto-expand target page so newly nested child is visible
        setExpandedPages((prev) => {
          const next = new Set(prev);
          next.add(targetId);
          try {
            localStorage.setItem(STORAGE_KEY_EXPANDED, JSON.stringify(Array.from(next)));
          } catch (e) {
            console.debug('Failed to save expanded pages state', e);
          }
          return next;
        });

        onUpdatePageHierarchy(draggedId, target.id, newPos);
        return;
      }

      // Reordering siblings (same parent as target)
      const siblings = pages
        .filter((p) => p.parentPageId === target.parentPageId && p.id !== draggedId)
        .sort((a, b) => a.position - b.position);

      const targetIdx = siblings.findIndex((p) => p.id === targetId);
      if (targetIdx === -1) return;

      let newPos = target.position;
      if (dropPosition === 'above') {
        const prevSibling = siblings[targetIdx - 1];
        if (prevSibling) {
          newPos = (prevSibling.position + target.position) / 2.0;
        } else {
          newPos = target.position - 1.0;
        }
      } else {
        // below
        const nextSibling = siblings[targetIdx + 1];
        if (nextSibling) {
          newPos = (target.position + nextSibling.position) / 2.0;
        } else {
          newPos = target.position + 1.0;
        }
      }

      onUpdatePageHierarchy(draggedId, target.parentPageId, newPos);
    },
    [pages, onUpdatePageHierarchy],
  );

  const rootPages = pages.filter((p) => !p.parentPageId).sort((a, b) => a.position - b.position);

  return (
    <div className="flex flex-col select-none px-2 py-1">
      {/* Section Header */}
      <div className="group flex h-7 items-center justify-between px-1 text-xs font-semibold text-text-tertiary">
        <button
          type="button"
          onClick={() => setIsSectionOpen((prev) => !prev)}
          className="flex items-center gap-1 hover:text-text-primary transition-colors focus-visible:outline-none"
        >
          {isSectionOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span>{t('sidebar.pages')}</span>
        </button>

        <IconButton
          icon={<Plus className="h-3.5 w-3.5" />}
          aria-label={t('sidebar.add_page')}
          data-tour="new-page"
          size="sm"
          variant="ghost"
          onClick={() => onCreatePage(null)}
          className="opacity-0 group-hover:opacity-100 transition-opacity"
        />
      </div>

      {/* Pages tree */}
      {isSectionOpen && (
        <div className="space-y-0.5 mt-0.5" role="tree" aria-label={t('pageTree.pages')}>
          {rootPages.map((page) => (
            <PageTreeItem
              key={page.id}
              page={page}
              childrenPages={pages.filter((p) => p.parentPageId === page.id)}
              allPages={pages}
              level={0}
              activePageId={activePageId}
              expandedPages={expandedPages}
              onToggleExpand={toggleExpand}
              onSelectPage={onSelectPage}
              onOpenInNewTab={onOpenInNewTab}
              onCreateSubpage={(parentId) => onCreatePage(parentId)}
              onRenamePage={onRenamePage}
              onDeletePage={onDeletePage}
              onToggleFavorite={onToggleFavorite}
              onDropMove={handleDropMove}
            />
          ))}

          {rootPages.length === 0 && (
            <div className="space-y-1.5 py-2 px-3 text-xs text-text-secondary">
              <p>{t('empty.no_pages_desc')}</p>
              <button
                type="button"
                onClick={() => onCreatePage(null)}
                className="flex items-center gap-1.5 font-medium text-accent hover:underline"
                data-testid="pages-empty-action"
              >
                <Plus className="h-3 w-3" />
                <span>{t('empty.create_first_page')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

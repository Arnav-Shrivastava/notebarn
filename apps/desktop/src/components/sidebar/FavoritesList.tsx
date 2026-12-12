// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@notebarn/core';
import { SidebarItem } from '@notebarn/ui';
import { ChevronDown, ChevronRight, Star } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface FavoritesListProps {
  pages: Page[];
  activePageId: string | null;
  onSelectPage: (page: Page) => void;
}

export function FavoritesList({ pages, activePageId, onSelectPage }: FavoritesListProps) {
  const [isOpen, setIsOpen] = React.useState(true);
  const favoritePages = pages.filter((p) => p.isFavorite && !p.deletedAt);

  if (favoritePages.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col select-none px-2 py-1">
      <div className="flex h-7 items-center justify-between px-1 text-xs font-semibold text-text-tertiary">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-1 hover:text-text-primary transition-colors focus-visible:outline-none"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span>{t('sidebar.favorites')}</span>
        </button>
      </div>

      {isOpen && (
        <div className="space-y-0.5 mt-0.5" role="tree" aria-label={t('favoritesList.favorites')}>
          {favoritePages.map((page) => (
            <SidebarItem
              key={page.id}
              icon={
                page.icon ? (
                  <span className="text-xs">{page.icon}</span>
                ) : (
                  <Star className="h-3.5 w-3.5 fill-accent text-accent" />
                )
              }
              label={page.title || t('page.untitled')}
              active={activePageId === page.id}
              onClick={() => onSelectPage(page)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page, SearchResultItem } from '@notebarn/core';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@notebarn/ui';
import {
  BookOpen,
  File,
  FileText,
  Highlighter,
  Search as SearchIcon,
  StickyNote,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { Snippet } from './Snippet';

export interface PaletteCommand {
  id: string;
  title: string;
  icon: React.ReactNode;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  pages: Page[];
  onSelectPage: (page: Page) => void;
  commands: PaletteCommand[];
  workspaceId?: string;
  onNavigateToResult?: (result: SearchResultItem) => void;
  onOpenFullSearch?: (query: string) => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  pages,
  onSelectPage,
  commands,
  workspaceId,
  onNavigateToResult,
  onOpenFullSearch,
}: CommandPaletteProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchResults, setSearchResults] = React.useState<SearchResultItem[]>([]);
  const [isSearching, setIsSearching] = React.useState(false);

  // Reset when opened/closed
  React.useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setSearchResults([]);
    }
  }, [isOpen]);

  // Live unified search across workspace
  React.useEffect(() => {
    if (!workspaceId || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    let isMounted = true;
    setIsSearching(true);

    const timer = setTimeout(async () => {
      try {
        const resp = await ipc.searchUnified({
          workspaceId,
          rawQuery: searchQuery.trim(),
          scopes: null,
          filters: null,
          limit: 8,
          offset: 0,
        });
        if (isMounted) {
          setSearchResults(resp.results);
        }
      } catch (err) {
        console.error('Palette search failed:', err);
      } finally {
        if (isMounted) setIsSearching(false);
      }
    }, 100);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [searchQuery, workspaceId]);

  const renderScopeIcon = (scope: string) => {
    switch (scope) {
      case 'library':
        return <BookOpen className="h-3.5 w-3.5 text-[var(--success)]" />;
      case 'pdf_text':
        return <FileText className="h-3.5 w-3.5 text-[var(--info)]" />;
      case 'highlight':
        return <Highlighter className="h-3.5 w-3.5 text-[var(--warning)]" />;
      case 'note':
        return <StickyNote className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />;
      case 'page':
        return <File className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />;
      default:
        return <FileText className="h-3.5 w-3.5 text-text-tertiary" />;
    }
  };

  return (
    <CommandDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <CommandInput
        placeholder={t('commandPalette.type_a_command_or_search_everything')}
        value={searchQuery}
        onValueChange={setSearchQuery}
      />
      <CommandList>
        <CommandEmpty>
          {isSearching ? t('commandPalette.searching') : t('palette.no_results')}
        </CommandEmpty>

        {/* Action: Open in Full Search Page */}
        {searchQuery.trim().length > 0 && onOpenFullSearch && (
          <CommandGroup heading={t('commandPalette.actions')}>
            <CommandItem
              value={`open-full-search-${searchQuery}`}
              onSelect={() => {
                onClose();
                onOpenFullSearch(searchQuery);
              }}
              className="flex items-center justify-between cursor-pointer text-accent font-medium"
            >
              <div className="flex items-center gap-2">
                <SearchIcon className="h-4 w-4 text-accent" />
                <span>{t('commandPalette.search_everything_for', { searchQuery })}</span>
              </div>
              <CommandShortcut>{t('commandPalette.shift_enter')}</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        )}

        {/* Live Unified Search Results */}
        {searchResults.length > 0 && (
          <>
            <CommandGroup heading={t('commandPalette.search_results')}>
              {searchResults.map((hit) => (
                <CommandItem
                  key={`${hit.entityType}-${hit.id}`}
                  value={`${hit.title} ${hit.snippet || ''} ${hit.id}`}
                  onSelect={() => {
                    onClose();
                    if (onNavigateToResult) {
                      onNavigateToResult(hit);
                    }
                  }}
                  className="flex items-center justify-between gap-2 cursor-pointer py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-sidebar border border-border">
                      {renderScopeIcon(hit.entityType)}
                    </span>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-text-primary truncate">{hit.title}</span>
                        {hit.pageNumber !== null && hit.pageNumber !== undefined && (
                          <span className="rounded bg-sidebar px-1 py-0.2 text-[9px] font-mono text-text-tertiary border border-border shrink-0">
                            {t('commandPalette.p', { pageNumber: hit.pageNumber })}
                          </span>
                        )}
                      </div>
                      {hit.snippet ? (
                        <span className="text-xs text-text-tertiary truncate [&>b]:font-semibold [&>b]:text-accent">
                          <Snippet text={hit.snippet} />
                        </span>
                      ) : hit.subtitle ? (
                        <span className="text-xs text-text-tertiary truncate">{hit.subtitle}</span>
                      ) : null}
                    </div>
                  </div>
                  <span className="text-[10px] uppercase text-text-tertiary font-mono shrink-0">
                    {hit.entityType.replace('_', ' ')}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* Commands Group */}
        <CommandGroup heading={t('palette.commands_group')}>
          {commands.map((cmd) => (
            <CommandItem
              key={cmd.id}
              value={cmd.title}
              onSelect={() => {
                onClose();
                cmd.run();
              }}
              className="flex items-center gap-2 cursor-pointer"
            >
              <span className="flex h-4 w-4 items-center justify-center text-text-tertiary">
                {cmd.icon}
              </span>
              <span>{cmd.title}</span>
              {cmd.shortcut && <CommandShortcut>{cmd.shortcut}</CommandShortcut>}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        {/* Pages Group */}
        {pages.length > 0 && (
          <CommandGroup heading={t('palette.pages_group')}>
            {pages.map((page) => (
              <CommandItem
                key={page.id}
                value={`${page.title || t('page.untitled')} ${page.id}`}
                onSelect={() => {
                  onClose();
                  onSelectPage(page);
                }}
                className="flex items-center gap-2 cursor-pointer"
              >
                <span className="flex h-4 w-4 items-center justify-center text-text-tertiary">
                  {page.icon ? (
                    <span className="text-xs">{page.icon}</span>
                  ) : (
                    <FileText className="h-3.5 w-3.5" />
                  )}
                </span>
                <span className="truncate">{page.title || t('page.untitled')}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}

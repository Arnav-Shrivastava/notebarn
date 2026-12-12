// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CollectionWithCount,
  CreateSavedSearchInput,
  RecentSearch,
  SavedSearch,
  SearchFilters,
  SearchResultItem,
  SearchScope,
  TagWithCount,
  Workspace,
} from '@notebarn/core';
import { Button, EmptyState, Skeleton, useToast } from '@notebarn/ui';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookmarkPlus,
  BookOpen,
  Clock,
  CornerDownLeft,
  File,
  FileText,
  Highlighter,
  Info,
  Search as SearchIcon,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { pressable } from '../../lib/pressable';
import { Snippet } from '../palette/Snippet';

interface SearchViewProps {
  activeWorkspace: Workspace | null;
  collections: CollectionWithCount[];
  tags: TagWithCount[];
  initialQuery?: string;
  onNavigateToResult: (result: SearchResultItem) => void;
  onOpenPalette?: () => void;
}

const ALL_SCOPES: { id: SearchScope; label: string; icon: React.ReactNode }[] = [
  { id: 'library', label: t('searchView.library'), icon: <BookOpen className="h-3.5 w-3.5" /> },
  { id: 'pdf_text', label: t('searchView.pdf_text'), icon: <FileText className="h-3.5 w-3.5" /> },
  {
    id: 'highlight',
    label: t('searchView.highlights'),
    icon: <Highlighter className="h-3.5 w-3.5" />,
  },
  { id: 'note', label: t('searchView.notes'), icon: <StickyNote className="h-3.5 w-3.5" /> },
  { id: 'page', label: t('searchView.pages'), icon: <File className="h-3.5 w-3.5" /> },
];

export function SearchView({
  activeWorkspace,
  collections,
  tags,
  initialQuery = '',
  onNavigateToResult,
}: SearchViewProps) {
  const { toast } = useToast();
  const [query, setQuery] = React.useState(initialQuery);
  const [activeScopes, setActiveScopes] = React.useState<SearchScope[]>([
    'library',
    'pdf_text',
    'highlight',
    'note',
    'page',
  ]);

  // Filters
  const [filters, setFilters] = React.useState<SearchFilters>({
    collectionId: null,
    tag: null,
    yearMin: null,
    yearMax: null,
    author: null,
    itemType: null,
    status: null,
  });

  const [results, setResults] = React.useState<SearchResultItem[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [latencyMs, setLatencyMs] = React.useState<number | null>(null);
  const [isSearching, setIsSearching] = React.useState(false);
  const [selectedIndex, setSelectedIndex] = React.useState<number>(0);

  // Saved Searches & Recent Searches
  const [savedSearches, setSavedSearches] = React.useState<SavedSearch[]>([]);
  const [recentSearches, setRecentSearches] = React.useState<RecentSearch[]>([]);
  const [showSaveDialog, setShowSaveDialog] = React.useState(false);
  const [saveName, setSaveName] = React.useState('');
  const [showHelp, setShowHelp] = React.useState(false);

  const resultsContainerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Search is somewhere to type: the keyboard starts in its box.
  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Load saved & recent searches
  const loadSavedAndRecent = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const [saved, recent] = await Promise.all([
        ipc.listSavedSearches(activeWorkspace.id),
        ipc.listRecentSearches(activeWorkspace.id, 10),
      ]);
      setSavedSearches(saved);
      setRecentSearches(recent);
    } catch (err) {
      console.error('Failed to load saved/recent searches:', err);
    }
  }, [activeWorkspace]);

  React.useEffect(() => {
    loadSavedAndRecent();
  }, [loadSavedAndRecent]);

  // Execute search
  const executeSearch = React.useCallback(
    async (searchQuery: string, scopes: SearchScope[], currentFilters: SearchFilters) => {
      if (!activeWorkspace) return;
      setIsSearching(true);
      try {
        const resp = await ipc.searchUnified({
          workspaceId: activeWorkspace.id,
          rawQuery: searchQuery,
          scopes,
          filters: currentFilters,
          limit: 100,
          offset: 0,
        });
        setResults(resp.results);
        setTotalCount(resp.totalCount);
        setLatencyMs(resp.executionTimeMs);
        setSelectedIndex(0);

        if (searchQuery.trim().length > 1) {
          ipc
            .recordRecentSearch(activeWorkspace.id, searchQuery, scopes, currentFilters)
            .then(() => loadSavedAndRecent())
            .catch(console.error);
        }
      } catch (err) {
        console.error('Search failed:', err);
        toast({
          title: t('searchView.search_error'),
          description: String(err),
          variant: 'danger',
        });
      } finally {
        setIsSearching(false);
      }
    },
    [activeWorkspace, loadSavedAndRecent, toast],
  );

  // Debounced search when query, scopes, or filters change
  React.useEffect(() => {
    const handler = setTimeout(() => {
      executeSearch(query, activeScopes, filters);
    }, 120);
    return () => clearTimeout(handler);
  }, [query, activeScopes, filters, executeSearch]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
    } else if (e.key === 'Enter') {
      if (results[selectedIndex]) {
        e.preventDefault();
        onNavigateToResult(results[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      inputRef.current?.blur();
    }
  };

  // Scroll active item into view
  React.useEffect(() => {
    if (resultsContainerRef.current) {
      const activeEl = resultsContainerRef.current.querySelector(
        `[data-result-index="${selectedIndex}"]`,
      );
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  // Scope toggle
  const toggleScope = (scope: SearchScope) => {
    setActiveScopes((prev) => {
      // If currently all scopes are active, clicking one scope isolates it
      if (prev.length === ALL_SCOPES.length) {
        return [scope];
      }
      if (prev.includes(scope)) {
        if (prev.length === 1) return ALL_SCOPES.map((s) => s.id); // Reset to all
        return prev.filter((s) => s !== scope);
      } else {
        const next = [...prev, scope];
        if (next.length === ALL_SCOPES.length) return ALL_SCOPES.map((s) => s.id);
        return next;
      }
    });
  };

  const selectAllScopes = () => {
    setActiveScopes(['library', 'pdf_text', 'highlight', 'note', 'page']);
  };

  // Save search
  const handleSaveSearch = async () => {
    if (!activeWorkspace || !query.trim() || !saveName.trim()) return;
    try {
      const input: CreateSavedSearchInput = {
        workspaceId: activeWorkspace.id,
        name: saveName.trim(),
        query: query.trim(),
        scopes: activeScopes,
        filters,
      };
      await ipc.createSavedSearch(input);
      setSaveName('');
      setShowSaveDialog(false);
      await loadSavedAndRecent();
      toast({
        title: t('searchView.saved_search_created'),
        description: t('searchView.saved_as_a_smart_collection', { name: input.name }),
      });
    } catch (err) {
      console.error('Failed to create saved search:', err);
      toast({
        title: t('searchView.error_saving_search'),
        description: String(err),
        variant: 'danger',
      });
    }
  };

  // Delete saved search
  const handleDeleteSavedSearch = async (id: string, name: string) => {
    if (!activeWorkspace) return;
    try {
      await ipc.deleteSavedSearch(activeWorkspace.id, id);
      await loadSavedAndRecent();
      toast({
        title: t('searchView.saved_search_removed'),
        description: t('searchView.removed', { name }),
      });
    } catch (err) {
      console.error('Failed to delete saved search:', err);
    }
  };

  const renderScopeIcon = (scope: SearchScope) => {
    switch (scope) {
      case 'library':
        return <BookOpen className="h-4 w-4 text-[var(--success)]" />;
      case 'pdf_text':
        return <FileText className="h-4 w-4 text-[var(--info)]" />;
      case 'highlight':
        return <Highlighter className="h-4 w-4 text-[var(--warning)]" />;
      case 'note':
        return <StickyNote className="h-4 w-4 text-purple-600 dark:text-purple-400" />;
      case 'page':
        return <File className="h-4 w-4 text-rose-600 dark:text-rose-400" />;
    }
  };

  const getScopeBadge = (scope: SearchScope) => {
    switch (scope) {
      case 'library':
        return t('searchView.library_item');
      case 'pdf_text':
        return 'PDF Match';
      case 'highlight':
        return t('searchView.highlight');
      case 'note':
        return t('searchView.note');
      case 'page':
        return t('searchView.page');
    }
  };

  return (
    <div
      className="flex h-full w-full flex-col bg-background text-text-primary overflow-hidden"
      onKeyDown={handleKeyDown}
    >
      {/* Top Search Header */}
      <div className="flex flex-col border-b border-border bg-sidebar/30 p-4 gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SearchIcon className="h-5 w-5 text-accent" />
            <h1 className="text-base font-semibold text-text-primary">
              {t('searchView.unified_search')}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHelp((prev) => !prev)}
              className="flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary transition-colors px-2 py-1 rounded hover:bg-hover"
              title={t('searchView.search_operator_cheat_sheet')}
            >
              <Info className="h-3.5 w-3.5" />
              <span>{t('searchView.operator_syntax')}</span>
            </button>

            {query.trim().length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSaveName(query);
                  setShowSaveDialog(true);
                }}
                className="flex items-center gap-1.5 text-xs h-7"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>{t('searchView.save_search')}</span>
              </Button>
            )}
          </div>
        </div>

        {/* Main Search Bar */}
        <div className="relative flex items-center">
          <SearchIcon className="absolute left-3.5 h-4 w-4 text-text-tertiary pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchView.search_across_references_pdf_text_highli')}
            className="w-full rounded-md border border-border bg-background py-2.5 pl-10 pr-24 text-sm text-text-primary placeholder:text-text-tertiary shadow-xs focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <div className="absolute right-3 flex items-center gap-2">
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label={t('searchView.clear_the_search')}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-tertiary hover:bg-hover hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border bg-sidebar px-1.5 py-0.5 text-[10px] font-mono text-text-tertiary">
              ↵ Enter
            </kbd>
          </div>
        </div>

        {/* Scopes & Filters Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {/* Scope pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-text-tertiary mr-1">
              {t('searchView.scope')}
            </span>
            <button
              type="button"
              onClick={selectAllScopes}
              className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                activeScopes.length === 5
                  ? 'bg-accent/15 text-accent border border-accent/30 font-semibold'
                  : 'bg-sidebar hover:bg-hover text-text-secondary border border-border'
              }`}
            >
              {t('searchView.all')}
            </button>
            {ALL_SCOPES.map((sc) => {
              const active = activeScopes.includes(sc.id);
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => toggleScope(sc.id)}
                  className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-accent/15 text-accent border border-accent/30 font-semibold'
                      : 'bg-sidebar hover:bg-hover text-text-secondary border border-border'
                  }`}
                >
                  {sc.icon}
                  <span>{sc.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick Filters */}
          <div className="flex items-center gap-2">
            {/* Collection Filter */}
            <select
              value={filters.collectionId || ''}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  collectionId: e.target.value || null,
                }))
              }
              aria-label={t('searchView.filter_by_collection')}
              className="rounded border border-border bg-sidebar px-2 py-1 text-xs text-text-secondary focus:border-accent focus:outline-none"
            >
              <option value="">{t('searchView.all_collections')}</option>
              {collections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>

            {/* Tag Filter */}
            <select
              value={filters.tag || ''}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  tag: e.target.value || null,
                }))
              }
              aria-label={t('searchView.filter_by_tag')}
              className="rounded border border-border bg-sidebar px-2 py-1 text-xs text-text-secondary focus:border-accent focus:outline-none"
            >
              <option value="">{t('searchView.all_tags')}</option>
              {tags.map((t) => (
                <option key={t.id} value={t.name}>
                  #{t.name}
                </option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={filters.status || ''}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  status: e.target.value || null,
                }))
              }
              aria-label={t('searchView.filter_by_status')}
              className="rounded border border-border bg-sidebar px-2 py-1 text-xs text-text-secondary focus:border-accent focus:outline-none"
            >
              <option value="">{t('searchView.all_statuses')}</option>
              <option value="to_read">{t('searchView.to_read')}</option>
              <option value="reading">{t('searchView.reading')}</option>
              <option value="read">{t('searchView.read')}</option>
            </select>

            {/* Clear filters if active */}
            {(filters.collectionId || filters.tag || filters.status) && (
              <button
                type="button"
                onClick={() =>
                  setFilters({
                    collectionId: null,
                    tag: null,
                    yearMin: null,
                    yearMax: null,
                    author: null,
                    itemType: null,
                    status: null,
                  })
                }
                className="text-[11px] text-text-tertiary hover:text-text-primary px-1.5 py-0.5 rounded hover:bg-hover"
              >
                {t('searchView.clear')}
              </button>
            )}
          </div>
        </div>

        {/* Operator syntax cheatsheet drawer */}
        {showHelp && (
          <div className="rounded-md border border-border bg-sidebar/50 p-3 text-xs space-y-1.5">
            <div className="font-semibold text-text-primary">
              {t('searchView.supported_search_operators')}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 font-mono text-[11px] text-text-secondary">
              <div>
                <span className="text-accent font-semibold">author:Fowler</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.matches_creator')}
                </span>
              </div>
              <div>
                <span className="text-accent font-semibold">year:2020..2024</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.year_range')}
                </span>
              </div>
              <div>
                <span className="text-accent font-semibold">tag:quantum</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.tagged_item')}
                </span>
              </div>
              <div>
                <span className="text-accent font-semibold">{t('searchView.lattice_surgery')}</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.exact_phrase')}
                </span>
              </div>
              <div>
                <span className="text-accent font-semibold">{t('searchView.depolarizing')}</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.exclude_term')}
                </span>
              </div>
              <div>
                <span className="text-accent font-semibold">scope:pdf</span>
                <span className="text-text-tertiary ml-1.5 font-sans">
                  {t('searchView.pdf_library_etc')}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Content: Left saved/recent panel & Right search results */}
      <div className="flex-1 flex overflow-hidden">
        {/* Saved & Recent Searches Side Drawer */}
        <aside
          role="region"
          aria-label={t('searchView.saved_and_recent_searches_sidebar')}
          className="w-64 border-r border-border bg-sidebar/20 p-3 overflow-y-auto hidden md:flex flex-col gap-4 text-xs"
        >
          {/* Saved Searches (Smart Collections) */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-text-tertiary px-1">
              <span>{t('searchView.saved_searches')}</span>
              <span className="text-[10px] text-text-tertiary">{savedSearches.length}</span>
            </div>

            {savedSearches.length === 0 ? (
              <p className="text-[11px] text-text-tertiary px-1 py-1 italic">
                {t('searchView.save_searches_to_create_smart_collection')}
              </p>
            ) : (
              savedSearches.map((s) => (
                <div
                  key={s.id}
                  data-pointer-shortcut
                  className="group flex items-center justify-between px-2 py-1.5 rounded hover:bg-hover cursor-pointer text-text-secondary hover:text-text-primary transition-colors"
                  onClick={() => {
                    setQuery(s.query);
                    setActiveScopes(s.scopes);
                    setFilters(s.filters);
                  }}
                >
                  <div className="flex items-center gap-2 truncate">
                    <Bookmark className="h-3.5 w-3.5 text-accent shrink-0" />
                    <button type="button" className="min-h-6 truncate font-medium">
                      {s.name}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {s.count !== undefined && s.count !== null && (
                      <span className="text-[10px] text-text-tertiary font-mono tabular-nums">
                        {s.count}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSavedSearch(s.id, s.name);
                      }}
                      aria-label={t('searchView.delete_the_saved_search', { name: s.name })}
                      className="flex h-6 w-6 items-center justify-center rounded text-text-tertiary opacity-0 group-hover:opacity-100 hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Recent Searches */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-text-tertiary px-1">
              <span>{t('searchView.recent_searches')}</span>
              {recentSearches.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (activeWorkspace) {
                      ipc.clearRecentSearches(activeWorkspace.id).then(() => setRecentSearches([]));
                    }
                  }}
                  className="text-[10px] text-text-tertiary hover:text-text-primary"
                >
                  {t('searchView.clear')}
                </button>
              )}
            </div>

            {recentSearches.length === 0 ? (
              <p className="text-[11px] text-text-tertiary px-1 py-1 italic">
                {t('searchView.recent_searches_will_appear_here')}
              </p>
            ) : (
              recentSearches.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="flex w-full items-center gap-2 text-left px-2 py-1.5 rounded hover:bg-hover cursor-pointer text-text-secondary hover:text-text-primary transition-colors truncate"
                  onClick={() => {
                    setQuery(r.query);
                    setActiveScopes(r.scopes);
                    setFilters(r.filters);
                  }}
                >
                  <Clock className="h-3 w-3 text-text-tertiary shrink-0" />
                  <span className="truncate font-mono text-[11px]">{r.query}</span>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Results List */}
        <main
          aria-label={t('searchView.search_results_content')}
          ref={resultsContainerRef}
          className="flex-1 flex flex-col overflow-y-auto p-4"
        >
          {/* Status bar */}
          <div className="flex items-center justify-between pb-3 text-xs text-text-tertiary border-b border-border mb-3">
            <div className="flex items-center gap-2">
              <span>
                {isSearching ? (
                  t('searchView.searching')
                ) : (
                  <>
                    <strong className="text-text-primary font-semibold">{totalCount}</strong>{' '}
                    {t('searchView.results_found')}
                  </>
                )}
              </span>
              {latencyMs !== null && !isSearching && (
                <span className="text-[11px] font-mono text-[var(--success)] bg-emerald-500/10 px-1.5 py-0.5 rounded">
                  {latencyMs < 1 ? '< 1' : latencyMs.toFixed(1)} {t('searchView.ms')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1">
                <ArrowUp className="h-3 w-3" />
                <ArrowDown className="h-3 w-3" />
                <span>{t('searchView.navigate')}</span>
              </span>
              <span className="flex items-center gap-1">
                <CornerDownLeft className="h-3 w-3" />
                <span>{t('searchView.open_exact_location')}</span>
              </span>
            </div>
          </div>

          {/* Loading state */}
          {isSearching && results.length === 0 && (
            <div className="space-y-3 pt-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}

          {/* Empty State */}
          {!isSearching && results.length === 0 && (
            <EmptyState
              icon={<SearchIcon className="h-10 w-10 text-text-tertiary" />}
              title={
                query
                  ? t('searchView.no_results_found')
                  : t('searchView.type_to_search_across_everything')
              }
              description={
                query
                  ? t('searchView.try_broadening_your_query_removing_quote')
                  : t('searchView.search_titles_authors_pdf_text_highlight')
              }
            />
          )}

          {/* Results List */}
          <div className="space-y-1.5">
            {results.map((item, idx) => {
              const isSelected = selectedIndex === idx;
              return (
                <div
                  key={`${item.entityType}-${item.id}`}
                  data-result-index={idx}
                  {...pressable(() => onNavigateToResult(item))}
                  className={`group flex items-start gap-3 rounded-md border p-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-accent bg-accent/5 ring-1 ring-accent'
                      : 'border-border bg-background hover:bg-hover/60 hover:border-border'
                  }`}
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-sidebar">
                    {renderScopeIcon(item.entityType)}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-sm font-medium text-text-primary truncate">
                          {item.title}
                        </span>
                        {item.pageNumber !== null && item.pageNumber !== undefined && (
                          <span className="rounded bg-sidebar px-1.5 py-0.5 text-[10px] font-mono text-text-tertiary border border-border shrink-0">
                            {t('searchView.p', { pageNumber: item.pageNumber })}
                          </span>
                        )}
                      </div>

                      <span className="text-[10px] uppercase font-semibold tracking-wider text-text-tertiary shrink-0">
                        {getScopeBadge(item.entityType)}
                      </span>
                      <span
                        className="text-[10px] font-medium text-text-secondary shrink-0 border border-border rounded px-1"
                        data-testid="search-matched-by"
                      >
                        {t(`search.matched_${item.matchedBy}`)}
                      </span>
                    </div>

                    {item.subtitle && (
                      <p className="text-xs text-text-tertiary truncate">{item.subtitle}</p>
                    )}

                    {item.snippet && (
                      <div className="text-xs text-text-secondary leading-relaxed font-sans line-clamp-2 [&>b]:font-bold [&>b]:text-accent">
                        <Snippet text={item.snippet} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>

      {/* Save Search Modal */}
      {showSaveDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-lg border border-border bg-background p-4 shadow-xl space-y-3">
            <h3 className="text-sm font-semibold text-text-primary">
              {t('searchView.save_search')}
            </h3>
            <p className="text-xs text-text-tertiary">
              {t('searchView.save_this_search_as_a_smart')}
            </p>
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder={t('searchView.collection_name')}
              className="w-full rounded border border-border bg-sidebar p-2 text-xs text-text-primary focus:border-accent focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button size="sm" variant="secondary" onClick={() => setShowSaveDialog(false)}>
                {t('searchView.cancel')}
              </Button>
              <Button size="sm" onClick={handleSaveSearch} disabled={!saveName.trim()}>
                {t('searchView.save')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

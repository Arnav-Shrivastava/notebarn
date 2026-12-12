// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { LibraryHighlightItem, Page } from '@notebarn/core';
import { EmptyState, useToast } from '@notebarn/ui';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  BookmarkPlus,
  BookOpen,
  Copy,
  ExternalLink,
  FileText,
  FilterX,
  Highlighter,
  LayoutGrid,
  Link as LinkIcon,
  List,
  Search,
  X,
} from 'lucide-react';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { ANNOTATION_COLORS, type AnnotationColor } from '../reader/types';

interface HighlightsViewProps {
  onOpenPdf?: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
  onOpenItem?: (referenceId: string) => void;
}

export function HighlightsView({ onOpenPdf, onOpenItem }: HighlightsViewProps) {
  const { toast } = useToast();
  const [highlights, setHighlights] = React.useState<LibraryHighlightItem[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [pages, setPages] = React.useState<Page[]>([]);

  // Filters
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedReferenceId, setSelectedReferenceId] = React.useState<string | 'all'>('all');
  const [selectedColor, setSelectedColor] = React.useState<AnnotationColor | 'all'>('all');
  const [selectedTag, setSelectedTag] = React.useState<string | 'all'>('all');
  const [viewMode, setViewMode] = React.useState<'table' | 'cards'>('cards');
  const [sendToNoteId, setSendToNoteId] = React.useState<string | null>(null);

  // Load highlights & pages
  const loadData = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const [allAnns, allPages] = await Promise.all([
        ipc.listAllAnnotations(),
        ipc.listPages(requireActiveWorkspaceId()).catch(() => []),
      ]);
      setHighlights(allAnns);
      setPages(allPages);
    } catch (err) {
      console.error('Failed to load highlights:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  // Unique reference options
  const referenceOptions = React.useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const h of highlights) {
      if (h.referenceId) {
        const existing = map.get(h.referenceId);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(h.referenceId, {
            id: h.referenceId,
            title: h.referenceTitle || t('highlightsView.untitled_paper'),
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [highlights]);

  // Unique tag options
  const tagOptions = React.useMemo(() => {
    const set = new Set<string>();
    for (const h of highlights) {
      if (h.tags) {
        for (const t of h.tags.split(',')) {
          if (t.trim()) set.add(t.trim());
        }
      }
    }
    return Array.from(set).sort();
  }, [highlights]);

  // Filtered highlights
  const filteredHighlights = React.useMemo(() => {
    return highlights.filter((h) => {
      if (selectedReferenceId !== 'all' && h.referenceId !== selectedReferenceId) {
        return false;
      }
      if (selectedColor !== 'all' && h.color !== selectedColor) {
        return false;
      }
      if (selectedTag !== 'all') {
        if (!h.tags) return false;
        const tagList = h.tags.split(',').map((t) => t.trim());
        if (!tagList.includes(selectedTag)) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const textMatch = h.text?.toLowerCase().includes(q);
        const commentMatch = h.comment?.toLowerCase().includes(q);
        const titleMatch = h.referenceTitle?.toLowerCase().includes(q);
        const citeMatch = h.citationKey?.toLowerCase().includes(q);
        if (!textMatch && !commentMatch && !titleMatch && !citeMatch) return false;
      }
      return true;
    });
  }, [highlights, selectedReferenceId, selectedColor, selectedTag, searchQuery]);

  // Virtualizer for smooth 10,000+ highlights handling
  const parentRef = React.useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: filteredHighlights.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (viewMode === 'cards' ? 120 : 54),
    overscan: 12,
  });

  const handleCopyQuote = (h: LibraryHighlightItem) => {
    if (h.text) {
      navigator.clipboard.writeText(h.text);
      toast({
        title: t('highlightsView.quote_copied'),
        description: t('highlightsView.highlighted_quote_copied_to_clipboard'),
      });
    }
  };

  const handleCopyDeepLink = (h: LibraryHighlightItem) => {
    const targetId = h.referenceId || h.attachmentId;
    const deepLink = `notebarn://item/${targetId}?page=${h.pageNumber}&annotation=${h.annotationId}`;
    navigator.clipboard.writeText(deepLink);
    toast({ title: t('highlightsView.deep_link_copied'), description: deepLink });
  };

  const handleCreateCard = async (h: LibraryHighlightItem) => {
    try {
      await ipc.createCard({
        workspaceId: h.workspaceId,
        referenceId: h.referenceId,
        attachmentId: h.attachmentId,
        pageId: null,
        annotationId: h.annotationId,
        pageNumber: h.pageNumber,
        quote: h.text || t('highlightsView.annotation'),
        comment: h.comment,
        color: h.color,
        citationChip: h.citationKey ? `@${h.citationKey}` : null,
        tags: h.tags,
      });
      toast({
        title: t('highlightsView.card_created'),
        description: t('highlightsView.highlight_added_to_cards_database_with', {
          pageNumber: h.pageNumber,
        }),
      });
      loadData();
    } catch (err) {
      toast({
        title: t('highlightsView.failed_to_create_card'),
        description: err instanceof Error ? err.message : t('highlightsView.error_saving_card'),
        variant: 'danger',
      });
    }
  };

  const handleSendToItemNote = async (h: LibraryHighlightItem) => {
    if (!h.referenceId) return;
    try {
      const citeChip = h.citationKey ? `[@${h.citationKey}]` : '';
      const deepLink = `notebarn://item/${h.referenceId}?page=${h.pageNumber}&annotation=${h.annotationId}`;
      const content = `> "${h.text || ''}"\n\n[p. ${h.pageNumber}](${deepLink}) ${citeChip}${h.comment ? `\n\n${h.comment}` : ''}`;
      await ipc.addNote({
        workspaceId: h.workspaceId,
        referenceId: h.referenceId,
        title: t('highlightsView.quote_p', { pageNumber: h.pageNumber }),
        content,
      });
      setSendToNoteId(null);
      toast({
        title: t('highlightsView.sent_to_note'),
        description: t('highlightsView.quote_added_to_item_note'),
      });
    } catch (err) {
      toast({
        title: t('highlightsView.failed_to_add_note'),
        description: err instanceof Error ? err.message : t('highlightsView.error_adding_note'),
        variant: 'danger',
      });
    }
  };

  const handleSendToPage = async (h: LibraryHighlightItem, pageId: string, pageTitle: string) => {
    try {
      await ipc.createCard({
        workspaceId: h.workspaceId,
        referenceId: h.referenceId,
        attachmentId: h.attachmentId,
        pageId,
        annotationId: h.annotationId,
        pageNumber: h.pageNumber,
        quote: h.text || t('highlightsView.annotation'),
        comment: h.comment,
        color: h.color,
        citationChip: h.citationKey ? `@${h.citationKey}` : null,
        tags: h.tags,
      });
      setSendToNoteId(null);
      toast({
        title: t('highlightsView.sent_to_page'),
        description: t('highlightsView.quote_card_added_to', { pageTitle }),
      });
    } catch (err) {
      toast({
        title: t('highlightsView.failed_to_send_to_page'),
        description:
          err instanceof Error ? err.message : t('highlightsView.error_saving_quote_card'),
        variant: 'danger',
      });
    }
  };

  const hasActiveFilters =
    selectedReferenceId !== 'all' ||
    selectedColor !== 'all' ||
    selectedTag !== 'all' ||
    searchQuery.trim().length > 0;

  const handleClearFilters = () => {
    setSelectedReferenceId('all');
    setSelectedColor('all');
    setSelectedTag('all');
    setSearchQuery('');
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-border px-6 py-3.5 bg-surface/40">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent">
            <Highlighter className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-text">
                {t('highlightsView.highlights')}
              </h1>
              <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-text-tertiary border border-border">
                {filteredHighlights.length}
              </span>
            </div>
            <p className="text-[11px] text-text-tertiary">
              {t('highlightsView.built_in_database_view_of_all')}
            </p>
          </div>
        </div>

        {/* View mode toggle */}
        <div className="flex items-center gap-1 rounded border border-border bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
              viewMode === 'cards'
                ? 'bg-background text-text font-medium shadow-2xs'
                : 'text-text-tertiary hover:text-text'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>{t('highlightsView.cards')}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
              viewMode === 'table'
                ? 'bg-background text-text font-medium shadow-2xs'
                : 'text-text-tertiary hover:text-text'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>{t('highlightsView.table')}</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-2.5 bg-surface/20 text-xs flex-wrap">
        <div className="flex items-center gap-2.5 flex-1 min-w-[240px]">
          {/* Search Input */}
          <div className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 w-64 shadow-2xs">
            <Search className="h-3.5 w-3.5 text-text-tertiary" />
            <input
              type="text"
              placeholder={t('highlightsView.search_highlights_quotes_papers')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-text placeholder:text-text-tertiary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-text-tertiary hover:text-text"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Paper / Reference Filter */}
          <select
            value={selectedReferenceId}
            onChange={(e) => setSelectedReferenceId(e.target.value)}
            className="rounded-md border border-border bg-page px-2.5 py-1.5 text-xs text-text-primary focus:outline-none max-w-[200px] truncate"
            aria-label={t('highlightsView.filter_by_item')}
          >
            <option value="all">
              {t('highlightsView.all_papers', { count: highlights.length })}
            </option>
            {referenceOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.title} ({opt.count})
              </option>
            ))}
          </select>

          {/* Tag Filter */}
          {tagOptions.length > 0 && (
            <select
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              className="rounded-md border border-border bg-page px-2.5 py-1.5 text-xs text-text-primary focus:outline-none max-w-[150px] truncate"
              aria-label={t('highlightsView.filter_by_tag')}
            >
              <option value="all">{t('highlightsView.all_tags')}</option>
              {tagOptions.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}

          {/* Color Filter Pills */}
          <div className="flex items-center gap-1.5 pl-1">
            <button
              type="button"
              onClick={() => setSelectedColor('all')}
              className={`px-2 py-0.5 rounded text-[11px] ${
                selectedColor === 'all'
                  ? 'bg-accent text-[var(--text-on-accent)] font-medium'
                  : 'text-text-tertiary hover:text-text'
              }`}
            >
              {t('highlightsView.all')}
            </button>
            {(['yellow', 'green', 'blue', 'purple', 'red'] as AnnotationColor[]).map((c) => {
              const theme = ANNOTATION_COLORS[c];
              const isSelected = selectedColor === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedColor(isSelected ? 'all' : c)}
                  className="flex h-6 w-6 items-center justify-center rounded"
                  title={t('highlightsView.filter_by', { name: theme.name })}
                  aria-label={t('highlightsView.filter_by', { name: theme.name })}
                  aria-pressed={isSelected}
                >
                  <span
                    aria-hidden="true"
                    className={`h-4 w-4 rounded-full transition-transform ${
                      isSelected ? 'ring-2 ring-accent scale-110' : 'opacity-70'
                    }`}
                    style={{ backgroundColor: theme.hex }}
                  />
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-text px-2 py-1 rounded hover:bg-hover ml-1"
            >
              <FilterX className="h-3 w-3" />
              <span>{t('highlightsView.reset')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Highlights Virtualized Body */}
      <div ref={parentRef} className="flex-1 overflow-y-auto px-6 py-4">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-text-tertiary text-xs">
            {t('highlightsView.loading_highlights_database')}
          </div>
        ) : filteredHighlights.length === 0 ? (
          <div className="flex h-64 items-center justify-center">
            <EmptyState
              title={
                hasActiveFilters
                  ? t('highlightsView.no_matching_highlights')
                  : t('highlightsView.no_highlights_yet')
              }
              description={
                hasActiveFilters
                  ? t('highlightsView.try_broadening_your_search_or_resetting')
                  : t('highlightsView.open_any_pdf_in_your_library')
              }
            />
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const h = filteredHighlights[virtualRow.index];
              if (!h) return null;

              const colorKey = (h.color as AnnotationColor) || 'yellow';
              const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.yellow;
              const isMenuOpen = sendToNoteId === h.id;

              if (viewMode === 'table') {
                return (
                  <div
                    key={h.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className="flex items-center justify-between border-b border-border py-2 px-3 hover:bg-hover/60 transition-colors text-xs rounded group"
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0 pr-4">
                      <div
                        className="h-3 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: theme.hex }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPdf?.(
                            h.attachmentId,
                            h.referenceId || '',
                            h.referenceTitle || t('highlightsView.document'),
                            h.pageNumber,
                            h.annotationId,
                          )
                        }
                        className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-text-secondary border border-border hover:border-accent hover:text-accent shrink-0"
                        title={t('highlightsView.jump_to_pdf_page')}
                      >
                        {t('highlightsView.p', { pageNumber: h.pageNumber })}
                      </button>
                      <span className="truncate font-serif italic text-text flex-1">
                        "{h.text}"
                      </span>
                      {h.referenceTitle && (
                        <button
                          type="button"
                          onClick={() => h.referenceId && onOpenItem?.(h.referenceId)}
                          className="min-h-6 max-w-[180px] truncate text-[11px] text-text-tertiary hover:text-text"
                        >
                          {h.referenceTitle}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => handleCreateCard(h)}
                        className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-accent"
                        title={t('highlightsView.create_card')}
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyQuote(h)}
                        className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text"
                        title={t('highlightsView.copy_quote')}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }

              // Card View Mode
              return (
                <div
                  key={h.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="rounded-lg border border-border bg-surface p-3.5 text-xs shadow-2xs hover:border-text-tertiary/60 transition-all group mb-2"
                >
                  {/* Top Bar: Paper Title, Page chip, Citation Chip, Actions */}
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      {/* Color indicator */}
                      <div
                        className="h-3 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: theme.hex }}
                      />

                      {/* Paper title link */}
                      {h.referenceTitle && (
                        <button
                          type="button"
                          onClick={() => h.referenceId && onOpenItem?.(h.referenceId)}
                          className="font-medium text-text hover:text-accent truncate max-w-sm text-left"
                        >
                          {h.referenceTitle}
                        </button>
                      )}

                      {/* Page Chip Live Link */}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPdf?.(
                            h.attachmentId,
                            h.referenceId || '',
                            h.referenceTitle || t('highlightsView.document'),
                            h.pageNumber,
                            h.annotationId,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-secondary hover:text-accent border border-border transition-colors"
                        title={t('highlightsView.open_pdf_at_this_highlight')}
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        <span>{t('highlightsView.p', { pageNumber: h.pageNumber })}</span>
                      </button>

                      {/* Citation Key Chip */}
                      {h.citationKey && (
                        <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] font-mono text-text-tertiary border border-border">
                          @{h.citationKey}
                        </span>
                      )}

                      {/* Tags */}
                      {h.tags?.split(',').map((t) => (
                        <span
                          key={t}
                          className="rounded bg-accent/10 text-accent px-1.5 py-0.2 text-[10px]"
                        >
                          #{t.trim()}
                        </span>
                      ))}
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPdf?.(
                            h.attachmentId,
                            h.referenceId || '',
                            h.referenceTitle || t('highlightsView.document'),
                            h.pageNumber,
                            h.annotationId,
                          )
                        }
                        className="flex items-center gap-1 p-1 hover:bg-hover rounded text-text-tertiary hover:text-text text-[11px]"
                        title={t('highlightsView.open_pdf_at_page')}
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span className="hidden sm:inline">{t('highlightsView.open_pdf')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCreateCard(h)}
                        className="flex items-center gap-1 p-1 hover:bg-hover rounded text-text-tertiary hover:text-accent text-[11px]"
                        title={t('highlightsView.create_card_in_highlights_database')}
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        <span className="hidden sm:inline">{t('highlightsView.card')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSendToNoteId(isMenuOpen ? null : h.id)}
                        className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text"
                        title={t('highlightsView.send_to_note')}
                      >
                        <FileText className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyDeepLink(h)}
                        className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text"
                        title={t('highlightsView.copy_deep_link')}
                      >
                        <LinkIcon className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyQuote(h)}
                        className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text"
                        title={t('highlightsView.copy_quote')}
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Send to Note Dropdown */}
                  {isMenuOpen && (
                    <div className="mb-2.5 rounded border border-border bg-background p-2 text-xs shadow-md space-y-1 z-20">
                      <div className="font-semibold text-[10px] text-text-tertiary uppercase tracking-wider mb-1">
                        {t('highlightsView.send_to_note')}
                      </div>
                      {h.referenceId && (
                        <button
                          type="button"
                          onClick={() => handleSendToItemNote(h)}
                          className="w-full text-left px-2 py-1 rounded hover:bg-hover text-text flex items-center justify-between"
                        >
                          <span>{t('highlightsView.item_note')}</span>
                          <span className="text-[10px] text-text-tertiary">
                            {t('highlightsView.quote_block')}
                          </span>
                        </button>
                      )}
                      {pages.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSendToPage(h, p.id, p.title)}
                          className="w-full text-left px-2 py-0.5 rounded hover:bg-hover text-text-secondary text-[11px] truncate block"
                        >
                          {p.icon || '📄'} {p.title || t('highlightsView.untitled')}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Quote Body */}
                  {h.text && (
                    <blockquote
                      className="border-l-2 pl-3 text-xs italic text-text leading-relaxed my-1"
                      style={{ borderColor: theme.hex }}
                    >
                      "{h.text}"
                    </blockquote>
                  )}

                  {/* User Comment */}
                  {h.comment && (
                    <div className="mt-1.5 pl-3 text-[11px] text-text-secondary">
                      <span className="font-medium text-text">{t('highlightsView.thought')} </span>
                      {h.comment}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

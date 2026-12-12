// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { HighlightCard, Page } from '@notebarn/core';
import { Skeleton } from '@notebarn/ui';
import type { Editor } from '@tiptap/core';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Image,
  Lock,
  MoreHorizontal,
  Smile,
  Trash2,
  Unlock,
} from 'lucide-react';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { requestChecklist } from '../../lib/checklist';
import {
  buildPageExport,
  downloadBytes,
  type ExportFormat,
} from '../../lib/export/exportWorkspace';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { requestManuscript } from '../../lib/manuscript';
import { requestAskSources } from '../ai/chat/askEvents';
import { NoAiBadge, NoAiToggle } from '../ai/NoAiControl';
import { BlockEditor } from '../editor/BlockEditor';
import { exportPageToMarkdown } from '../editor/exportMarkdown';
import { getResearchIndex } from '../editor/research/researchIndex';
import { LinksPanel } from '../links/LinksPanel';
import { EmojiPickerPopover } from './EmojiPickerPopover';

interface PageViewProps {
  page: Page | null;
  isLoading?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateIcon: (icon: string | null) => void;
  onUpdateCover: (coverUrl: string | null) => void;
  onUpdatePage?: (page: Page) => void;
  onOpenPdf?: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
  onOpenItem?: (referenceId: string) => void;
  onOpenPage?: (pageId: string) => void;
}

const DEFAULT_COVERS = [
  'linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)',
  'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)',
  'linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)',
  'linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)',
];

/** The title is as tall as its words. Where CSS cannot size a text area by itself, measure it. */
function fitToText(box: HTMLTextAreaElement, text: string) {
  if (box.value !== text || CSS.supports('field-sizing', 'content')) return;
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight}px`;
}

export function PageView({
  page,
  isLoading = false,
  onUpdateTitle,
  onUpdateIcon,
  onUpdateCover,
  onUpdatePage,
  onOpenPdf,
  onOpenItem,
  onOpenPage,
}: PageViewProps) {
  const [localTitle, setLocalTitle] = React.useState(page?.title ?? '');
  const [cards, setCards] = React.useState<HighlightCard[]>([]);
  const [isDraggingOver, setIsDraggingOver] = React.useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = React.useState(false);
  const [showOptionsMenu, setShowOptionsMenu] = React.useState(false);
  const editorRef = React.useRef<Editor | null>(null);
  const titleRef = React.useRef<HTMLTextAreaElement>(null);

  // A page with no name yet is waiting for one, so the keyboard starts there.
  const unnamedPageId = page && !page.title && !page.isLocked ? page.id : null;
  React.useEffect(() => {
    if (unnamedPageId) titleRef.current?.focus();
  }, [unnamedPageId]);

  React.useLayoutEffect(() => {
    if (titleRef.current) fitToText(titleRef.current, localTitle);
  }, [localTitle]);
  const [editorInstance, setEditorInstance] = React.useState<Editor | null>(null);
  const [embeddedCardKey, setEmbeddedCardKey] = React.useState('');

  // Cards shown as quote blocks inside the page body are not repeated in the cards list below it.
  React.useEffect(() => {
    if (!editorInstance) return;
    const sync = () => {
      if (editorInstance.isDestroyed) return;
      setEmbeddedCardKey(getResearchIndex(editorInstance).quoteCardIds.join(','));
    };
    sync();
    editorInstance.on('update', sync);
    return () => {
      editorInstance.off('update', sync);
    };
  }, [editorInstance]);

  const embeddedCardIds = React.useMemo(
    () => new Set(embeddedCardKey ? embeddedCardKey.split(',') : []),
    [embeddedCardKey],
  );
  const listedCards = React.useMemo(
    () => cards.filter((card) => !embeddedCardIds.has(card.id)),
    [cards, embeddedCardIds],
  );

  const fetchCards = React.useCallback(async () => {
    if (!page) return;
    try {
      const res = await ipc.listCards(undefined, page.id);
      setCards(res);
    } catch (err) {
      console.error('Failed to load page cards:', err);
    }
  }, [page]);

  React.useEffect(() => {
    fetchCards();
  }, [fetchCards]);

  const handleDrop = async (e: React.DragEvent) => {
    setIsDraggingOver(false);
    // The editor claims drops onto the page body and inserts a quote block instead.
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (!page) return;
    const raw = e.dataTransfer.getData('application/notebarn-highlight');
    if (!raw) return;

    try {
      const data = JSON.parse(raw);
      await ipc.createCard({
        workspaceId: requireActiveWorkspaceId(),
        referenceId: data.referenceId ?? null,
        attachmentId: data.attachmentId ?? null,
        pageId: page.id,
        annotationId: data.annotationId ?? null,
        pageNumber: data.pageNumber ?? 1,
        quote: data.text || t('pageView.annotation'),
        comment: data.comment ?? null,
        color: data.color ?? 'yellow',
        citationChip: data.citationKey ? `@${data.citationKey}` : null,
        tags: null,
      });
      fetchCards();
    } catch (err) {
      console.error('Failed to add card from drop:', err);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    try {
      await ipc.deleteCard(cardId);
      setCards((prev) => prev.filter((c) => c.id !== cardId));
    } catch (err) {
      console.error('Failed to delete card:', err);
    }
  };

  React.useEffect(() => {
    setLocalTitle(page?.title ?? '');
  }, [page?.title]);

  const handleTitleBlur = () => {
    const trimmed = localTitle.trim();
    if (page && trimmed !== page.title) {
      onUpdateTitle(trimmed || t('page.untitled'));
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
      // Move focus directly into the first block of the editor
      if (editorRef.current && !page?.isLocked) {
        editorRef.current.commands.focus('start');
      }
    }
  };

  const handleUpdateFont = async (font: string) => {
    if (!page) return;
    try {
      const updated = await ipc.updatePage(page.id, { pageFont: font });
      onUpdatePage?.(updated);
    } catch (err) {
      console.error('Failed to update page font:', err);
    }
  };

  const handleUpdateWidth = async (width: string) => {
    if (!page) return;
    try {
      const updated = await ipc.updatePage(page.id, { width });
      onUpdatePage?.(updated);
    } catch (err) {
      console.error('Failed to update page width:', err);
    }
  };

  const handleToggleLock = async () => {
    if (!page) return;
    try {
      const updated = await ipc.updatePage(page.id, { isLocked: !page.isLocked });
      onUpdatePage?.(updated);
    } catch (err) {
      console.error('Failed to update page lock status:', err);
    }
  };

  const [exportError, setExportError] = React.useState<string | null>(null);
  const handleDownload = async (format: ExportFormat) => {
    if (!page) return;
    setExportError(null);
    try {
      const built = await buildPageExport(page, format);
      downloadBytes(built.bytes, built.downloadName, built.mime);
    } catch (err) {
      console.error('Failed to export the page:', err);
      setExportError(t('pageView.could_not_export_this_page_nothing'));
    }
  };

  const handleCopyMarkdown = async () => {
    if (!page) return;
    try {
      const md = exportPageToMarkdown(editorRef.current, page.title);
      try {
        await navigator.clipboard.writeText(md);
      } catch {
        // Fallback for headless environments without clipboard permission
      }
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch (err) {
      console.error('Failed to copy markdown:', err);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-6 py-12 space-y-4">
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }

  if (!page) {
    return (
      <div className="flex h-full w-full items-center justify-center text-text-tertiary">
        <p className="text-sm">{t('empty.no_pages')}</p>
      </div>
    );
  }

  const containerWidthClass =
    page.width === 'wide'
      ? 'max-w-[1100px]'
      : page.width === 'full'
        ? 'max-w-full px-12'
        : 'max-w-[720px]';

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-y-auto"
      data-font={page.pageFont || 'sans'}
    >
      {/* Cover Image / Gradient */}
      {page.coverUrl && (
        <div
          className="group relative h-44 w-full shrink-0 bg-cover bg-center transition-all"
          style={{ background: page.coverUrl }}
        >
          <div className="absolute bottom-2 right-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-page/80 backdrop-blur rounded px-2 py-1 text-xs">
            <button
              type="button"
              onClick={() => {
                const randomCover =
                  DEFAULT_COVERS[Math.floor(Math.random() * DEFAULT_COVERS.length)] ?? null;
                onUpdateCover(randomCover);
              }}
              className="text-text-secondary hover:text-text-primary"
            >
              {t('page.change_cover')}
            </button>
            <span className="text-border">|</span>
            <button
              type="button"
              onClick={() => onUpdateCover(null)}
              className="text-danger hover:text-danger/80"
            >
              {t('page.remove_cover')}
            </button>
          </div>
        </div>
      )}

      {/* Main Document Content */}
      <div
        className={`mx-auto w-full ${containerWidthClass} px-8 py-8 transition-all duration-150`}
      >
        {/* Top Action Header Bar */}
        <div className="relative mb-4 flex items-center justify-between text-xs text-text-tertiary">
          {/* Cover & Icon Hover Controls */}
          <div className="group/controls flex items-center gap-3">
            {!page.icon && (
              <EmojiPickerPopover currentIcon={null} onSelectIcon={onUpdateIcon}>
                <button
                  type="button"
                  className="flex items-center gap-1 hover:text-text-primary transition-colors opacity-0 group-hover/controls:opacity-100 focus:opacity-100"
                >
                  <Smile className="h-3.5 w-3.5" />
                  <span>{t('page.add_icon')}</span>
                </button>
              </EmojiPickerPopover>
            )}

            {!page.coverUrl && (
              <button
                type="button"
                onClick={() => {
                  const randomCover = DEFAULT_COVERS[0] ?? null;
                  onUpdateCover(randomCover);
                }}
                className="flex items-center gap-1 hover:text-text-primary transition-colors opacity-0 group-hover/controls:opacity-100 focus:opacity-100"
              >
                <Image className="h-3.5 w-3.5" />
                <span>{t('page.add_cover')}</span>
              </button>
            )}
          </div>

          {/* Page Options & Settings (Font, Width, Lock, Copy Markdown) */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="flex items-center gap-1 rounded px-2 py-1 hover:bg-hover hover:text-text-primary transition-colors"
              title={t('pageView.copy_page_as_markdown')}
              aria-label={t('pageView.copy_markdown_copy_page_as_markdown')}
            >
              {copiedMarkdown ? (
                <>
                  <Check className="h-3.5 w-3.5 text-accent" />
                  <span className="text-accent font-medium">{t('pageView.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('pageView.copy_markdown')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleDownload('markdown')}
              className="flex items-center gap-1 rounded px-2 py-1 hover:bg-hover hover:text-text-primary transition-colors"
              title={t('pageView.download_this_page_as_a_markdown')}
              aria-label={t('pageView.download_md_this_page_as_a')}
            >
              <span>{t('pageView.download_md')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownload('html')}
              className="flex items-center gap-1 rounded px-2 py-1 hover:bg-hover hover:text-text-primary transition-colors"
              title={t('pageView.download_this_page_as_a_web')}
              aria-label={t('pageView.download_html_this_page_as_a')}
            >
              <span>{t('pageView.download_html')}</span>
            </button>
            {exportError ? (
              <span role="alert" className="text-[var(--danger)]">
                {exportError}
              </span>
            ) : null}

            <button
              type="button"
              onClick={handleToggleLock}
              className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
                page.isLocked
                  ? 'bg-amber-500/15 text-[var(--warning)] font-medium'
                  : 'hover:bg-hover hover:text-text-primary'
              }`}
              title={
                page.isLocked ? t('pageView.page_is_locked_click_to_edit') : t('pageView.lock_page')
              }
              aria-label={page.isLocked ? t('pageView.unlock_page') : t('pageView.lock_page')}
            >
              {page.isLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>{t('pageView.locked')}</span>
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{t('pageView.lock')}</span>
                </>
              )}
            </button>

            {/* Options Popover Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowOptionsMenu((prev) => !prev)}
                className="flex items-center rounded p-1 hover:bg-hover hover:text-text-primary transition-colors"
                title={t('pageView.page_settings')}
                aria-label={t('pageView.page_settings')}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {showOptionsMenu && (
                <div
                  className="absolute right-0 top-full mt-1 z-30 w-52 rounded-md border border-border bg-surface p-2 shadow-lg space-y-2 text-xs"
                  onMouseLeave={() => setShowOptionsMenu(false)}
                >
                  <div>
                    <div className="font-semibold text-text-secondary px-1 mb-1">
                      {t('pageView.font')}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateFont('sans')}
                        className={`rounded px-1.5 py-1 text-center font-sans ${
                          (page.pageFont || 'sans') === 'sans'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.default')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateFont('serif')}
                        className={`rounded px-1.5 py-1 text-center font-serif ${
                          page.pageFont === 'serif'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.serif')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateFont('mono')}
                        className={`rounded px-1.5 py-1 text-center font-mono ${
                          page.pageFont === 'mono'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.mono')}
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-border pt-1.5">
                    <div className="font-semibold text-text-secondary px-1 mb-1">
                      {t('pageView.width')}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateWidth('default')}
                        className={`rounded px-1.5 py-1 text-center ${
                          (page.width || 'default') === 'default'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.default')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateWidth('wide')}
                        className={`rounded px-1.5 py-1 text-center ${
                          page.width === 'wide'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.wide')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateWidth('full')}
                        className={`rounded px-1.5 py-1 text-center ${
                          page.width === 'full'
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'hover:bg-hover'
                        }`}
                      >
                        {t('pageView.full')}
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-border pt-1.5 px-1">
                    <button
                      type="button"
                      className="mb-1 flex w-full items-center rounded px-2 py-1.5 text-left text-xs hover:bg-hover"
                      data-testid="page-manuscript"
                      onClick={() => {
                        setShowOptionsMenu(false);
                        requestManuscript(page);
                      }}
                    >
                      {t('manuscript.title')}
                    </button>
                    <button
                      type="button"
                      className="mb-1 flex w-full items-center rounded px-2 py-1.5 text-left text-xs hover:bg-hover"
                      data-testid="page-check-before-submitting"
                      onClick={() => {
                        setShowOptionsMenu(false);
                        requestChecklist(page);
                      }}
                    >
                      {t('checklist.title')}
                    </button>
                    <button
                      type="button"
                      className="mb-1 flex w-full items-center rounded px-2 py-1.5 text-left text-xs hover:bg-hover"
                      data-testid="page-ask-sources"
                      onClick={() => requestAskSources({ scopeType: 'page', scopeId: page.id })}
                    >
                      {t('chat.open_page')}
                    </button>
                    <NoAiToggle
                      workspaceId={page.workspaceId}
                      entityType="page"
                      entityId={page.id}
                      name={page.title}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Page Icon if set */}
        {page.icon && (
          <div className="mb-4">
            <EmojiPickerPopover currentIcon={page.icon} onSelectIcon={onUpdateIcon}>
              <button
                type="button"
                className="flex h-12 w-12 items-center justify-center rounded-md text-3xl hover:bg-hover transition-colors"
                title={t('page.change_icon')}
              >
                {page.icon}
              </button>
            </EmojiPickerPopover>
          </div>
        )}

        {/* Page Title */}
        <textarea
          ref={titleRef}
          rows={1}
          value={localTitle}
          placeholder={t('page.untitled')}
          onChange={(e) => setLocalTitle(e.target.value)}
          onBlur={handleTitleBlur}
          onKeyDown={handleTitleKeyDown}
          disabled={page.isLocked}
          className="w-full resize-none overflow-hidden bg-transparent [field-sizing:content] text-3xl md:text-4xl font-bold tracking-tight text-text-primary placeholder:text-text-tertiary/60 focus:outline-none disabled:opacity-80"
        />
        <NoAiBadge entityType="page" entityId={page.id} />

        {/* Block Editor */}
        <div
          className={`mt-4 min-h-[350px] transition-colors ${
            isDraggingOver ? 'bg-accent/10 ring-2 ring-dashed ring-accent p-2 rounded-lg' : ''
          }`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/notebarn-highlight')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              setIsDraggingOver(true);
            }
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
        >
          <BlockEditor
            key={page.id}
            pageId={page.id}
            workspaceId={page.workspaceId}
            isLocked={page.isLocked}
            pageFont={page.pageFont}
            width={page.width}
            onEditorReady={(editor) => {
              editorRef.current = editor;
              setEditorInstance(editor);
            }}
            onOpenPdf={onOpenPdf}
            onOpenItem={onOpenItem}
            onOpenPage={onOpenPage}
          />
        </div>

        {/* Backlinks, unlinked mentions and broken links */}
        <LinksPanel
          workspaceId={page.workspaceId}
          targetId={page.id}
          targetType="page"
          targetTitle={page.title}
          onOpenPage={(id) => onOpenPage?.(id)}
          onOpenItem={onOpenItem}
          onOpenPdf={onOpenPdf}
          editable={!page.isLocked}
        />

        {/* Page Cards & Highlight Quotes */}
        {listedCards.length > 0 && (
          <div className="mt-8 border-t border-border pt-6 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
              {t('pageView.page_cards_highlights', { count: listedCards.length })}
            </div>
            <div className="space-y-2">
              {listedCards.map((card) => (
                <div
                  key={card.id}
                  className="group relative rounded-md border border-border bg-surface p-3 text-xs shadow-xs"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {card.attachmentId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (card.attachmentId) {
                              onOpenPdf?.(
                                card.attachmentId,
                                card.referenceId || '',
                                card.quote.slice(0, 30),
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-secondary hover:text-accent border border-border"
                        >
                          <BookOpen className="h-2.5 w-2.5" />
                          <span>{t('pageView.p', { pageNumber: card.pageNumber })}</span>
                        </button>
                      )}
                      {card.citationChip && (
                        <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] font-mono text-text-tertiary border border-border">
                          {card.citationChip}
                        </span>
                      )}
                      {card.isSourceMissing && (
                        <span
                          className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--warning)] border border-amber-500/25"
                          title={t('pageView.original_highlight_was_deleted_quote_is')}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>{t('pageView.source_missing')}</span>
                        </span>
                      )}
                    </div>
                    {!page.isLocked && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCard(card.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-hover rounded text-text-tertiary hover:text-danger transition-all"
                        title={t('pageView.delete_card')}
                        aria-label={t('pageView.delete_card')}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <blockquote className="border-l-2 border-accent pl-2.5 text-xs italic text-text leading-relaxed">
                    "{card.quote}"
                  </blockquote>
                  {card.comment && (
                    <p className="mt-1 text-[11px] text-text-secondary pl-2.5">{card.comment}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

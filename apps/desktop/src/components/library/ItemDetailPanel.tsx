// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CollectionWithCount,
  HighlightCard,
  ItemDetail,
  ItemSummary,
  OpenAccessPdfResult,
  TagWithCount,
} from '@notebarn/core';
import { annotationOrder, highlightPayloadOf } from '@notebarn/core';
import { Badge, Button, IconButton, Input, PropertyRow, useToast } from '@notebarn/ui';
import {
  AlertTriangle,
  BookOpen,
  BookOpenText,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode,
  FileText,
  Folder,
  Globe,
  Highlighter,
  LayoutGrid,
  LibraryBig,
  Link as LinkIcon,
  Maximize2,
  Minimize2,
  Paperclip,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { requestAddToCanvas } from '../../lib/canvasSources';
import { openExternalLink } from '../../lib/externalLinks';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { NoAiBadge, NoAiToggle } from '../ai/NoAiControl';
import { requestReadingHelp } from '../ai/reading/readingEvents';
import { ExplorePanel } from '../discovery/ExplorePanel';
import { RetractionBanner } from '../integrity/RetractionBanner';
import { SourceNotesSection } from '../integrity/SourceNotesSection';
import { VerificationSection } from '../integrity/VerificationSection';
import { CustomProperties } from './CustomProperties';
import { getItemTypeIcon } from './itemTypeIcon';
import type { ReadingStatus } from './types';

interface ItemDetailPanelProps {
  itemId: string;
  initialSummary?: ItemSummary | null;
  mode: 'peek' | 'full';
  onClose?: () => void;
  onToggleFullPage?: () => void;
  onItemUpdated?: (updated: ItemSummary) => void;
  allCollections: CollectionWithCount[];
  allTags: TagWithCount[];
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
  onReviewDuplicates?: () => void;
}

export function ItemDetailPanel({
  itemId,
  initialSummary,
  mode,
  onClose,
  onToggleFullPage,
  onItemUpdated,
  allCollections,
  allTags,
  onOpenPdf,
  onReviewDuplicates,
}: ItemDetailPanelProps) {
  const { toast } = useToast();
  const [detail, setDetail] = React.useState<ItemDetail | null>(null);
  const [tab, setTab] = React.useState<'details' | 'explore'>('details');
  const [_isLoading, setIsLoading] = React.useState(true);

  // Editable fields
  const [title, setTitle] = React.useState(initialSummary?.title || '');
  const [itemType, setItemType] = React.useState(initialSummary?.itemType || 'journalArticle');
  const [status, setStatus] = React.useState(initialSummary?.status || 'to_read');
  const [date, setDate] = React.useState(initialSummary?.date || '');
  const [publicationTitle, setPublicationTitle] = React.useState(
    initialSummary?.publicationTitle || '',
  );
  const [volume, setVolume] = React.useState('');
  const [issue, setIssue] = React.useState('');
  const [pages, setPages] = React.useState('');
  const [publisher, setPublisher] = React.useState('');
  const [doi, setDoi] = React.useState(initialSummary?.doi || '');
  const [url, setUrl] = React.useState('');
  const [citationKey, setCitationKey] = React.useState(initialSummary?.citationKey || '');
  const [abstractText, setAbstractText] = React.useState('');

  // Expand states
  const [isAbstractExpanded, setIsAbstractExpanded] = React.useState(true);
  const [isAddingCreator, setIsAddingCreator] = React.useState(false);
  const [newCreatorFirst, setNewCreatorFirst] = React.useState('');
  const [newCreatorLast, setNewCreatorLast] = React.useState('');
  const [newCreatorRole, setNewCreatorRole] = React.useState('author');

  const [newNoteContent, setNewNoteContent] = React.useState('');
  const [isAddingNote, setIsAddingNote] = React.useState(false);

  // Open Access & Proxy state
  const [isSearchingOa, setIsSearchingOa] = React.useState(false);
  const [oaResult, setOaResult] = React.useState<OpenAccessPdfResult | null>(null);
  const [isDownloadingOa, setIsDownloadingOa] = React.useState(false);

  // Cards state
  const [cards, setCards] = React.useState<HighlightCard[]>([]);
  const [isDraggingOverCards, setIsDraggingOverCards] = React.useState(false);

  const fetchCards = React.useCallback(async () => {
    try {
      const res = await ipc.listCards(itemId);
      setCards(res);
    } catch (err) {
      console.error('Failed to load cards:', err);
    }
  }, [itemId]);

  // A different paper starts on its details, not on the Explore tab of the last one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the paper changes
  React.useEffect(() => {
    setTab('details');
  }, [itemId]);

  // Fetch full item detail
  const fetchItemDetail = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await ipc.getItem(itemId);
      setDetail(res);
      setTitle(res.reference.title);
      setItemType(res.reference.itemType);
      setStatus(res.reference.status || 'to_read');
      setDate(res.reference.date || '');
      setPublicationTitle(res.reference.publicationTitle || '');
      setVolume(res.reference.volume || '');
      setIssue(res.reference.issue || '');
      setPages(res.reference.pages || '');
      setPublisher(res.reference.publisher || '');
      setDoi(res.reference.doi || '');
      setUrl(res.reference.url || '');
      setCitationKey(res.reference.citationKey || '');
      setAbstractText(res.reference.abstractText || '');
    } catch (err) {
      console.error('Failed to get item detail:', err);
      toast({
        title: t('itemDetailPanel.error_loading_item'),
        description: t('itemDetailPanel.could_not_load_details_for_this'),
        variant: 'danger',
      });
    } finally {
      setIsLoading(false);
    }
  }, [itemId, toast]);

  React.useEffect(() => {
    fetchItemDetail();
    fetchCards();
  }, [fetchItemDetail, fetchCards]);

  const handleDeleteCard = async (cardId: string) => {
    try {
      await ipc.deleteCard(cardId);
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      toast({
        title: t('itemDetailPanel.card_deleted'),
        description: t('itemDetailPanel.highlight_card_removed'),
      });
    } catch (err) {
      console.error('Failed to delete card:', err);
    }
  };

  const handleOpenCardSource = (card: HighlightCard) => {
    const attachment =
      detail?.attachments.find((att) => att.id === card.attachmentId) ||
      detail?.attachments.find((att) => att.mimeType === 'application/pdf');

    if (attachment && onOpenPdf) {
      onOpenPdf(attachment.id, itemId, title);
    }
  };

  const handleCardDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverCards(false);
    const raw = e.dataTransfer.getData('application/notebarn-highlight');
    if (!raw) return;

    try {
      const data = JSON.parse(raw);
      await ipc.createCard({
        workspaceId: requireActiveWorkspaceId(),
        referenceId: itemId,
        attachmentId: data.attachmentId ?? null,
        pageId: null,
        annotationId: data.annotationId ?? null,
        pageNumber: data.pageNumber ?? 1,
        quote: data.text || t('itemDetailPanel.annotation'),
        comment: data.comment ?? null,
        color: data.color ?? 'yellow',
        citationChip: citationKey ? `@${citationKey}` : null,
        tags: null,
      });
      toast({
        title: t('itemDetailPanel.card_added'),
        description: t('itemDetailPanel.highlight_card_created_with_live_link', {
          value: data.pageNumber ?? 1,
        }),
      });
      fetchCards();
    } catch (err) {
      console.error('Failed to add card from drop:', err);
    }
  };

  // Persist edits
  const handleSaveField = async (
    updates: Partial<{
      title: string;
      itemType: string;
      status: string;
      date: string;
      publicationTitle: string;
      volume: string;
      issue: string;
      pages: string;
      publisher: string;
      doi: string;
      url: string;
      citationKey: string;
      abstractText: string;
    }>,
  ) => {
    try {
      const res = await ipc.updateItem(itemId, updates);
      setDetail(res);
      if (onItemUpdated) {
        onItemUpdated({
          id: res.reference.id,
          workspaceId: res.reference.workspaceId,
          itemType: res.reference.itemType,
          title: res.reference.title,
          creatorsSummary: res.creators
            .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
            .filter(Boolean)
            .join(', '),
          date: res.reference.date,
          publicationTitle: res.reference.publicationTitle,
          citationKey: res.reference.citationKey,
          doi: res.reference.doi,
          status: res.reference.status,
          tags: res.tags.map((t) => t.name),
          collectionIds: res.collections.map((c) => c.id),
          attachmentsCount: BigInt(res.attachments.length),
          createdAt: res.reference.createdAt,
          updatedAt: res.reference.updatedAt,
        });
      }
    } catch (err) {
      console.error('Failed to update item:', err);
    }
  };

  // Add Creator
  const handleAddCreator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCreatorLast.trim() && !newCreatorFirst.trim()) return;

    try {
      if (!detail) return;
      await ipc.addCreator(itemId, {
        creatorType: newCreatorRole,
        firstName: newCreatorFirst.trim() || null,
        lastName: newCreatorLast.trim() || null,
        literalName: null,
        orcid: null,
        position: detail.creators.length,
      });

      // Refresh item
      fetchItemDetail();
      setNewCreatorFirst('');
      setNewCreatorLast('');
      setIsAddingCreator(false);
    } catch (err) {
      console.error('Failed to add creator:', err);
    }
  };

  // Toggle collection assignment
  const handleToggleCollection = async (colId: string) => {
    if (!detail) return;
    const currentIds = detail.collections.map((c) => c.id);
    const hasCol = currentIds.includes(colId);
    if (hasCol) {
      await ipc.bulkRemoveCollection([itemId], colId);
    } else {
      await ipc.bulkAddCollection([itemId], colId);
    }
    fetchItemDetail();
  };

  // Add tag
  const handleToggleTag = async (tagName: string) => {
    if (!detail) return;
    const hasTag = detail.tags.some((t) => t.name.toLowerCase() === tagName.toLowerCase());
    if (hasTag) {
      await ipc.bulkRemoveTag([itemId], tagName);
    } else {
      await ipc.bulkAddTag([itemId], tagName);
    }
    fetchItemDetail();
  };

  // Add note
  const handleAddNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteContent.trim() || !detail) return;
    try {
      await ipc.addNote({
        workspaceId: detail.reference.workspaceId,
        referenceId: itemId,
        title: null,
        content: newNoteContent.trim(),
      });
      setNewNoteContent('');
      setIsAddingNote(false);
      fetchItemDetail();
    } catch (err) {
      console.error('Failed to add note:', err);
    }
  };

  // Delete note
  const handleDeleteNote = async (noteId: string) => {
    await ipc.deleteNote(noteId);
    fetchItemDetail();
  };

  // Find Open Access PDF via Unpaywall
  const handleFindOpenAccessPdf = async () => {
    if (!detail) return;
    try {
      setIsSearchingOa(true);
      const res = await ipc.findOpenAccessPdf(detail.reference.workspaceId, detail.reference.id);
      if (res.isOa && res.pdfUrl) {
        setOaResult(res);
        toast({
          title: t('itemDetailPanel.open_access_pdf_found'),
          description: t('itemDetailPanel.found_available_pdf_via_unpaywall', {
            value: res.license || res.hostType || t('itemDetailPanel.open_access'),
          }),
          variant: 'success',
        });
      } else {
        toast({
          title: t('itemDetailPanel.no_open_access_pdf'),
          description: t('itemDetailPanel.unpaywall_did_not_find_an_open'),
          variant: 'default',
        });
      }
    } catch (err) {
      console.error('Failed to find OA PDF:', err);
      toast({
        title: t('itemDetailPanel.search_failed'),
        description:
          err instanceof Error ? err.message : t('itemDetailPanel.could_not_query_unpaywall'),
        variant: 'danger',
      });
    } finally {
      setIsSearchingOa(false);
    }
  };

  // Download & attach Open Access PDF
  const handleDownloadOaPdf = async () => {
    if (!detail || !oaResult?.pdfUrl) return;
    try {
      setIsDownloadingOa(true);
      await ipc.downloadOpenAccessPdf(
        detail.reference.workspaceId,
        detail.reference.id,
        oaResult.pdfUrl,
      );
      toast({
        title: t('itemDetailPanel.pdf_downloaded_attached'),
        description: t('itemDetailPanel.file_saved_into_content_store_and'),
        variant: 'success',
      });
      setOaResult(null);
      await fetchItemDetail();
    } catch (err) {
      console.error('Failed to download OA PDF:', err);
      toast({
        title: t('itemDetailPanel.download_failed'),
        description:
          err instanceof Error ? err.message : t('itemDetailPanel.could_not_download_pdf'),
        variant: 'danger',
      });
    } finally {
      setIsDownloadingOa(false);
    }
  };

  // Open with Institutional Proxy
  const handleOpenProxiedUrl = async (targetUrl: string) => {
    try {
      const finalUrl = await ipc.formatProxiedUrl(targetUrl);
      openExternalLink(finalUrl);
    } catch (_err) {
      openExternalLink(targetUrl);
    }
  };

  // Open PDF handler
  const pdfAttachment = detail?.attachments.find(
    (a) =>
      a.attachmentType === 'pdf' || a.mimeType === 'application/pdf' || a.filename.endsWith('.pdf'),
  );

  const handleOpenPdf = () => {
    if (pdfAttachment) {
      if (onOpenPdf) {
        onOpenPdf(
          pdfAttachment.id,
          detail?.reference.id || itemId,
          title || pdfAttachment.filename,
        );
      } else {
        toast({
          title: t('itemDetailPanel.opening_pdf'),
          description: t('itemDetailPanel.opening_in_reader', { filename: pdfAttachment.filename }),
        });
      }
    } else if (doi) {
      openExternalLink(`https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//, '')}`);
    } else if (url) {
      openExternalLink(url);
    } else {
      toast({
        title: t('itemDetailPanel.no_pdf_attached'),
        description: t('itemDetailPanel.attach_a_pdf_file_or_add'),
      });
    }
  };

  return (
    <div
      role="region"
      aria-label={t('itemDetailPanel.item_detail')}
      className={`flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)] ${
        mode === 'peek'
          ? 'h-full w-96 border-l border-[var(--border)] shadow-lg animate-in slide-in-from-right duration-fast'
          : 'h-full w-full max-w-4xl mx-auto px-8 py-6'
      }`}
    >
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2 pt-1 px-4">
        <div className="flex items-center gap-2">
          {getItemTypeIcon(itemType)}
          <select
            aria-label={t('itemDetailPanel.item_type')}
            value={itemType}
            onChange={(e) => {
              setItemType(e.target.value);
              handleSaveField({ itemType: e.target.value });
            }}
            className="rounded bg-transparent text-xs font-semibold text-[var(--text-secondary)] outline-none hover:text-[var(--text-primary)]"
          >
            <option value="journalArticle">{t('itemDetailPanel.journal_article')}</option>
            <option value="preprint">{t('itemDetailPanel.preprint')}</option>
            <option value="conferencePaper">{t('itemDetailPanel.conference_paper')}</option>
            <option value="book">{t('itemDetailPanel.book')}</option>
            <option value="bookChapter">{t('itemDetailPanel.book_chapter')}</option>
            <option value="thesis">{t('itemDetailPanel.thesis')}</option>
            <option value="report">{t('itemDetailPanel.report')}</option>
            <option value="dataset">{t('itemDetailPanel.dataset')}</option>
            <option value="webpage">{t('itemDetailPanel.web_page')}</option>
            <option value="video">{t('itemDetailPanel.video')}</option>
            <option value="software">{t('itemDetailPanel.software')}</option>
            <option value="other">{t('itemDetailPanel.other')}</option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <IconButton
            aria-label={t('library.add_to_canvas')}
            title={t('library.add_to_canvas')}
            icon={<LayoutGrid className="h-3.5 w-3.5" />}
            size="sm"
            data-testid="item-add-to-canvas"
            onClick={() =>
              requestAddToCanvas({
                kind: 'source',
                what: 'reference',
                drop: {
                  kind: 'reference',
                  payload: {
                    id: itemId,
                    title: title || '',
                    authors: initialSummary?.creatorsSummary || null,
                    year:
                      (detail?.reference.date ?? initialSummary?.date ?? '').slice(0, 4) || null,
                    citationKey:
                      detail?.reference.citationKey ?? initialSummary?.citationKey ?? null,
                  },
                },
              })
            }
          />
          {pdfAttachment && (
            <IconButton
              aria-label={t('reader.add_all_highlights')}
              title={t('reader.add_all_highlights')}
              icon={<Highlighter className="h-3.5 w-3.5" />}
              size="sm"
              data-testid="item-add-all-highlights"
              onClick={() =>
                requestAddToCanvas({
                  kind: 'all-highlights',
                  title: title || t('addcanvas.what_reference'),
                  load: async () => {
                    const list = await ipc.listAnnotations(pdfAttachment.id);
                    return annotationOrder(
                      list.filter((a) =>
                        ['highlight', 'underline', 'note', 'area'].includes(a.annotationType),
                      ),
                    ).map((a) =>
                      highlightPayloadOf(a, {
                        attachmentId: pdfAttachment.id,
                        referenceId: itemId,
                        citationKey: detail?.reference.citationKey ?? null,
                      }),
                    );
                  },
                })
              }
            />
          )}
          {pdfAttachment && (
            <IconButton
              aria-label={t('reading.open_paper')}
              title={t('reading.open_paper')}
              icon={<BookOpenText className="h-3.5 w-3.5" />}
              size="sm"
              data-testid="item-reading-help"
              onClick={() =>
                requestReadingHelp({
                  mode: 'help',
                  referenceId: itemId,
                  attachmentId: pdfAttachment.id,
                  title: title || pdfAttachment.filename,
                })
              }
            />
          )}
          <IconButton
            aria-label={t('cites.title')}
            title={t('cites.title')}
            icon={<LibraryBig className="h-3.5 w-3.5" />}
            size="sm"
            data-testid="item-cited-references"
            onClick={() =>
              requestReadingHelp({
                mode: 'cites',
                referenceId: itemId,
                attachmentId: pdfAttachment?.id ?? null,
                title: title || t('reading.paper_label'),
              })
            }
          />
          {pdfAttachment && (
            <Button
              variant="primary"
              size="sm"
              onClick={handleOpenPdf}
              className="h-6 px-2 text-[11px] gap-1 font-semibold"
            >
              <FileText className="h-3 w-3" />
              {t('itemDetailPanel.open_pdf')}
            </Button>
          )}

          {onToggleFullPage && (
            <IconButton
              aria-label={
                mode === 'peek'
                  ? t('itemDetailPanel.open_full_page')
                  : t('itemDetailPanel.open_in_peek_panel')
              }
              icon={
                mode === 'peek' ? (
                  <Maximize2 className="h-3.5 w-3.5" />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" />
                )
              }
              size="sm"
              onClick={onToggleFullPage}
            />
          )}

          {onClose && (
            <IconButton
              aria-label={t('itemDetailPanel.close_detail_panel')}
              icon={<X className="h-3.5 w-3.5" />}
              size="sm"
              onClick={onClose}
            />
          )}
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('explore.tabs_label')}
        className="flex gap-1 border-b border-[var(--border)] px-4 pt-1"
      >
        {(['details', 'explore'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`item-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`item-panel-${id}`}
            data-testid={`item-tab-${id}`}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
              tab === id
                ? 'border-b-2 border-[var(--accent)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t(id === 'details' ? 'explore.tab_details' : 'explore.tab')}
          </button>
        ))}
      </div>

      {tab === 'explore' && (
        <div
          role="tabpanel"
          id="item-panel-explore"
          aria-labelledby="item-tab-explore"
          className="flex-1 overflow-y-auto px-4 py-4"
        >
          <ExplorePanel
            key={itemId}
            workspaceId={detail?.reference.workspaceId ?? ''}
            referenceId={itemId}
            title={title || t('reading.paper_label')}
            hasDoi={doi.trim().length > 0}
            onShowCitedHere={() =>
              requestReadingHelp({
                mode: 'cites',
                referenceId: itemId,
                attachmentId: pdfAttachment?.id ?? null,
                title: title || t('reading.paper_label'),
              })
            }
          />
        </div>
      )}

      {/* Main Body */}
      <div
        role="tabpanel"
        id="item-panel-details"
        aria-labelledby="item-tab-details"
        hidden={tab !== 'details'}
        className={`flex-1 overflow-y-auto px-4 py-4 flex-col gap-5 text-xs ${
          tab === 'details' ? 'flex' : 'hidden'
        }`}
      >
        {/* Editable Title */}
        <div>
          <textarea
            aria-label={t('itemDetailPanel.item_title')}
            rows={2}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => handleSaveField({ title })}
            placeholder={t('itemDetailPanel.untitled_item')}
            className="w-full resize-none rounded bg-transparent text-lg font-bold leading-snug text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--focus-ring)] px-1 py-0.5"
          />
          <NoAiBadge entityType="reference" entityId={itemId} className="mt-1" />
        </div>

        {/* Notion-style Property Rows */}
        <div className="flex flex-col border-y border-[var(--border)] py-1">
          {/* Status */}
          <PropertyRow
            icon={<Check className="h-3.5 w-3.5 text-[var(--success)]" />}
            label={t('itemDetailPanel.status')}
          >
            <div className="flex items-center gap-1.5">
              {(['to_read', 'reading', 'done'] as ReadingStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatus(st);
                    handleSaveField({ status: st });
                  }}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    status === st
                      ? 'bg-[var(--accent)] text-[var(--text-on-accent)] font-semibold'
                      : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {st === 'to_read'
                    ? t('itemDetailPanel.to_read')
                    : st === 'reading'
                      ? t('itemDetailPanel.reading')
                      : t('itemDetailPanel.done')}
                </button>
              ))}
            </div>
          </PropertyRow>

          {/* Creators */}
          <PropertyRow
            icon={<Users className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.creators')}
          >
            <div className="flex flex-col gap-1 w-full">
              <div className="flex flex-wrap gap-1 items-center">
                {detail?.creators.map((c) => (
                  <Badge key={c.id} color="default" className="text-[11px] group">
                    {c.literalName ||
                      `${c.firstName || ''} ${c.lastName || ''}`.trim() ||
                      t('itemDetailPanel.unnamed')}
                    <span className="text-[var(--text-secondary)] text-[10px] ml-1">
                      ({c.creatorType})
                    </span>
                    <button
                      type="button"
                      aria-label={t('itemDetailPanel.remove', {
                        value: c.literalName || c.lastName || 'creator',
                      })}
                      className="ml-1 opacity-0 group-hover:opacity-100 hover:text-[var(--danger)] transition-opacity"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await ipc.removeCreator(c.id);
                        fetchItemDetail();
                      }}
                    >
                      ×
                    </button>
                  </Badge>
                ))}

                <button
                  type="button"
                  onClick={() => setIsAddingCreator((prev) => !prev)}
                  className="flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  {t('itemDetailPanel.add')}
                </button>
              </div>

              {isAddingCreator && (
                <form
                  onSubmit={handleAddCreator}
                  className="flex items-center gap-1.5 mt-1 bg-[var(--bg-card)] p-1.5 rounded border border-[var(--border)]"
                >
                  <Input
                    sizeVariant="sm"
                    placeholder={t('itemDetailPanel.first_name')}
                    value={newCreatorFirst}
                    onChange={(e) => setNewCreatorFirst(e.target.value)}
                    className="h-6 text-xs flex-1"
                  />
                  <Input
                    sizeVariant="sm"
                    placeholder={t('itemDetailPanel.last_name')}
                    value={newCreatorLast}
                    onChange={(e) => setNewCreatorLast(e.target.value)}
                    className="h-6 text-xs flex-1"
                  />
                  <select
                    value={newCreatorRole}
                    onChange={(e) => setNewCreatorRole(e.target.value)}
                    className="h-6 rounded border border-[var(--border)] bg-[var(--bg-page)] px-1 text-[11px]"
                  >
                    <option value="author">{t('itemDetailPanel.author')}</option>
                    <option value="editor">{t('itemDetailPanel.editor')}</option>
                    <option value="translator">{t('itemDetailPanel.translator')}</option>
                  </select>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    className="h-6 px-2 text-[10px]"
                  >
                    {t('itemDetailPanel.add')}
                  </Button>
                </form>
              )}
            </div>
          </PropertyRow>

          {/* Year / Date */}
          <PropertyRow
            icon={<Calendar className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.year_date')}
          >
            <input
              type="text"
              placeholder="e.g. 2024"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              onBlur={() => handleSaveField({ date })}
              className="w-full bg-transparent outline-none text-[var(--text-primary)] placeholder-[var(--text-tertiary)]"
            />
          </PropertyRow>

          {/* Publication / Container */}
          <PropertyRow
            icon={<BookOpen className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.publication')}
          >
            <input
              type="text"
              placeholder={t('itemDetailPanel.journal_or_conference_name')}
              value={publicationTitle}
              onChange={(e) => setPublicationTitle(e.target.value)}
              onBlur={() => handleSaveField({ publicationTitle })}
              className="w-full bg-transparent outline-none text-[var(--text-primary)] placeholder-[var(--text-tertiary)] italic"
            />
          </PropertyRow>

          {/* Volume, Issue, Pages */}
          <PropertyRow
            icon={<FileCode className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.vol_issue_pages')}
          >
            <div className="flex items-center gap-1 text-[var(--text-secondary)]">
              <input
                type="text"
                placeholder={t('itemDetailPanel.vol')}
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                onBlur={() => handleSaveField({ volume })}
                className="w-12 bg-transparent outline-none border-b border-[var(--border)] text-[var(--text-primary)] text-center"
              />
              <span>/</span>
              <input
                type="text"
                placeholder={t('itemDetailPanel.issue')}
                value={issue}
                onChange={(e) => setIssue(e.target.value)}
                onBlur={() => handleSaveField({ issue })}
                className="w-12 bg-transparent outline-none border-b border-[var(--border)] text-[var(--text-primary)] text-center"
              />
              <span>:</span>
              <input
                type="text"
                placeholder={t('itemDetailPanel.pages')}
                value={pages}
                onChange={(e) => setPages(e.target.value)}
                onBlur={() => handleSaveField({ pages })}
                className="w-20 bg-transparent outline-none border-b border-[var(--border)] text-[var(--text-primary)] text-center"
              />
            </div>
          </PropertyRow>

          {/* Publisher */}
          <PropertyRow
            icon={<BookOpen className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.publisher')}
          >
            <input
              type="text"
              placeholder={t('itemDetailPanel.e_g_ieee_springer_nature')}
              value={publisher}
              onChange={(e) => setPublisher(e.target.value)}
              onBlur={() => handleSaveField({ publisher })}
              className="w-full bg-transparent outline-none text-[var(--text-primary)] placeholder-[var(--text-tertiary)]"
            />
          </PropertyRow>

          {/* DOI */}
          <PropertyRow icon={<LinkIcon className="h-3.5 w-3.5" />} label="DOI">
            <div className="flex items-center gap-1.5 w-full">
              <input
                type="text"
                placeholder="10.xxxx/..."
                value={doi}
                onChange={(e) => setDoi(e.target.value)}
                onBlur={() => handleSaveField({ doi })}
                className="flex-1 bg-transparent outline-none text-[var(--text-primary)] placeholder-[var(--text-tertiary)]"
              />
              {doi && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                    title={t('itemDetailPanel.open_doi_link')}
                    aria-label={t('itemDetailPanel.open_doi_link')}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenProxiedUrl(
                        `https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//, '')}`,
                      )
                    }
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-tertiary)] hover:text-[var(--accent)]"
                    title={t('itemDetailPanel.open_via_institutional_proxy_in_browser')}
                    aria-label={t('itemDetailPanel.open_via_institutional_proxy_in_browser')}
                  >
                    <Globe className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </PropertyRow>

          {/* URL */}
          <PropertyRow
            icon={<ExternalLink className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.url')}
          >
            <div className="flex items-center gap-1.5 w-full">
              <input
                type="text"
                placeholder="https://..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => handleSaveField({ url })}
                className="flex-1 bg-transparent outline-none text-[var(--text-primary)] placeholder-[var(--text-tertiary)] truncate"
              />
              {url && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                    title={t('itemDetailPanel.open_url')}
                    aria-label={t('itemDetailPanel.open_url')}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleOpenProxiedUrl(url)}
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-tertiary)] hover:text-[var(--accent)]"
                    title={t('itemDetailPanel.open_via_institutional_proxy_in_browser')}
                    aria-label={t('itemDetailPanel.open_via_institutional_proxy_in_browser')}
                  >
                    <Globe className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </PropertyRow>

          {/* Citation Key */}
          <PropertyRow
            icon={<FileCode className="h-3.5 w-3.5" />}
            label={t('itemDetailPanel.cite_key')}
          >
            <input
              type="text"
              placeholder={t('itemDetailPanel.e_g_author2024title')}
              value={citationKey}
              onChange={(e) => setCitationKey(e.target.value)}
              onBlur={() => handleSaveField({ citationKey })}
              className="w-full bg-transparent outline-none font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)]"
            />
          </PropertyRow>
        </div>

        {detail && (
          <VerificationSection
            referenceId={detail.reference.id}
            workspaceId={detail.reference.workspaceId}
            onReferenceChanged={() => void fetchItemDetail()}
          />
        )}

        {detail && (
          <RetractionBanner
            referenceId={detail.reference.id}
            onChanged={() => void fetchItemDetail()}
          />
        )}

        {detail && (
          <SourceNotesSection
            referenceId={detail.reference.id}
            workspaceId={detail.reference.workspaceId}
            version={detail.reference.updatedAt}
            onReviewDuplicates={onReviewDuplicates}
          />
        )}

        {detail && (
          <NoAiToggle
            workspaceId={detail.reference.workspaceId}
            entityType="reference"
            entityId={detail.reference.id}
            name={detail.reference.title}
          />
        )}

        {detail && (
          <CustomProperties
            referenceId={detail.reference.id}
            workspaceId={detail.reference.workspaceId}
          />
        )}

        {/* Collections checklist */}
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
            {t('itemDetailPanel.collections')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {allCollections.map((col) => {
              const isAssigned = detail?.collections.some((c) => c.id === col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => handleToggleCollection(col.id)}
                  className={`flex items-center gap-1 rounded px-2 py-1 text-xs border transition-colors ${
                    isAssigned
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Folder className="h-3 w-3" />
                  <span>{col.name}</span>
                  {isAssigned && <Check className="h-2.5 w-2.5 ml-0.5" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tags list */}
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
            {t('itemDetailPanel.tags')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tag) => {
              const isAssigned = detail?.tags.some(
                (t) => t.name.toLowerCase() === tag.name.toLowerCase(),
              );
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleToggleTag(tag.name)}
                  className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs border transition-colors ${
                    isAssigned
                      ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/40 text-[var(--info)] font-medium'
                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: tag.color || '#3b82f6' }}
                  />
                  <span>{tag.name}</span>
                  {isAssigned && <Check className="h-2.5 w-2.5 ml-0.5" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Abstract Section */}
        <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={() => setIsAbstractExpanded((prev) => !prev)}
            className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>{t('itemDetailPanel.abstract')}</span>
            {isAbstractExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
          {isAbstractExpanded && (
            <textarea
              rows={4}
              placeholder={t('itemDetailPanel.paste_or_write_abstract_text')}
              value={abstractText}
              onChange={(e) => setAbstractText(e.target.value)}
              onBlur={() => handleSaveField({ abstractText })}
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-card)] p-2 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          )}
        </div>

        {/* Attachments Section */}
        <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {t('itemDetailPanel.attachments')}
              {detail?.attachments.length || 0})
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            {detail?.attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5"
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <Paperclip className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                  <span className="truncate font-medium">{att.filename}</span>
                  <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">
                    {t('itemDetailPanel.kb', { value: Math.round(Number(att.fileSize) / 1024) })}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleOpenPdf}
                    className="h-5 px-1.5 text-[10px]"
                  >
                    {t('itemDetailPanel.open')}
                  </Button>
                  <IconButton
                    aria-label={t('itemDetailPanel.delete_attachment', { filename: att.filename })}
                    icon={<Trash2 className="h-3 w-3 text-[var(--danger)]" />}
                    size="sm"
                    onClick={async () => {
                      await ipc.deleteAttachment(att.id);
                      fetchItemDetail();
                    }}
                  />
                </div>
              </div>
            ))}

            {detail?.attachments.length === 0 && (
              <div className="flex flex-col gap-2 py-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] italic">
                  <span>{t('itemDetailPanel.no_files_attached')}</span>
                  {doi && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleFindOpenAccessPdf}
                      disabled={isSearchingOa}
                      className="h-6 px-2 text-[10px]"
                    >
                      {isSearchingOa
                        ? t('itemDetailPanel.searching_unpaywall')
                        : t('itemDetailPanel.find_pdf_unpaywall')}
                    </Button>
                  )}
                </div>

                {oaResult?.isOa && oaResult.pdfUrl && (
                  <div className="flex flex-col gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                    <div className="flex items-center justify-between font-medium text-[var(--success)]">
                      <span>{t('itemDetailPanel.open_access_pdf_found')}</span>
                      <span className="text-[10px] uppercase font-mono px-1 rounded bg-emerald-500/20">
                        {oaResult.license || oaResult.hostType || t('itemDetailPanel.oa')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {t('itemDetailPanel.available_via_unpaywall_download_and_att')}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={handleDownloadOaPdf}
                        disabled={isDownloadingOa}
                        className="h-6 px-2 text-[10px]"
                      >
                        {isDownloadingOa
                          ? t('itemDetailPanel.downloading')
                          : t('itemDetailPanel.download_attach')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setOaResult(null)}
                        className="h-6 px-2 text-[10px]"
                      >
                        {t('itemDetailPanel.dismiss')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Cards & Highlights Section */}
        <div
          className={`flex flex-col gap-2 border-t border-[var(--border)] pt-3 transition-colors rounded p-1.5 ${
            isDraggingOverCards ? 'bg-[var(--accent)]/10 ring-1 ring-[var(--accent)]' : ''
          }`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/notebarn-highlight')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              setIsDraggingOverCards(true);
            }
          }}
          onDragLeave={() => setIsDraggingOverCards(false)}
          onDrop={handleCardDrop}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                {t('itemDetailPanel.cards_highlights', { count: cards.length })}
              </span>
              <span className="text-[10px] text-[var(--text-tertiary)]">
                {t('itemDetailPanel.drag_drop_enabled')}
              </span>
            </div>
          </div>

          {cards.length === 0 ? (
            <div className="rounded border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-tertiary)]">
              {t('itemDetailPanel.no_cards_yet_click_card_on')}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {cards.map((card) => (
                <div
                  key={card.id}
                  className="group relative flex flex-col gap-1.5 rounded border border-[var(--border)] bg-[var(--bg-card)] p-2.5 text-xs transition-shadow hover:shadow-xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* Live link page chip */}
                      <button
                        type="button"
                        onClick={() => handleOpenCardSource(card)}
                        className="inline-flex items-center gap-1 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--border)] transition-colors"
                        title={t('itemDetailPanel.click_to_jump_to_pdf_page')}
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        <span>{t('itemDetailPanel.p', { pageNumber: card.pageNumber })}</span>
                      </button>

                      {/* Citation Chip */}
                      {card.citationChip && (
                        <span className="rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] text-[var(--text-tertiary)] border border-[var(--border)] font-mono">
                          {card.citationChip}
                        </span>
                      )}

                      {/* Source Missing Indicator */}
                      {card.isSourceMissing && (
                        <span
                          className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--warning)] border border-amber-500/25"
                          title={t('itemDetailPanel.original_highlight_in_pdf_was_removed')}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>{t('itemDetailPanel.source_missing')}</span>
                        </span>
                      )}
                    </div>

                    <IconButton
                      aria-label={t('itemDetailPanel.delete_card')}
                      icon={<Trash2 className="h-3 w-3 text-[var(--danger)]" />}
                      size="sm"
                      onClick={() => handleDeleteCard(card.id)}
                    />
                  </div>

                  {/* Quoted text */}
                  <blockquote className="border-l-2 border-[var(--accent)] pl-2 text-xs italic text-[var(--text-primary)] leading-relaxed">
                    "{card.quote}"
                  </blockquote>

                  {/* User commentary */}
                  {card.comment && (
                    <p className="text-[11px] text-[var(--text-secondary)] pl-2">{card.comment}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Notes Section */}
        <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {t('itemDetailPanel.notes')}
              {detail?.notes.length || 0})
            </span>
            <button
              type="button"
              onClick={() => setIsAddingNote((prev) => !prev)}
              className="flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
            >
              <Plus className="h-3 w-3" />
              {t('itemDetailPanel.add_note')}
            </button>
          </div>

          {isAddingNote && (
            <form
              onSubmit={handleAddNoteSubmit}
              className="flex flex-col gap-2 rounded border border-[var(--border)] bg-[var(--bg-card)] p-2"
            >
              <textarea
                rows={3}
                placeholder={t('itemDetailPanel.write_your_note')}
                value={newNoteContent}
                onChange={(e) => setNewNoteContent(e.target.value)}
                className="w-full rounded bg-transparent p-1 text-xs outline-none"
              />
              <div className="flex justify-end gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsAddingNote(false)}
                  className="h-6 text-[11px]"
                >
                  {t('itemDetailPanel.cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm" className="h-6 text-[11px]">
                  {t('itemDetailPanel.save_note')}
                </Button>
              </div>
            </form>
          )}

          <div className="flex flex-col gap-1.5">
            {detail?.notes.map((note) => (
              <div
                key={note.id}
                className="flex flex-col gap-1 rounded border border-[var(--border)] bg-[var(--bg-card)] p-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-[var(--text-tertiary)]">
                    {new Date(note.createdAt).toLocaleDateString()}
                  </span>
                  <IconButton
                    aria-label={t('itemDetailPanel.delete_note')}
                    icon={<Trash2 className="h-3 w-3 text-[var(--danger)]" />}
                    size="sm"
                    onClick={() => handleDeleteNote(note.id)}
                  />
                </div>
                <p className="whitespace-pre-wrap text-xs text-[var(--text-primary)] leading-relaxed">
                  {note.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

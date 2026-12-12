// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type Annotation,
  annotationOrder,
  HIGHLIGHT_DRAG_MIME,
  highlightPayloadOf,
  type Page,
} from '@notebarn/core';
import { useToast } from '@notebarn/ui';
import {
  BookmarkPlus,
  Check,
  Copy,
  Crop,
  Edit2,
  FileText,
  GraduationCap,
  GripVertical,
  Highlighter,
  LayoutGrid,
  MessageSquare,
  PenTool,
  Search,
  Trash2,
  Underline as UnderlineIcon,
  X,
} from 'lucide-react';
import * as React from 'react';
import { requireActiveWorkspaceId } from '../../lib/activeWorkspace';
import { requestAddToCanvas } from '../../lib/canvasSources';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { NoAiBadge, NoAiToggle } from '../ai/NoAiControl';
import { MakeCardDialog } from '../study/MakeCardDialog';
import { ANNOTATION_COLORS, type AnnotationColor, type AnnotationType } from './types';

interface ReaderAnnotationSidebarProps {
  annotations: Annotation[];
  activeAnnotationId: string | null;
  referenceId?: string;
  attachmentId: string;
  citationKey?: string;
  referenceTitle?: string;
  onSelectAnnotation: (annotation: Annotation) => void;
  onUpdateAnnotation: (id: string, comment: string, color?: string) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
  onClose: () => void;
}

export const ReaderAnnotationSidebar: React.FC<ReaderAnnotationSidebarProps> = ({
  annotations,
  activeAnnotationId,
  referenceId,
  attachmentId,
  citationKey,
  referenceTitle,
  onSelectAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onClose,
}) => {
  const { toast } = useToast();
  const [filterType, setFilterType] = React.useState<AnnotationType | 'all'>('all');
  const [filterColor, setFilterColor] = React.useState<AnnotationColor | 'all'>('all');
  const [filterQuery, setFilterQuery] = React.useState('');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editComment, setEditComment] = React.useState('');
  const [sendToNoteMenuId, setSendToNoteMenuId] = React.useState<string | null>(null);
  const [studyCardFor, setStudyCardFor] = React.useState<Annotation | null>(null);
  const [pages, setPages] = React.useState<Page[]>([]);

  React.useEffect(() => {
    ipc.listPages(requireActiveWorkspaceId()).then(setPages).catch(console.error);
  }, []);

  const filteredAnnotations = React.useMemo(() => {
    return annotations.filter((a) => {
      if (a.deletedAt) return false;
      if (filterType !== 'all' && a.annotationType !== filterType) return false;
      if (filterColor !== 'all' && a.color !== filterColor) return false;
      if (filterQuery.trim()) {
        const q = filterQuery.toLowerCase().trim();
        const textMatch = a.text?.toLowerCase().includes(q);
        const commentMatch = a.comment?.toLowerCase().includes(q);
        if (!textMatch && !commentMatch) return false;
      }
      return true;
    });
  }, [annotations, filterType, filterColor, filterQuery]);

  // Group by page number
  const groupedByPage = React.useMemo(() => {
    const groups = new Map<number, Annotation[]>();
    for (const a of filteredAnnotations) {
      const pageList = groups.get(a.pageNumber) || [];
      pageList.push(a);
      groups.set(a.pageNumber, pageList);
    }
    return Array.from(groups.entries()).sort(([p1], [p2]) => p1 - p2);
  }, [filteredAnnotations]);

  const handleCopyDeepLink = (a: Annotation) => {
    const targetId = referenceId || attachmentId;
    const deepLink = `notebarn://item/${targetId}?page=${a.pageNumber}&annotation=${a.id}`;
    navigator.clipboard.writeText(deepLink);
    toast({
      title: t('readerAnnotationSidebar.deep_link_copied'),
      description: t('readerAnnotationSidebar.copied_link_to_page', {
        pageNumber: a.pageNumber,
        deepLink,
      }),
    });
  };

  const handleStartEdit = (a: Annotation) => {
    setEditingId(a.id);
    setEditComment(a.comment || '');
  };

  const handleSaveEdit = async (id: string) => {
    await onUpdateAnnotation(id, editComment);
    setEditingId(null);
  };

  const payloadOf = (a: Annotation) =>
    highlightPayloadOf(a, {
      attachmentId,
      referenceId: referenceId ?? null,
      citationKey: citationKey ?? null,
    });

  /** The kinds of annotation that become cards when the whole paper is added to a canvas. */
  const CARD_TYPES = ['highlight', 'underline', 'note', 'area'];

  const addAllToCanvas = () =>
    requestAddToCanvas({
      kind: 'all-highlights',
      title: referenceTitle || citationKey || t('addcanvas.what_reference'),
      load: async () => {
        const list = await ipc.listAnnotations(attachmentId);
        return annotationOrder(list.filter((a) => CARD_TYPES.includes(a.annotationType))).map(
          payloadOf,
        );
      },
    });

  const handleCreateCard = async (a: Annotation) => {
    try {
      await ipc.createCard({
        workspaceId: requireActiveWorkspaceId(),
        referenceId: referenceId ?? null,
        attachmentId,
        pageId: null,
        annotationId: a.id,
        pageNumber: a.pageNumber,
        quote: a.text || t('readerAnnotationSidebar.annotation'),
        comment: a.comment ?? null,
        color: a.color ?? null,
        citationChip: citationKey ? `@${citationKey}` : null,
        tags: null,
      });
      toast({
        title: t('readerAnnotationSidebar.card_created'),
        description: t('readerAnnotationSidebar.highlight_saved_to_cards_with_source', {
          pageNumber: a.pageNumber,
        }),
      });
    } catch (err) {
      toast({
        title: t('readerAnnotationSidebar.failed_to_create_card'),
        description:
          err instanceof Error ? err.message : t('readerAnnotationSidebar.could_not_save_card'),
        variant: 'danger',
      });
    }
  };

  const handleSendToItemNote = async (a: Annotation) => {
    if (!referenceId) {
      toast({
        title: t('readerAnnotationSidebar.no_item_attached'),
        description: t('readerAnnotationSidebar.this_document_is_not_linked_to'),
        variant: 'danger',
      });
      return;
    }
    try {
      const citeChip = citationKey ? `[@${citationKey}]` : '';
      const deepLink = `notebarn://item/${referenceId}?page=${a.pageNumber}&annotation=${a.id}`;
      const content = `> "${a.text || ''}"\n\n[p. ${a.pageNumber}](${deepLink}) ${citeChip}${a.comment ? `\n\n${a.comment}` : ''}`;
      await ipc.addNote({
        workspaceId: requireActiveWorkspaceId(),
        referenceId,
        title: t('readerAnnotationSidebar.quote_p', { pageNumber: a.pageNumber }),
        content,
      });
      setSendToNoteMenuId(null);
      toast({
        title: t('readerAnnotationSidebar.sent_to_note'),
        description: t('readerAnnotationSidebar.quote_block_with_page_chip_and'),
      });
    } catch (err) {
      toast({
        title: t('readerAnnotationSidebar.failed_to_send_to_note'),
        description:
          err instanceof Error ? err.message : t('readerAnnotationSidebar.could_not_add_note'),
        variant: 'danger',
      });
    }
  };

  const handleSendToPage = async (a: Annotation, pageId: string, pageTitle: string) => {
    try {
      await ipc.createCard({
        workspaceId: requireActiveWorkspaceId(),
        referenceId: referenceId ?? null,
        attachmentId,
        pageId,
        annotationId: a.id,
        pageNumber: a.pageNumber,
        quote: a.text || t('readerAnnotationSidebar.annotation'),
        comment: a.comment ?? null,
        color: a.color ?? null,
        citationChip: citationKey ? `@${citationKey}` : null,
        tags: null,
      });
      setSendToNoteMenuId(null);
      toast({
        title: t('readerAnnotationSidebar.sent_to_page'),
        description: t('readerAnnotationSidebar.highlight_quote_card_attached_to_page', {
          pageTitle,
        }),
      });
    } catch (err) {
      toast({
        title: t('readerAnnotationSidebar.failed_to_send_to_page'),
        description:
          err instanceof Error
            ? err.message
            : t('readerAnnotationSidebar.could_not_save_quote_card'),
        variant: 'danger',
      });
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'underline':
        return <UnderlineIcon className="h-3.5 w-3.5" />;
      case 'note':
        return <MessageSquare className="h-3.5 w-3.5" />;
      case 'area':
        return <Crop className="h-3.5 w-3.5" />;
      case 'ink':
        return <PenTool className="h-3.5 w-3.5" />;
      default:
        return <Highlighter className="h-3.5 w-3.5" />;
    }
  };

  return (
    <div className="flex flex-col h-full w-80 border-l border-border bg-sidebar shrink-0 select-none">
      {/* Marked No AI: the badge says so and the switch changes it */}
      <div className="border-b border-border px-3 py-2 space-y-1.5">
        <NoAiBadge entityType="attachment" entityId={attachmentId} />
        <NoAiToggle
          workspaceId={requireActiveWorkspaceId()}
          entityType="attachment"
          entityId={attachmentId}
          name="This file"
        />
      </div>

      {/* Top Header */}
      <div className="flex h-11 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-1.5 font-medium text-xs text-text">
          <span>{t('readerAnnotationSidebar.annotations')}</span>
          <span className="rounded-full bg-surface px-1.5 py-0.2 text-[10px] text-text-tertiary border border-border">
            {filteredAnnotations.length}
          </span>
        </div>
        <button
          type="button"
          onClick={addAllToCanvas}
          className="ml-auto mr-1 inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-text-secondary hover:bg-hover hover:text-accent transition-colors"
          title={t('reader.add_all_highlights')}
          aria-label={t('reader.add_all_highlights')}
          data-testid="annotation-add-all"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-text-tertiary hover:text-text hover:bg-hover rounded transition-colors"
          title={t('readerAnnotationSidebar.close_sidebar')}
          aria-label={t('readerAnnotationSidebar.close_sidebar')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col border-b border-border p-2 gap-2 bg-surface/50 text-xs">
        {/* Search Filter */}
        <div className="flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1">
          <Search className="h-3 w-3 text-text-tertiary" />
          <input
            type="text"
            placeholder={t('readerAnnotationSidebar.filter_annotations')}
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            className="w-full bg-transparent text-xs text-text placeholder:text-text-tertiary focus:outline-none"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="text-text-tertiary hover:text-text"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Color & Type Filters */}
        <div className="flex items-center justify-between">
          {/* Color Pills */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFilterColor('all')}
              className={`px-1.5 py-0.5 rounded text-[10px] ${
                filterColor === 'all'
                  ? 'bg-accent text-[var(--text-on-accent)] font-medium'
                  : 'text-text-tertiary hover:text-text'
              }`}
            >
              {t('readerAnnotationSidebar.all')}
            </button>
            {(['yellow', 'green', 'blue', 'purple', 'red'] as AnnotationColor[]).map((c) => {
              const theme = ANNOTATION_COLORS[c];
              const isSelected = filterColor === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFilterColor(isSelected ? 'all' : c)}
                  className="flex h-6 w-6 items-center justify-center rounded"
                  title={t('readerAnnotationSidebar.filter_by', { name: theme.name })}
                  aria-label={t('readerAnnotationSidebar.filter_by', { name: theme.name })}
                  aria-pressed={isSelected}
                >
                  <span
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 rounded-full transition-transform ${
                      isSelected ? 'ring-2 ring-accent scale-110' : 'opacity-70'
                    }`}
                    style={{ backgroundColor: theme.hex }}
                  />
                </button>
              );
            })}
          </div>

          {/* Type Select */}
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as AnnotationType | 'all')}
            className="rounded border border-border bg-background px-1 py-0.5 text-[11px] text-text-secondary focus:outline-none"
            aria-label={t('readerAnnotationSidebar.filter_by_type')}
          >
            <option value="all">{t('readerAnnotationSidebar.all_types')}</option>
            <option value="highlight">{t('readerAnnotationSidebar.highlights')}</option>
            <option value="underline">{t('readerAnnotationSidebar.underlines')}</option>
            <option value="note">{t('readerAnnotationSidebar.sticky_notes')}</option>
            <option value="area">{t('readerAnnotationSidebar.area_captures')}</option>
            <option value="ink">{t('readerAnnotationSidebar.ink_strokes')}</option>
          </select>
        </div>
      </div>

      {/* Annotations List */}
      <section
        aria-label={t('readerAnnotationSidebar.annotations')}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area must be reachable by keyboard.
        tabIndex={0}
        className="flex-1 overflow-y-auto p-3 space-y-4"
      >
        {groupedByPage.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-text-tertiary text-xs">
            <Highlighter className="h-8 w-8 mb-2 stroke-[1.2]" />
            <p className="font-medium">{t('readerAnnotationSidebar.no_annotations_yet')}</p>
            <p className="mt-1 text-[11px]">
              {t('readerAnnotationSidebar.select_text_and_press_keys_1')}
            </p>
          </div>
        ) : (
          groupedByPage.map(([pageNumber, pageList]) => (
            <div key={pageNumber} className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary uppercase tracking-wider px-1">
                <span>{t('readerAnnotationSidebar.page', { pageNumber })}</span>
                <span className="text-[10px] text-text-tertiary font-normal">
                  ({pageList.length})
                </span>
              </div>

              <div className="space-y-2">
                {pageList.map((a) => {
                  const isSelected = a.id === activeAnnotationId;
                  const colorKey = (a.color as AnnotationColor) || 'yellow';
                  const theme = ANNOTATION_COLORS[colorKey] ?? ANNOTATION_COLORS.yellow;
                  const isEditing = editingId === a.id;

                  return (
                    <div
                      key={a.id}
                      data-pointer-shortcut
                      draggable={true}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(HIGHLIGHT_DRAG_MIME, JSON.stringify(payloadOf(a)));
                        e.dataTransfer.effectAllowed = 'copyMove';
                      }}
                      onClick={() => onSelectAnnotation(a)}
                      className={`group relative rounded-md border p-2.5 transition-all text-xs cursor-pointer ${
                        isSelected
                          ? 'border-accent bg-accent/5 ring-1 ring-accent shadow-xs'
                          : 'border-border bg-surface hover:border-text-tertiary'
                      }`}
                    >
                      {/* Top Row: Type & Actions */}
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-1.5">
                          <GripVertical className="h-3 w-3 text-text-tertiary/40 group-hover:text-text-tertiary cursor-grab shrink-0" />
                          <span
                            className="flex h-4.5 w-4.5 items-center justify-center rounded text-white text-[10px]"
                            style={{ backgroundColor: theme.hex }}
                          >
                            {getTypeIcon(a.annotationType)}
                          </span>
                          <button
                            type="button"
                            aria-label={t('readerAnnotationSidebar.show_this_on_page', {
                              annotationType: a.annotationType,
                              pageNumber: a.pageNumber,
                            })}
                            className="min-h-6 text-[10px] font-medium text-text-secondary capitalize underline-offset-2 hover:underline"
                          >
                            {a.annotationType}
                          </button>
                        </div>

                        {/* Action buttons (hover visible) */}
                        <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestAddToCanvas({
                                kind: 'source',
                                what: 'highlight',
                                drop: { kind: 'highlight', payload: payloadOf(a) },
                              });
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-accent transition-colors"
                            title={t('reader.add_to_canvas')}
                            aria-label={t('reader.add_to_canvas')}
                            data-testid="annotation-add-to-canvas"
                          >
                            <LayoutGrid className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCreateCard(a);
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-accent transition-colors"
                            title={t('readerAnnotationSidebar.create_card')}
                            aria-label={t('readerAnnotationSidebar.create_card_2')}
                          >
                            <BookmarkPlus className="h-3 w-3" />
                          </button>
                          {a.text?.trim() ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setStudyCardFor(a);
                              }}
                              className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-accent transition-colors"
                              title={t('study.make_card')}
                              aria-label={t('study.make_card')}
                              data-testid="annotation-make-study-card"
                            >
                              <GraduationCap className="h-3 w-3" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSendToNoteMenuId(sendToNoteMenuId === a.id ? null : a.id);
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text transition-colors"
                            title={t('readerAnnotationSidebar.send_to_note')}
                            aria-label={t('readerAnnotationSidebar.send_to_note_2')}
                          >
                            <FileText className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyDeepLink(a);
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text transition-colors"
                            title={t('readerAnnotationSidebar.copy_deep_link')}
                            aria-label={t('readerAnnotationSidebar.copy_deep_link_2')}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStartEdit(a);
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-text transition-colors"
                            title={t('readerAnnotationSidebar.edit_comment')}
                            aria-label={t('readerAnnotationSidebar.edit_comment_2')}
                          >
                            <Edit2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAnnotation(a.id);
                            }}
                            className="p-1 hover:bg-hover rounded text-text-tertiary hover:text-danger transition-colors"
                            title={t('readerAnnotationSidebar.delete_annotation')}
                            aria-label={t('readerAnnotationSidebar.delete_annotation_2')}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Send to note popover dropdown */}
                      {sendToNoteMenuId === a.id && (
                        <div
                          className="mb-2 rounded-md border border-border bg-background p-2 text-xs shadow-md space-y-1.5 z-20"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="font-semibold text-[10px] text-text-tertiary uppercase tracking-wider">
                            {t('readerAnnotationSidebar.send_to_note_2')}
                          </div>
                          {referenceId && (
                            <button
                              type="button"
                              onClick={() => handleSendToItemNote(a)}
                              className="w-full text-left px-2 py-1 rounded hover:bg-hover text-text flex items-center justify-between text-xs"
                            >
                              <span>{t('readerAnnotationSidebar.item_default_note')}</span>
                              <span className="text-[10px] text-text-tertiary">
                                {t('readerAnnotationSidebar.quote_block')}
                              </span>
                            </button>
                          )}
                          {pages.length > 0 && (
                            <div className="border-t border-border pt-1">
                              <div className="text-[10px] text-text-tertiary px-1 mb-1">
                                {t('readerAnnotationSidebar.workspace_pages')}
                              </div>
                              <div className="max-h-28 overflow-y-auto space-y-0.5">
                                {pages.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => handleSendToPage(a, p.id, p.title)}
                                    className="w-full text-left px-2 py-0.5 rounded hover:bg-hover text-text-secondary text-[11px] truncate block"
                                  >
                                    {p.icon || '📄'}{' '}
                                    {p.title || t('readerAnnotationSidebar.untitled')}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Quoted Text (if any) */}
                      {a.text && (
                        <blockquote
                          className="border-l-2 pl-2 py-0.5 mb-1.5 text-text italic line-clamp-3"
                          style={{ borderColor: theme.hex }}
                        >
                          "{a.text}"
                        </blockquote>
                      )}

                      {/* Area capture representation */}
                      {a.annotationType === 'area' && !a.text && (
                        <div className="flex items-center gap-1 text-[11px] text-text-secondary italic mb-1.5">
                          <Crop className="h-3 w-3 text-text-tertiary" />
                          <span>{t('readerAnnotationSidebar.figure_area_bounding_box')}</span>
                        </div>
                      )}

                      {/* Ink representation */}
                      {a.annotationType === 'ink' && (
                        <div className="flex items-center gap-1 text-[11px] text-text-secondary italic mb-1.5">
                          <PenTool className="h-3 w-3 text-text-tertiary" />
                          <span>{t('readerAnnotationSidebar.freehand_ink_sketch')}</span>
                        </div>
                      )}

                      {/* User Comment Note */}
                      {isEditing ? (
                        <div
                          className="mt-2 space-y-1.5 pt-1 border-t border-border"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <textarea
                            value={editComment}
                            onChange={(e) => setEditComment(e.target.value)}
                            placeholder={t('readerAnnotationSidebar.add_your_note_thought')}
                            rows={2}
                            className="w-full rounded border border-border bg-background p-1.5 text-xs text-text focus:border-accent focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2 py-0.5 rounded text-[11px] text-text-tertiary hover:bg-hover"
                            >
                              {t('readerAnnotationSidebar.cancel')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(a.id)}
                              className="flex items-center gap-1 px-2 py-0.5 rounded bg-accent text-[var(--text-on-accent)] text-[11px] font-medium"
                            >
                              <Check className="h-3 w-3" />
                              <span>{t('readerAnnotationSidebar.save')}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        a.comment && (
                          <div className="mt-1 rounded bg-background/80 p-1.5 text-text border border-border/50 text-[11px]">
                            {a.comment}
                          </div>
                        )
                      )}

                      {/* Timestamp */}
                      <div className="mt-1.5 text-[9px] text-text-tertiary">
                        {new Date(a.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </section>

      {studyCardFor ? (
        <MakeCardDialog
          open
          onOpenChange={(open) => {
            if (!open) setStudyCardFor(null);
          }}
          workspaceId={studyCardFor.workspaceId}
          annotationId={studyCardFor.id}
          highlightText={studyCardFor.text ?? ''}
          pageNumber={studyCardFor.pageNumber}
        />
      ) : null}
    </div>
  );
};

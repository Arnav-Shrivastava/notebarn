// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { parseLocator } from '@notebarn/citations';
import type { Annotation, Attachment, ItemDetail, NoticeNature } from '@notebarn/core';
import {
  BookOpen,
  ExternalLink,
  Highlighter,
  OctagonAlert,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { type MessageKey, t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import type { ReferenceState } from '../../../lib/referenceStore';
import type { CitationAttrs } from './CitationNode';

interface CitationHoverCardProps {
  anchor: HTMLElement;
  reference: ReferenceState;
  attrs: CitationAttrs;
  editable: boolean;
  sticky: boolean;
  onStickyChange: (sticky: boolean) => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onClose: () => void;
  onUpdateAttrs: (patch: Partial<CitationAttrs>) => void;
  onRemove: () => void;
  onOpenItem: () => void;
  /** The most serious open retraction notice for this paper, when there is one. */
  notice?: NoticeNature;
  onOpenPdf?: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
}

function authorLine(detail: ItemDetail): string {
  return detail.creators
    .filter((c) => c.creatorType === 'author')
    .map((c) => c.literalName || [c.firstName, c.lastName].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ');
}

function pdfAttachments(detail: ItemDetail): Attachment[] {
  return detail.attachments.filter((a) => !a.deletedAt && a.mimeType === 'application/pdf');
}

export function CitationHoverCard({
  anchor,
  reference,
  attrs,
  editable,
  sticky,
  onStickyChange,
  onPointerEnter,
  onPointerLeave,
  onClose,
  onUpdateAttrs,
  onRemove,
  onOpenItem,
  notice,
  onOpenPdf,
}: CitationHoverCardProps) {
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const [pinOpen, setPinOpen] = React.useState(false);
  const [pageInput, setPageInput] = React.useState(attrs.locator ?? '');
  const [highlights, setHighlights] = React.useState<
    Array<Annotation & { attachment: Attachment }>
  >([]);

  React.useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const width = 340;
    setPosition({
      top: Math.min(rect.bottom + 6, window.innerHeight - 260),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    });
  }, [anchor]);

  const detail = reference.status === 'ready' ? reference.detail : null;

  React.useEffect(() => {
    if (!pinOpen || !detail) return;
    let cancelled = false;
    (async () => {
      const found: Array<Annotation & { attachment: Attachment }> = [];
      for (const attachment of pdfAttachments(detail)) {
        try {
          const list = await ipc.listAnnotations(attachment.id);
          for (const a of list) found.push({ ...a, attachment });
        } catch (err) {
          console.error('Failed to list highlights for pinning:', err);
        }
      }
      if (!cancelled) setHighlights(found);
    })();
    return () => {
      cancelled = true;
    };
  }, [pinOpen, detail]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!position) return null;

  const openPdf = (attachment: Attachment, pageNumber?: number, annotationId?: string) => {
    if (!detail) return;
    onOpenPdf?.(
      attachment.id,
      detail.reference.id,
      detail.reference.title,
      pageNumber,
      annotationId,
    );
  };

  const applyPage = () => {
    const parsed = parseLocator(pageInput);
    if (!parsed) return;
    const pageNumber = Number.parseInt(parsed.replace(/\D*(\d+).*/, '$1'), 10);
    onUpdateAttrs({ locator: parsed, pageNumber, annotationId: null, attachmentId: null });
    onStickyChange(false);
    setPinOpen(false);
  };

  const content = (
    <div
      role="dialog"
      aria-label={t('citationHoverCard.reference_details')}
      data-testid="citation-hover-card"
      style={{ top: position.top, left: position.left }}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
      className="fixed z-50 w-[340px] rounded-lg border border-border bg-surface p-3 text-xs text-text-primary shadow-xl select-text"
    >
      {reference.status === 'loading' && (
        <p className="text-text-tertiary">{t('citationHoverCard.loading_reference')}</p>
      )}

      {reference.status === 'missing' && (
        <div className="space-y-2">
          <p className="font-semibold text-amber-800 dark:text-amber-300">
            {t('citationHoverCard.missing_reference')}
          </p>
          <p className="text-text-secondary leading-relaxed">
            {t('citationHoverCard.this_reference_is_no_longer_in', {
              fallbackLabel: attrs.fallbackLabel,
            })}
          </p>
          {editable && (
            <button
              type="button"
              onClick={onRemove}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-hover"
            >
              <Trash2 className="h-3 w-3" aria-hidden /> {t('citationHoverCard.remove_citation')}
            </button>
          )}
        </div>
      )}

      {detail && (
        <div className="space-y-2">
          <div>
            {notice ? (
              <p
                className="mb-1 flex items-start gap-1 text-text-primary"
                data-testid="citation-notice-text"
              >
                <OctagonAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                <span>
                  <strong>{t(`retraction.chip_${notice}` as MessageKey)}.</strong>{' '}
                  {t('retraction.chip_help')}
                </span>
              </p>
            ) : null}
            <p className="font-semibold leading-snug text-text-primary">{detail.reference.title}</p>
            {authorLine(detail) && (
              <p className="mt-0.5 text-text-secondary">{authorLine(detail)}</p>
            )}
            <p className="mt-0.5 text-text-tertiary">
              {[detail.reference.publicationTitle, detail.reference.date?.slice(0, 4)]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {detail.reference.citationKey && (
              <p
                className="mt-0.5 font-mono text-[11px] text-text-tertiary"
                data-testid="citation-key"
              >
                @{detail.reference.citationKey}
              </p>
            )}
            {detail.reference.doi && (
              <p className="mt-0.5 font-mono text-[11px] text-text-tertiary">
                DOI {detail.reference.doi}
              </p>
            )}
          </div>

          {(attrs.locator || attrs.annotationId) && (
            <p className="flex items-center gap-1.5 text-text-secondary">
              <Pin className="h-3 w-3" aria-hidden />
              {t('citationHoverCard.pinned_to')}{' '}
              {attrs.locator ?? t('citationHoverCard.a_highlight')}
              {attrs.annotationId ? t('citationHoverCard.highlight') : ''}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {pdfAttachments(detail)[0] && (
              <button
                type="button"
                data-testid="citation-open-pdf"
                onClick={() => {
                  const pdfs = pdfAttachments(detail);
                  const attachment = pdfs.find((a) => a.id === attrs.attachmentId) ?? pdfs[0];
                  if (attachment) {
                    openPdf(
                      attachment,
                      attrs.pageNumber ?? undefined,
                      attrs.annotationId ?? undefined,
                    );
                  }
                }}
                className="inline-flex items-center gap-1 rounded bg-accent px-2 py-1 font-medium text-[var(--text-on-accent)] hover:opacity-90"
              >
                <BookOpen className="h-3 w-3" aria-hidden />
                {attrs.annotationId
                  ? t('citationHoverCard.open_at_highlight')
                  : t('citationHoverCard.open_pdf')}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenItem}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-hover"
            >
              <ExternalLink className="h-3 w-3" aria-hidden />{' '}
              {t('citationHoverCard.open_reference')}
            </button>
            {editable && (
              <button
                type="button"
                data-testid="citation-pin-toggle"
                onClick={() => {
                  const next = !pinOpen;
                  setPinOpen(next);
                  onStickyChange(next);
                }}
                aria-expanded={pinOpen}
                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-hover"
              >
                <Pin className="h-3 w-3" aria-hidden />{' '}
                {t('citationHoverCard.pin_page_or_highlight')}
              </button>
            )}
          </div>

          {pinOpen && editable && (
            <div className="space-y-2 rounded-md border border-border bg-page p-2">
              <label className="flex items-center gap-2">
                <span className="text-text-secondary">{t('citationHoverCard.page')}</span>
                <input
                  data-testid="citation-pin-page"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyPage();
                    }
                  }}
                  placeholder={t('citationHoverCard.14_or_14_16')}
                  className="min-w-0 flex-1 rounded border border-border bg-surface px-1.5 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                />
                <button
                  type="button"
                  onClick={applyPage}
                  disabled={!parseLocator(pageInput)}
                  className="rounded border border-border px-2 py-1 hover:bg-hover disabled:opacity-50"
                >
                  {t('citationHoverCard.pin')}
                </button>
              </label>
              {highlights.length > 0 && (
                <ul
                  className="max-h-28 space-y-1 overflow-y-auto"
                  aria-label={t('citationHoverCard.highlights_to_pin')}
                >
                  {highlights.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        data-testid="citation-pin-highlight"
                        onClick={() => {
                          onUpdateAttrs({
                            annotationId: h.id,
                            attachmentId: h.attachmentId,
                            pageNumber: h.pageNumber,
                            locator: `p. ${h.pageNumber}`,
                          });
                          setPinOpen(false);
                          onStickyChange(false);
                        }}
                        className="flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-left hover:bg-hover"
                      >
                        <Highlighter className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                        <span className="line-clamp-2">
                          <span className="font-medium">
                            {t('citationHoverCard.p', { pageNumber: h.pageNumber })}
                          </span>{' '}
                          {h.text ?? h.comment ?? t('citationHoverCard.highlight_2')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {(attrs.locator || attrs.annotationId) && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAttrs({
                      locator: null,
                      annotationId: null,
                      attachmentId: null,
                      pageNumber: null,
                    });
                    setPageInput('');
                    setPinOpen(false);
                    onStickyChange(false);
                  }}
                  className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary"
                >
                  <PinOff className="h-3 w-3" aria-hidden /> {t('citationHoverCard.remove_pin')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {sticky && <span className="sr-only">{t('citationHoverCard.press_escape_to_close')}</span>}
    </div>
  );

  return createPortal(content, document.body);
}

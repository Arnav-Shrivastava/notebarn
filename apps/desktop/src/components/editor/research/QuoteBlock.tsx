// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { AlertTriangle, BookOpen } from 'lucide-react';
import * as React from 'react';
import { shortLabel } from '../../../lib/citationLabel';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { useReference } from '../../../lib/referenceStore';
import { ANNOTATION_COLORS, type AnnotationColor } from '../../reader/types';
import { useEditorHost } from '../EditorHostContext';

export interface QuoteAttrs {
  cardId: string | null;
  annotationId: string | null;
  referenceId: string | null;
  attachmentId: string | null;
  pageNumber: number | null;
  color: string;
  quote: string;
  comment: string | null;
}

export const ANNOTATIONS_CHANGED_EVENT = 'notebarn:annotations-changed';

/** True when the quoted highlight no longer exists. The quote text is always kept on the block. */
function useSourceMissing(attrs: QuoteAttrs): boolean {
  const [missing, setMissing] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    // The highlight is the source of truth; the highlight card only mirrors its state.
    const check = async () => {
      if (!attrs.annotationId) {
        if (!cancelled) setMissing(false);
        return;
      }
      try {
        await ipc.getAnnotation(attrs.annotationId);
        if (!cancelled) setMissing(false);
      } catch {
        if (!cancelled) setMissing(true);
      }
    };

    void check();
    window.addEventListener(ANNOTATIONS_CHANGED_EVENT, check);
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      window.removeEventListener(ANNOTATIONS_CHANGED_EVENT, check);
      window.removeEventListener('focus', check);
    };
  }, [attrs.annotationId]);

  return missing;
}

function QuoteView({ node, editor, updateAttributes }: NodeViewProps) {
  const attrs = node.attrs as QuoteAttrs;
  const host = useEditorHost();
  const reference = useReference(attrs.referenceId ?? '');
  const sourceMissing = useSourceMissing(attrs);

  const color = ANNOTATION_COLORS[(attrs.color as AnnotationColor) ?? 'yellow']
    ? (attrs.color as AnnotationColor)
    : 'yellow';
  const palette = ANNOTATION_COLORS[color];

  const referenceMissing = Boolean(attrs.referenceId) && reference.status === 'missing';
  const chipLabel =
    attrs.referenceId && reference.status === 'ready' ? shortLabel(reference.source) : null;

  const openPdf = () => {
    if (!attrs.attachmentId || !attrs.referenceId) return;
    const title = reference.status === 'ready' ? reference.detail.reference.title : 'PDF Reader';
    host.onOpenPdf?.(
      attrs.attachmentId,
      attrs.referenceId,
      title,
      attrs.pageNumber ?? undefined,
      attrs.annotationId ?? undefined,
    );
  };

  return (
    <NodeViewWrapper
      data-testid="quote-block"
      data-source-missing={sourceMissing ? 'true' : 'false'}
      className="quote-block my-3 rounded-r-md py-2 pl-3 pr-3 text-sm"
      style={{ borderLeft: `4px solid ${palette.hex}`, background: palette.bg }}
    >
      <blockquote
        data-testid="quote-text"
        className="m-0 border-0 p-0 text-[0.95em] italic leading-relaxed text-text-primary"
      >
        {attrs.quote}
      </blockquote>

      <div
        className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] not-italic"
        contentEditable={false}
      >
        {attrs.referenceId && (
          <button
            type="button"
            data-testid="quote-source-chip"
            onClick={() => host.onOpenItem?.(attrs.referenceId ?? '')}
            className={`inline-flex items-center rounded px-1.5 py-0.5 font-medium ${
              referenceMissing
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'bg-surface/80 text-accent hover:bg-surface'
            }`}
          >
            {referenceMissing
              ? t('quoteBlock.missing_reference')
              : (chipLabel ?? t('quoteBlock.loading'))}
          </button>
        )}
        {attrs.pageNumber && (
          <button
            type="button"
            data-testid="quote-page-chip"
            onClick={openPdf}
            disabled={!attrs.attachmentId || sourceMissing}
            title={
              sourceMissing
                ? t('quoteBlock.the_original_highlight_was_deleted')
                : t('quoteBlock.open_at_this_highlight')
            }
            className="inline-flex items-center gap-1 rounded bg-surface/80 px-1.5 py-0.5 font-medium text-text-secondary hover:text-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <BookOpen className="h-3 w-3" aria-hidden />{' '}
            {t('quoteBlock.p', { pageNumber: attrs.pageNumber })}
          </button>
        )}
        {sourceMissing && (
          <span
            data-testid="quote-source-missing"
            className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300"
            title={t('quoteBlock.the_original_highlight_was_deleted_the')}
          >
            <AlertTriangle className="h-3 w-3" aria-hidden /> {t('quoteBlock.source_missing')}
          </span>
        )}
      </div>

      {(attrs.comment || editor.isEditable) && (
        <input
          type="text"
          aria-label={t('quoteBlock.comment_on_quote')}
          value={attrs.comment ?? ''}
          readOnly={!editor.isEditable}
          placeholder={t('quoteBlock.add_a_comment')}
          onChange={(e) => updateAttributes({ comment: e.target.value || null })}
          className="mt-1.5 w-full bg-transparent text-xs text-text-secondary placeholder:text-text-tertiary focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        />
      )}
    </NodeViewWrapper>
  );
}

function attr(name: string, htmlName: string, fallback: string | number | null = null) {
  return {
    default: fallback,
    parseHTML: (el: HTMLElement) => el.getAttribute(htmlName) ?? fallback,
    renderHTML: (attrs: Record<string, unknown>) => {
      const value = attrs[name];
      return value === null || value === undefined || value === ''
        ? {}
        : { [htmlName]: String(value) };
    },
  };
}

export const QuoteBlock = Node.create({
  name: 'quoteBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      cardId: attr('cardId', 'data-card-id'),
      annotationId: attr('annotationId', 'data-annotation-id'),
      referenceId: attr('referenceId', 'data-reference-id'),
      attachmentId: attr('attachmentId', 'data-attachment-id'),
      pageNumber: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const raw = el.getAttribute('data-page-number');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.pageNumber ? { 'data-page-number': String(attrs.pageNumber) } : {},
      },
      color: attr('color', 'data-color', 'yellow'),
      quote: attr('quote', 'data-quote', ''),
      comment: attr('comment', 'data-comment'),
    };
  },

  parseHTML() {
    return [{ tag: 'blockquote[data-type="research-quote"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'blockquote',
      mergeAttributes(HTMLAttributes, { 'data-type': 'research-quote' }),
      node.attrs.quote,
    ];
  },

  renderText({ node }) {
    return `“${node.attrs.quote}”`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(QuoteView);
  },
});

export interface HighlightDragPayload {
  annotationId?: string | null;
  attachmentId?: string | null;
  referenceId?: string | null;
  pageNumber?: number | null;
  text?: string | null;
  comment?: string | null;
  color?: string | null;
  citationKey?: string | null;
}

export const HIGHLIGHT_DRAG_MIME = 'application/notebarn-highlight';

/**
 * Stores a highlight card for the dropped/selected highlight (so the library keeps tracking the
 * source) and returns attrs for a quote block.
 */
export async function createQuoteAttrs(
  workspaceId: string,
  pageId: string,
  payload: HighlightDragPayload,
): Promise<QuoteAttrs> {
  const quote = payload.text?.trim() || t('quoteBlock.highlight');
  let cardId: string | null = null;
  try {
    const card = await ipc.createCard({
      workspaceId,
      referenceId: payload.referenceId ?? null,
      attachmentId: payload.attachmentId ?? null,
      pageId,
      annotationId: payload.annotationId ?? null,
      pageNumber: payload.pageNumber ?? 1,
      quote,
      comment: payload.comment ?? null,
      color: payload.color ?? 'yellow',
      citationChip: payload.citationKey ? `@${payload.citationKey}` : null,
      tags: null,
    });
    cardId = card.id;
  } catch (err) {
    console.error('Failed to store highlight card for quote block:', err);
  }
  return {
    cardId,
    annotationId: payload.annotationId ?? null,
    referenceId: payload.referenceId ?? null,
    attachmentId: payload.attachmentId ?? null,
    pageNumber: payload.pageNumber ?? null,
    color: payload.color ?? 'yellow',
    quote,
    comment: payload.comment ?? null,
  };
}

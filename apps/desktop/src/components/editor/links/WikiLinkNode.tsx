// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { LayoutGrid } from '@notebarn/ui';
import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { AlertTriangle, BookOpen, FileText, Quote } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  requestOpenCanvas,
  useCanvas,
  useCanvasDirectoryLoaded,
} from '../../../lib/canvasDirectory';
import { suggestPages, usePage } from '../../../lib/entityDirectory';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { useReference } from '../../../lib/referenceStore';
import { useEditorHost } from '../EditorHostContext';

export type WikiLinkTargetType = 'page' | 'reference' | 'highlight_card' | 'canvas';

export interface WikiLinkAttrs {
  targetId: string;
  targetType: WikiLinkTargetType;
  /** Title at the time the link was created or last seen; only a fallback for tombstones. */
  label: string;
  variant: 'link' | 'mention';
  /** For a link to a paper: the page of its PDF the link opens at (saved AI help cites pages). */
  page?: number | null;
}

interface ResolvedTarget {
  state: 'loading' | 'ok' | 'broken';
  title: string;
}

/** Looks up a highlight card once and re-checks when annotations change. */
function useCardTarget(cardId: string, enabled: boolean): ResolvedTarget {
  const [resolved, setResolved] = React.useState<ResolvedTarget>({ state: 'loading', title: '' });

  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    ipc
      .getCard(cardId)
      .then((card) => {
        if (!cancelled) setResolved({ state: 'ok', title: card.quote.slice(0, 60) });
      })
      .catch(() => {
        if (!cancelled) setResolved({ state: 'broken', title: '' });
      });
    return () => {
      cancelled = true;
    };
  }, [cardId, enabled]);

  return resolved;
}

function useResolvedTarget(attrs: WikiLinkAttrs): ResolvedTarget {
  const page = usePage(attrs.targetType === 'page' ? attrs.targetId : '');
  const reference = useReference(attrs.targetType === 'reference' ? attrs.targetId : '');
  const card = useCardTarget(attrs.targetId, attrs.targetType === 'highlight_card');
  const canvas = useCanvas(attrs.targetType === 'canvas' ? attrs.targetId : '');
  const canvasesLoaded = useCanvasDirectoryLoaded();

  switch (attrs.targetType) {
    case 'page':
      return page
        ? { state: 'ok', title: page.title || t('wikiLinkNode.untitled') }
        : { state: 'broken', title: '' };
    case 'reference':
      if (reference.status === 'ready') {
        return { state: 'ok', title: reference.detail.reference.title };
      }
      return { state: reference.status === 'missing' ? 'broken' : 'loading', title: '' };
    case 'highlight_card':
      return card;
    case 'canvas':
      if (canvas) return { state: 'ok', title: canvas.name };
      return { state: canvasesLoaded ? 'broken' : 'loading', title: '' };
    default:
      return { state: 'ok', title: attrs.label };
  }
}

function TargetIcon({ type }: { type: WikiLinkTargetType }) {
  const className = 'h-3 w-3 shrink-0';
  if (type === 'reference') return <BookOpen className={className} aria-hidden />;
  if (type === 'highlight_card') return <Quote className={className} aria-hidden />;
  if (type === 'canvas') return <LayoutGrid className={className} aria-hidden />;
  return <FileText className={className} aria-hidden />;
}

interface BrokenCardProps {
  anchor: HTMLElement;
  attrs: WikiLinkAttrs;
  editable: boolean;
  onRelink: (page: { id: string; title: string }) => void;
  onRemove: () => void;
  onClose: () => void;
}

function BrokenLinkCard({ anchor, attrs, editable, onRelink, onRemove, onClose }: BrokenCardProps) {
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const suggestions = React.useMemo(
    () => (attrs.targetType === 'page' ? suggestPages(attrs.label, attrs.targetId) : []),
    [attrs.label, attrs.targetId, attrs.targetType],
  );

  React.useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    setPosition({
      top: Math.min(rect.bottom + 6, window.innerHeight - 220),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 320)),
    });
  }, [anchor]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!position) return null;

  return createPortal(
    <div
      role="dialog"
      aria-label={t('wikiLinkNode.broken_link')}
      data-testid="broken-link-card"
      style={{ top: position.top, left: position.left }}
      className="fixed z-50 w-[300px] space-y-2 rounded-lg border border-border bg-surface p-3 text-xs shadow-xl"
    >
      <p className="font-semibold text-amber-800 dark:text-amber-300">
        {attrs.targetType === 'page'
          ? t('wikiLinkNode.this_page_was_deleted')
          : attrs.targetType === 'canvas'
            ? t('wikiLinkNode.this_canvas_was_deleted')
            : t('wikiLinkNode.this_link_no_longer_works')}
      </p>
      <p className="leading-relaxed text-text-secondary">
        {t('wikiLinkNode.could_not_be_found_restore_it', { label: attrs.label })}
      </p>
      {suggestions.length > 0 && (
        <ul className="space-y-1" aria-label={t('wikiLinkNode.suggested_pages')}>
          {suggestions.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                data-testid="broken-link-suggestion"
                disabled={!editable}
                onClick={() => onRelink({ id: page.id, title: page.title })}
                className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-hover disabled:opacity-50"
              >
                <FileText className="h-3 w-3" aria-hidden />{' '}
                {t('wikiLinkNode.relink_to', { title: page.title })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <button
          type="button"
          onClick={onRemove}
          className="rounded border border-border px-2 py-1 hover:bg-hover"
        >
          {t('wikiLinkNode.replace_with_plain_text')}
        </button>
      )}
    </div>,
    document.body,
  );
}

function WikiLinkView({ node, editor, updateAttributes, getPos }: NodeViewProps) {
  const attrs = node.attrs as WikiLinkAttrs;
  const host = useEditorHost();
  const target = useResolvedTarget(attrs);
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [cardOpen, setCardOpen] = React.useState(false);

  // Keep the stored title in step with the target so tombstones, exports and the link index
  // always carry the current name. Display never depends on this; it reads the live title.
  React.useEffect(() => {
    if (
      target.state === 'ok' &&
      target.title &&
      target.title !== attrs.label &&
      editor.isEditable
    ) {
      updateAttributes({ label: target.title });
    }
  }, [target.state, target.title, attrs.label, editor.isEditable, updateAttributes]);

  const broken = target.state === 'broken';
  const shown = broken || !target.title ? attrs.label : target.title;
  const withPage =
    attrs.page && attrs.targetType === 'reference' && !broken
      ? `${shown}, p. ${attrs.page}`
      : shown;

  // A link with a page opens the paper's PDF there; a paper with no PDF opens as an item.
  const openAtPage = (page: number) => {
    void ipc.getItem(attrs.targetId).then((item) => {
      const pdf = item?.attachments.find(
        (a) => a.attachmentType === 'pdf' || a.mimeType === 'application/pdf',
      );
      if (pdf) host.onOpenPdf?.(pdf.id, attrs.targetId, item.reference.title || shown, page);
      else host.onOpenItem?.(attrs.targetId);
    });
  };

  const open = () => {
    if (broken) {
      setCardOpen(true);
      return;
    }
    if (attrs.targetType === 'page') host.onOpenPage?.(attrs.targetId);
    else if (attrs.targetType === 'reference' && attrs.page) openAtPage(attrs.page);
    else if (attrs.targetType === 'reference') host.onOpenItem?.(attrs.targetId);
    else if (attrs.targetType === 'canvas') requestOpenCanvas(attrs.targetId);
    else if (attrs.targetType === 'highlight_card') {
      void ipc.getCard(attrs.targetId).then((card) => {
        if (card.attachmentId && card.referenceId) {
          host.onOpenPdf?.(
            card.attachmentId,
            card.referenceId,
            card.quote.slice(0, 30),
            card.pageNumber,
            card.annotationId ?? undefined,
          );
        }
      });
    }
  };

  const replaceWithText = () => {
    const pos = getPos();
    if (pos === undefined) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: pos, to: pos + node.nodeSize }, attrs.label)
      .run();
  };

  return (
    <NodeViewWrapper as="span" className="wikilink">
      <span
        ref={setAnchor}
        role="link"
        tabIndex={0}
        data-testid="wikilink"
        data-target-id={attrs.targetId}
        data-target-type={attrs.targetType}
        data-broken={broken ? 'true' : 'false'}
        aria-label={
          broken
            ? t('wikiLinkNode.broken_link_2', { label: attrs.label })
            : t('wikiLinkNode.link_to', { withPage })
        }
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            open();
          } else if (e.key === 'Escape') {
            setCardOpen(false);
          }
        }}
        onFocus={() => broken && setCardOpen(true)}
        className={`inline-flex cursor-pointer items-center gap-1 rounded px-0.5 align-baseline underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
          broken ? 'bg-amber-500/15 text-amber-800 line-through dark:text-amber-300' : 'text-accent'
        }`}
      >
        {broken ? (
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
        ) : (
          <TargetIcon type={attrs.targetType} />
        )}
        <span data-testid="wikilink-text">{withPage}</span>
        {broken && (
          <span className="rounded bg-amber-500/25 px-1 text-[0.75em] font-semibold no-underline">
            {t('wikiLinkNode.deleted')}
          </span>
        )}
      </span>
      {cardOpen && anchor && (
        <BrokenLinkCard
          anchor={anchor}
          attrs={attrs}
          editable={editor.isEditable}
          onClose={() => setCardOpen(false)}
          onRelink={(page) => {
            updateAttributes({ targetId: page.id, targetType: 'page', label: page.title });
            setCardOpen(false);
          }}
          onRemove={replaceWithText}
        />
      )}
    </NodeViewWrapper>
  );
}

export const WikiLinkNode = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-target-id') ?? '',
        renderHTML: (attrs) => ({ 'data-target-id': attrs.targetId }),
      },
      targetType: {
        default: 'page',
        parseHTML: (el) => el.getAttribute('data-target-type') ?? 'page',
        renderHTML: (attrs) => ({ 'data-target-type': attrs.targetType }),
      },
      label: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-label') ?? el.textContent ?? '',
        renderHTML: (attrs) => ({ 'data-label': attrs.label }),
      },
      page: {
        default: null,
        parseHTML: (el) => {
          const page = Number.parseInt(el.getAttribute('data-page') ?? '', 10);
          return Number.isFinite(page) && page > 0 ? page : null;
        },
        renderHTML: (attrs) => (attrs.page ? { 'data-page': String(attrs.page) } : {}),
      },
      variant: {
        default: 'link',
        parseHTML: (el) => el.getAttribute('data-variant') ?? 'link',
        renderHTML: (attrs) => ({ 'data-variant': attrs.variant }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="wikilink"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'wikilink' }), node.attrs.label];
  },

  renderText({ node }) {
    return `[[${node.attrs.label}]]`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView, { as: 'span' });
  },
});

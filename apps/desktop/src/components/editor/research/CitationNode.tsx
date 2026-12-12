// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { NoticeNature } from '@notebarn/core';
import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { AlertTriangle, Highlighter, OctagonAlert } from 'lucide-react';
import * as React from 'react';
import { runsText } from '../../../lib/citationRender';
import { type MessageKey, t } from '../../../lib/i18n';
import { useReference } from '../../../lib/referenceStore';
import { useOpenRetractionNotice } from '../../../lib/retractionNotices';
import { Runs } from '../../citations/Runs';
import { useEditorHost } from '../EditorHostContext';
import { CitationHoverCard } from './CitationHoverCard';
import { useCitationText } from './pageCitations';
import { getResearchIndex } from './researchIndex';

export interface CitationAttrs {
  referenceId: string;
  locator: string | null;
  annotationId: string | null;
  attachmentId: string | null;
  pageNumber: number | null;
  /** Author-year text captured at insert time so the citation stays readable if the source is deleted. */
  fallbackLabel: string;
}

const HOVER_DELAY_MS = 250;
const LEAVE_DELAY_MS = 150;

function CitationChip({ node, editor, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const attrs = node.attrs as CitationAttrs;
  const host = useEditorHost();
  const { runs, mergedInto, kind } = useCitationText(editor, host.workspaceId, getPos, {
    referenceId: attrs.referenceId,
    locator: attrs.locator,
  });
  // A duplicate that was merged away is now the reference it was merged into.
  const referenceId = mergedInto ?? attrs.referenceId;
  const reference = useReference(referenceId);
  const notice: NoticeNature | undefined = useOpenRetractionNotice(
    reference.status === 'ready' ? reference.detail.reference.workspaceId : undefined,
    referenceId,
  );
  const chipRef = React.useRef<HTMLSpanElement>(null);
  const [cardOpen, setCardOpen] = React.useState(false);
  const [sticky, setSticky] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const openSoon = () => {
    clearTimer();
    timer.current = setTimeout(() => setCardOpen(true), HOVER_DELAY_MS);
  };

  const closeSoon = () => {
    clearTimer();
    if (sticky) return;
    timer.current = setTimeout(() => setCardOpen(false), LEAVE_DELAY_MS);
  };

  const isMissing = reference.status === 'missing';
  const shown = isMissing ? null : runs;
  let label = shown ? runsText(shown) : attrs.fallbackLabel || t('citationNode.citation');
  // A footnote style writes its text at the foot of the exported page, not in the sentence.
  const note = shown && kind === 'note' ? label : null;
  if (note) {
    const pos = getPos();
    const at = pos === undefined ? undefined : getResearchIndex(editor).citationAt.get(pos);
    label = at === undefined ? t('citationNode.note_2') : t('citationNode.note', { value: at + 1 });
  }

  const handleActivate = () => {
    if (isMissing) {
      setCardOpen(true);
      return;
    }
    host.onOpenItem?.(referenceId);
  };

  return (
    <NodeViewWrapper as="span" className="citation-node">
      <span
        ref={chipRef}
        role="button"
        tabIndex={0}
        data-testid="citation-chip"
        data-reference-id={attrs.referenceId}
        data-missing={isMissing ? 'true' : 'false'}
        data-pinned={attrs.annotationId ? 'true' : 'false'}
        aria-haspopup="dialog"
        data-notice={notice ?? undefined}
        title={note ?? undefined}
        aria-label={
          isMissing
            ? t('citationNode.missing_reference', { fallbackLabel: attrs.fallbackLabel })
            : t('citationNode.citation_press_enter_to_open_the', {
                value: note ?? label,
                value2: notice ? ` ${t(`retraction.chip_${notice}` as MessageKey)}.` : '',
              })
        }
        onMouseEnter={openSoon}
        onMouseLeave={closeSoon}
        onFocus={() => setCardOpen(true)}
        onBlur={closeSoon}
        onClick={handleActivate}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleActivate();
          } else if (e.key === 'Escape') {
            setCardOpen(false);
            setSticky(false);
          }
        }}
        className={`citation-chip inline-flex cursor-pointer items-center gap-1 rounded px-1 text-[0.92em] leading-snug align-baseline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
          isMissing
            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
            : 'bg-accent/10 text-accent hover:bg-accent/20'
        }`}
      >
        {isMissing && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
        {!isMissing && attrs.annotationId && (
          <Highlighter className="h-3 w-3 shrink-0" aria-hidden />
        )}
        <span data-testid="citation-text">{shown && !note ? <Runs runs={shown} /> : label}</span>
        {isMissing && (
          <span className="text-[0.8em] font-semibold">
            {t('citationNode.missing_reference_2')}
          </span>
        )}
        {notice && (
          <span
            className="inline-flex items-center gap-0.5 text-[0.8em] font-semibold text-text-primary"
            data-testid="citation-notice"
          >
            <OctagonAlert className="h-3 w-3 shrink-0" aria-hidden />
            {t(`retraction.chip_${notice}` as MessageKey)}
          </span>
        )}
      </span>
      {cardOpen && chipRef.current && (
        <CitationHoverCard
          anchor={chipRef.current}
          reference={reference}
          attrs={attrs}
          editable={editor.isEditable}
          sticky={sticky}
          onStickyChange={setSticky}
          onPointerEnter={clearTimer}
          onPointerLeave={closeSoon}
          onClose={() => {
            setSticky(false);
            setCardOpen(false);
          }}
          onUpdateAttrs={(patch) => updateAttributes(patch)}
          onRemove={deleteNode}
          onOpenItem={() => host.onOpenItem?.(referenceId)}
          notice={notice}
          onOpenPdf={host.onOpenPdf}
        />
      )}
    </NodeViewWrapper>
  );
}

export const CitationNode = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      referenceId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-reference-id') ?? '',
        renderHTML: (attrs) => ({ 'data-reference-id': attrs.referenceId }),
      },
      locator: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-locator'),
        renderHTML: (attrs) => (attrs.locator ? { 'data-locator': attrs.locator } : {}),
      },
      annotationId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-annotation-id'),
        renderHTML: (attrs) =>
          attrs.annotationId ? { 'data-annotation-id': attrs.annotationId } : {},
      },
      attachmentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment-id'),
        renderHTML: (attrs) =>
          attrs.attachmentId ? { 'data-attachment-id': attrs.attachmentId } : {},
      },
      pageNumber: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-page-number');
          return raw ? Number(raw) : null;
        },
        renderHTML: (attrs) =>
          attrs.pageNumber ? { 'data-page-number': String(attrs.pageNumber) } : {},
      },
      fallbackLabel: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-fallback-label') ?? el.textContent ?? '',
        renderHTML: (attrs) => ({ 'data-fallback-label': attrs.fallbackLabel }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="citation"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'citation' }),
      `(${node.attrs.fallbackLabel})`,
    ];
  },

  renderText({ node }) {
    return `(${node.attrs.fallbackLabel})`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(CitationChip, { as: 'span' });
  },
});

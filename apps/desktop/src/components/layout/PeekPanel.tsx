// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@notebarn/core';
import { Divider, IconButton } from '@notebarn/ui';
import { Calendar, Clock, FileText, Hash, MessageSquare, X } from 'lucide-react';
import { t } from '../../lib/i18n';
import { LinksPanel } from '../links/LinksPanel';
import { ReferencePeek } from './ReferencePeek';

interface PeekPanelProps {
  page: Page | null;
  /** When set, the panel previews this reference instead of page statistics. */
  referenceId?: string | null;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
  onOpenPage?: (pageId: string) => void;
  onClose: () => void;
  wordCount?: number;
  charCount?: number;
}

export function PeekPanel({
  page,
  referenceId = null,
  onOpenPdf,
  onOpenPage,
  onClose,
  wordCount = 0,
  charCount = 0,
}: PeekPanelProps) {
  if (!page && !referenceId) {
    return null;
  }

  // A canvas has no page, but a card's paper chip still opens the paper beside it.
  if (!page) {
    return (
      <aside
        className="flex h-full w-80 shrink-0 flex-col border-l border-border bg-page text-text-primary overflow-hidden select-none"
        aria-label={t('peek.title')}
      >
        <div className="flex h-11 items-center justify-between border-b border-border px-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
            <FileText className="h-3.5 w-3.5 text-text-tertiary" />
            <span>{t('peek.title')}</span>
          </div>
          <IconButton
            icon={<X className="h-4 w-4" />}
            aria-label={t('action.close')}
            size="sm"
            variant="ghost"
            onClick={onClose}
          />
        </div>
        <div className="flex-1 overflow-y-auto p-4 text-sm">
          {referenceId ? <ReferencePeek referenceId={referenceId} onOpenPdf={onOpenPdf} /> : null}
        </div>
      </aside>
    );
  }

  const createdDate = new Date(page.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const updatedDate = new Date(page.updatedAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <aside
      className="flex h-full w-80 shrink-0 flex-col border-l border-border bg-page text-text-primary transition-all duration-200 select-none overflow-hidden"
      aria-label={t('peek.title')}
    >
      {/* Header */}
      <div className="flex h-11 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
          <FileText className="h-3.5 w-3.5 text-text-tertiary" />
          <span>{t('peek.title')}</span>
        </div>
        <IconButton
          icon={<X className="h-4 w-4" />}
          aria-label={t('action.close')}
          size="sm"
          variant="ghost"
          onClick={onClose}
        />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6 text-sm">
        {referenceId && (
          <>
            <ReferencePeek referenceId={referenceId} onOpenPdf={onOpenPdf} />
            <Divider />
          </>
        )}
        {/* Meta Stats */}
        <div className="space-y-2.5">
          <div className="text-xs font-medium text-text-tertiary uppercase tracking-wider">
            {t('peekPanel.statistics')}
          </div>
          <div className="rounded-md border border-border bg-sidebar/50 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-text-secondary">
                <Hash className="h-3.5 w-3.5" />
                {t('peek.word_count')}
              </span>
              <span className="font-mono font-medium text-text-primary">{wordCount}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-text-secondary">
                <FileText className="h-3.5 w-3.5" />
                {t('peek.character_count')}
              </span>
              <span className="font-mono font-medium text-text-primary">{charCount}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-text-secondary">
                <Calendar className="h-3.5 w-3.5" />
                {t('peek.created_at')}
              </span>
              <span className="text-text-secondary">{createdDate}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-text-secondary">
                <Clock className="h-3.5 w-3.5" />
                {t('peek.updated_at')}
              </span>
              <span className="text-text-secondary">{updatedDate}</span>
            </div>
          </div>
        </div>

        <Divider />

        {/* Backlinks */}
        {referenceId && (
          <LinksPanel
            workspaceId={page.workspaceId}
            targetId={referenceId}
            targetType="reference"
            targetTitle=""
            onOpenPage={(id) => onOpenPage?.(id)}
            defaultOpen
          />
        )}
        <LinksPanel
          workspaceId={page.workspaceId}
          targetId={page.id}
          targetType="page"
          targetTitle={page.title}
          onOpenPage={(id) => onOpenPage?.(id)}
          editable={!page.isLocked}
          defaultOpen
        />

        <Divider />

        {/* Comments */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-text-tertiary uppercase tracking-wider">
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{t('peek.comments')}</span>
          </div>
          <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-text-tertiary">
            {t('peek.no_comments')}
          </div>
        </div>
      </div>
    </aside>
  );
}

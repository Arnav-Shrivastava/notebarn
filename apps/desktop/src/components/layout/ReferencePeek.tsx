// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BookOpen, FileText } from 'lucide-react';
import { t } from '../../lib/i18n';
import { useReference } from '../../lib/referenceStore';
import { RetractionBanner } from '../integrity/RetractionBanner';

interface ReferencePeekProps {
  referenceId: string;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
}

/** Compact reference summary shown in the peek panel when a citation chip is opened. */
export function ReferencePeek({ referenceId, onOpenPdf }: ReferencePeekProps) {
  const reference = useReference(referenceId);

  if (reference.status === 'loading') {
    return <p className="text-xs text-text-tertiary">{t('referencePeek.loading_reference')}</p>;
  }

  if (reference.status === 'missing') {
    return (
      <div
        data-testid="reference-peek-missing"
        className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"
      >
        <p className="font-semibold">{t('referencePeek.missing_reference')}</p>
        <p className="mt-1 leading-relaxed">{t('referencePeek.this_reference_is_no_longer_in')}</p>
      </div>
    );
  }

  const { detail } = reference;
  const authors = detail.creators
    .filter((c) => c.creatorType === 'author')
    .map((c) => c.literalName || [c.firstName, c.lastName].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ');
  const pdf = detail.attachments.find((a) => !a.deletedAt && a.mimeType === 'application/pdf');

  return (
    <div data-testid="reference-peek" className="space-y-3 text-xs">
      <div className="flex items-center gap-2 text-text-tertiary">
        <BookOpen className="h-3.5 w-3.5" aria-hidden />
        <span className="font-medium uppercase tracking-wider">{t('referencePeek.reference')}</span>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold leading-snug text-text-primary">
          {detail.reference.title}
        </h3>
        {authors && <p className="text-text-secondary">{authors}</p>}
        <p className="text-text-tertiary">
          {[detail.reference.publicationTitle, detail.reference.date?.slice(0, 4)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {detail.reference.doi && (
          <p className="font-mono text-[11px] text-text-tertiary">DOI {detail.reference.doi}</p>
        )}
      </div>
      {detail.reference.abstractText && (
        <p className="line-clamp-6 leading-relaxed text-text-secondary">
          {detail.reference.abstractText}
        </p>
      )}
      {pdf && (
        <button
          type="button"
          onClick={() => onOpenPdf?.(pdf.id, detail.reference.id, detail.reference.title)}
          className="inline-flex items-center gap-1.5 rounded bg-accent px-2.5 py-1.5 font-medium text-[var(--text-on-accent)] hover:opacity-90"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden /> {t('referencePeek.open_pdf')}
        </button>
      )}
      <RetractionBanner referenceId={detail.reference.id} compact />
    </div>
  );
}

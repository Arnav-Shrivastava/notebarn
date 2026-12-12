// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DiscoveryWork } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { BookCheck } from 'lucide-react';
import type * as React from 'react';
import { t } from '../../lib/i18n';
import { authorsText, doiUrl } from './format';

export interface WorkRowProps {
  work: DiscoveryWork;
  inLibrary: boolean;
  /** A line under the title, such as "Cited by 4 of your papers". */
  note?: string;
  onAdd?: (work: DiscoveryWork) => void;
  adding?: boolean;
  /** True once the work was added in this screen. */
  added?: boolean;
  onFollowAuthor?: (author: { name: string; openalexId: string }) => void;
  /** Anything else this screen offers for a work: Dismiss, Add to collection, Expand. */
  extra?: React.ReactNode;
  selected?: boolean;
  onSelect?: (work: DiscoveryWork) => void;
  testId?: string;
}

/**
 * One work from OpenAlex. Text is plain: it comes from a public service. The "In your library"
 * mark is an icon and words, never colour alone.
 */
export function WorkRow({
  work,
  inLibrary,
  note,
  onAdd,
  adding,
  added,
  onFollowAuthor,
  extra,
  selected,
  onSelect,
  testId,
}: WorkRowProps) {
  const held = inLibrary || added;
  const firstAuthor = work.authors.find((a) => a.openalexId);
  const meta = [
    authorsText(work),
    work.year ? String(work.year) : '',
    work.venue ?? '',
    t('explore.citations', { count: work.citedByCount.toLocaleString() }),
  ].filter(Boolean);
  return (
    <div
      data-testid={testId ?? 'work-row'}
      data-openalex-id={work.openalexId}
      aria-current={selected ? 'true' : undefined}
      className={`flex flex-col gap-1 rounded border p-2 text-xs ${
        selected
          ? 'border-[var(--accent)] bg-[var(--bg-hover)]'
          : 'border-[var(--border)] bg-[var(--bg-card)]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium leading-snug text-[var(--text-primary)]">
          {onSelect ? (
            <button
              type="button"
              className="text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
              onClick={() => onSelect(work)}
            >
              {work.title}
            </button>
          ) : (
            work.title
          )}
        </p>
        {held && (
          <span
            data-testid="in-library-badge"
            className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
          >
            <BookCheck className="h-3 w-3" aria-hidden="true" />
            {added && !inLibrary ? t('explore.added') : t('explore.in_library')}
          </span>
        )}
      </div>
      <p className="text-[var(--text-secondary)]">{meta.join(' · ')}</p>
      {note && <p className="text-[var(--text-secondary)]">{note}</p>}
      <div className="flex flex-wrap items-center gap-1">
        {work.doi ? (
          <a
            href={doiUrl(work.doi)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-6 items-center rounded px-2 text-[11px] text-[var(--accent)] underline hover:bg-[var(--bg-hover)]"
          >
            {t('explore.open_doi')}
            <span className="sr-only"> {work.title}</span>
          </a>
        ) : (
          <span className="text-[10px] text-[var(--text-tertiary)]">
            {t('explore.no_doi_work')}
          </span>
        )}
        {onAdd && !held && (
          <Button
            variant="secondary"
            size="sm"
            className="h-6 px-2 text-[11px]"
            disabled={adding}
            onClick={() => onAdd(work)}
            aria-label={`${t('explore.add')}: ${work.title}`}
            data-testid="work-add"
          >
            {adding ? t('explore.adding') : t('explore.add')}
          </Button>
        )}
        {onFollowAuthor && firstAuthor?.openalexId && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={() =>
              onFollowAuthor({
                name: firstAuthor.name,
                openalexId: firstAuthor.openalexId as string,
              })
            }
            aria-label={`${t('explore.follow_author')}: ${firstAuthor.name}`}
            data-testid="work-follow-author"
          >
            {t('explore.follow_author')}
          </Button>
        )}
        {extra}
      </div>
    </div>
  );
}

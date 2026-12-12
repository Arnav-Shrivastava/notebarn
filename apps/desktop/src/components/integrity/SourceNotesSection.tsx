// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  PreprintBecause,
  PublishedLookup,
  SourceNote,
  SourceNotes as SourceNotesView,
} from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { Info } from 'lucide-react';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { errorMessage } from './errorMessage';
import { BetaMarker } from './useMaturity';

const BECAUSE: Record<PreprintBecause, MessageKey> = {
  doiPrefix: 'source.why_preprint_prefix',
  crossref: 'source.why_preprint_crossref',
  itemType: 'source.why_preprint_type',
  arxivId: 'source.why_preprint_arxiv',
};

const REASONS = ['i_checked_it', 'not_in_these_services', 'my_own_source', 'other'] as const;

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

function headline(note: SourceNote): string {
  const d = note.details;
  switch (note.kind) {
    case 'imported_list':
      return t('source.on_imported_list', { name: d.listName ?? '', date: d.listDate ?? '' });
    case 'doaj':
      return t('source.in_doaj', { date: d.listDate ?? '' });
    case 'preprint':
      return t('source.is_preprint', { server: d.server ?? t('source.server_unnamed') });
    case 'published_version':
      return t('source.published_may_exist', { where: d.publishedDoi ?? d.journalRef ?? '' });
    case 'duplicate':
      return t('source.same_work_twice', { title: d.otherTitle ?? '' });
  }
}

function why(note: SourceNote): string {
  const d = note.details;
  switch (note.kind) {
    case 'imported_list':
    case 'doaj':
      return t(d.matchedBy === 'name' ? 'source.why_by_name' : 'source.why_by_issn');
    case 'preprint':
      return t(BECAUSE[d.because ?? 'itemType']);
    case 'published_version':
      return t('source.why_published', { service: d.service ?? '' });
    case 'duplicate':
      return t('source.why_duplicate', { details: d.matchDetails ?? '' });
  }
}

function source(note: SourceNote): string {
  const d = note.details;
  const found = day(note.foundAt);
  switch (note.kind) {
    case 'imported_list':
      return t('source.from_imported', {
        name: d.listName ?? '',
        address: d.listSource ?? t('source.no_address'),
        date: d.listDate ?? '',
      });
    case 'doaj':
      return t('source.from_doaj', { date: d.listDate ?? '' });
    case 'preprint':
      return t('source.from_own_details', { date: found });
    case 'published_version':
      return t('source.from_service', { service: d.service ?? '', date: found });
    case 'duplicate':
      return t('source.from_library', { date: found });
  }
}

function lookupMessage(result: PublishedLookup): string {
  if (result.found) return t('source.lookup_found');
  const names = (answer: string) =>
    result.asked
      .filter((a) => a.answer === answer)
      .map((a) => a.service)
      .join(', ');
  if (names('offline')) return t('source.lookup_offline');
  const parts: string[] = [];
  if (names('nothing')) parts.push(t('source.lookup_nothing', { services: names('nothing') }));
  if (names('switchedOff')) parts.push(t('source.lookup_off', { services: names('switchedOff') }));
  const trouble = [names('limit'), names('failed')].filter(Boolean).join(', ');
  if (trouble) parts.push(t('source.lookup_failed', { services: trouble }));
  return parts.join(' ');
}

/**
 * Short, sourced notes about where a reference was published. Each says why, what it is based on
 * and from when, and is dismissed in one click. A journal that is on no list gets no note, and
 * nothing here changes a reference by itself.
 */
export function SourceNotesSection({
  referenceId,
  workspaceId,
  version,
  onChanged,
  onReviewDuplicates,
}: {
  referenceId: string;
  workspaceId: string;
  /** Changes when the reference is saved, so the notes are worked out again. */
  version: string;
  onChanged?: () => void;
  onReviewDuplicates?: () => void;
}) {
  const [view, setView] = React.useState<SourceNotesView | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setView(await ipc.getSourceNotes(referenceId));
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }, [referenceId]);

  // Read again when the reference is saved, and when a list or the library changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reason to read again
  React.useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener('notebarn:database-changed', again);
    return () => window.removeEventListener('notebarn:database-changed', again);
  }, [load, version]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a message belongs to one reference
  React.useEffect(() => setMessage(null), [referenceId]);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      await load();
      onChanged?.();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // Absence says nothing: with no note there is no section at all.
  if (!view || view.referenceId !== referenceId || (view.notes.length === 0 && !message)) {
    return null;
  }

  return (
    <section
      className="space-y-2 border-t border-border px-4 py-3"
      aria-labelledby="source-notes-title"
      data-testid="source-notes"
    >
      <h4
        id="source-notes-title"
        className="flex items-center gap-2 text-xs font-medium text-text-primary"
      >
        {t('source.title')}
        <BetaMarker checkId="source_hints" />
      </h4>

      {view.notes.map((note) => (
        <div
          key={`${note.kind}:${note.key}`}
          role="group"
          aria-label={headline(note)}
          className="space-y-1 rounded border border-border p-2 text-xs"
          data-testid="source-note"
          data-kind={note.kind}
          data-dismissed={note.dismissed ? 'true' : 'false'}
        >
          <p className="flex items-start gap-1.5 text-text-primary">
            <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{headline(note)}</span>
          </p>
          {note.dismissed ? (
            <Dismissed note={note} onUndo={act} busy={busy} />
          ) : (
            <>
              {note.kind === 'imported_list' ? (
                <p className="text-text-primary">{t('source.lists_can_be_wrong')}</p>
              ) : null}
              <details className="text-text-secondary">
                <summary className="cursor-pointer">{t('source.why')}</summary>
                <p className="pt-1">{why(note)}</p>
              </details>
              <p className="break-words text-text-secondary">{source(note)}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {note.kind === 'preprint' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    data-testid="source-look-published"
                    onClick={() =>
                      void act(async () => {
                        setMessage(lookupMessage(await ipc.lookForPublishedVersion(referenceId)));
                      })
                    }
                  >
                    {t('source.look_published')}
                  </Button>
                ) : null}
                {note.kind === 'published_version' ? (
                  <PublishedActions
                    note={note}
                    referenceId={referenceId}
                    workspaceId={workspaceId}
                    busy={busy}
                    act={act}
                    onAdded={setMessage}
                    onReviewDuplicates={onReviewDuplicates}
                  />
                ) : null}
                {note.kind === 'duplicate' && onReviewDuplicates ? (
                  <Button size="sm" variant="secondary" onClick={onReviewDuplicates}>
                    {t('source.review_duplicates')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  data-testid="source-dismiss"
                  onClick={() =>
                    void act(() => ipc.dismissSourceNote(referenceId, note.kind, note.key))
                  }
                >
                  {t('source.dismiss')}
                </Button>
              </div>
            </>
          )}
        </div>
      ))}

      {message ? (
        <p className="text-xs text-text-secondary" data-testid="source-message">
          {message}
        </p>
      ) : null}
      <p className="text-xs text-text-secondary">{t('source.not_a_verdict')}</p>
    </section>
  );
}

function Dismissed({
  note,
  onUndo,
  busy,
}: {
  note: SourceNote;
  onUndo: (action: () => Promise<unknown>) => Promise<void>;
  busy: boolean;
}) {
  const [saved, setSaved] = React.useState(false);
  const id = note.dismissalId;
  if (!id) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-text-secondary">
      <span>{t('source.dismissed')}</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        data-testid="source-undo"
        onClick={() => void onUndo(() => ipc.undoVerificationDismissal(id))}
      >
        {t('source.undo')}
      </Button>
      <label className="flex items-center gap-1">
        <span>{t('source.reason_label')}</span>
        <select
          className="rounded border border-border bg-[var(--bg-primary)] px-1 py-0.5 text-text-primary"
          defaultValue=""
          data-testid="source-reason"
          onChange={(event) => {
            const reason = event.target.value;
            if (!reason) return;
            void ipc.setDismissalReason(id, reason).then(
              () => setSaved(true),
              () => setSaved(false),
            );
          }}
        >
          <option value="">{t('verify.reason_none')}</option>
          {REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {t(`verify.reason_${reason}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      {saved ? <span>{t('source.reason_saved')}</span> : null}
    </div>
  );
}

function PublishedActions({
  note,
  referenceId,
  workspaceId,
  busy,
  act,
  onAdded,
  onReviewDuplicates,
}: {
  note: SourceNote;
  referenceId: string;
  workspaceId: string;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<void>;
  onAdded: (message: string) => void;
  onReviewDuplicates?: () => void;
}) {
  const doi = note.details.publishedDoi;
  const other = note.publishedReferenceId;
  return (
    <>
      {doi ? (
        <a
          href={`https://doi.org/${doi}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--accent)] underline"
        >
          {t('source.open')}
        </a>
      ) : null}
      {doi && !other ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          data-testid="source-add-published"
          onClick={() =>
            void act(async () => {
              await ipc.addItemByIdentifier(workspaceId, doi);
              onAdded(t('source.added'));
            })
          }
        >
          {t('source.add_to_library')}
        </Button>
      ) : null}
      {other && !note.linked ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          data-testid="source-link"
          onClick={() => void act(() => ipc.linkPreprintVersions(referenceId, other))}
        >
          {t('source.same_work')}
        </Button>
      ) : null}
      {other && note.linked ? (
        <>
          <span className="text-text-secondary" data-testid="source-linked">
            {t('source.linked')}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            data-testid="source-unlink"
            onClick={() => void act(() => ipc.unlinkPreprintVersions(referenceId, other))}
          >
            {t('source.unlink')}
          </Button>
          {onReviewDuplicates ? (
            <Button size="sm" variant="ghost" onClick={onReviewDuplicates}>
              {t('source.review_duplicates')}
            </Button>
          ) : null}
        </>
      ) : null}
    </>
  );
}

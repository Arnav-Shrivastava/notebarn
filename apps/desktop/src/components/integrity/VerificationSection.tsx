// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AcceptReceipt,
  CompareField,
  FieldDiff,
  StoredVerification,
  VerificationStatus,
} from '@notebarn/core';
import { Button, useToast } from '@notebarn/ui';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { DismissDialog } from './DismissDialog';
import { errorMessage } from './errorMessage';
import { BetaMarker } from './useMaturity';
import { VerificationChip } from './VerificationChip';

const POLL_MS = 1000;

const SERVICE_NAME: Record<string, string> = {
  crossref: 'Crossref',
  open_alex: 'OpenAlex',
  pub_med: 'PubMed',
  arxiv: 'arXiv',
  doi_org: 'doi.org',
};

/** The fields whose value can be taken from a service. Authors and type are edited by hand. */
const ACCEPTABLE: CompareField[] = ['title', 'year', 'venue', 'volume', 'issue', 'pages', 'doi'];

const fieldName = (field: CompareField) => t(`verify.field_${field}` as MessageKey);

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Waits for a queued check to finish, asking how far it has got once a second. */
export async function waitForJob(jobId: string, stop?: () => boolean): Promise<string> {
  for (;;) {
    const job = await ipc.getBackgroundJob(jobId);
    if (['completed', 'failed', 'cancelled'].includes(job.status) || stop?.()) return job.status;
    await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
  }
}

/**
 * The "Verification" section of the reference panel: the status with its reason, the field
 * differences, and the buttons to check again, accept a service's value or dismiss the flag.
 * Nothing is asked of a service until the person presses Check.
 */
export function VerificationSection({
  referenceId,
  workspaceId,
  onReferenceChanged,
}: {
  referenceId: string;
  workspaceId: string;
  /** The reference was changed here (a value was accepted or undone). */
  onReferenceChanged: () => void;
}) {
  const { toast } = useToast();
  const [stored, setStored] = React.useState<StoredVerification | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [dismissing, setDismissing] = React.useState(false);
  const [accepted, setAccepted] = React.useState<{
    receipt: AcceptReceipt;
    service: string;
  } | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setStored(await ipc.getVerification(referenceId));
    } catch {
      setStored(null);
    } finally {
      setLoaded(true);
    }
  }, [referenceId]);

  React.useEffect(() => {
    setAccepted(null);
    setProblem(null);
    void load();
  }, [load]);

  const check = async () => {
    setChecking(true);
    setProblem(null);
    try {
      const job = await ipc.startVerification(workspaceId, [referenceId]);
      await waitForJob(job.id);
      await load();
    } catch (error) {
      setProblem(t('verify.check_failed', { message: errorMessage(error) }));
    } finally {
      setChecking(false);
    }
  };

  const accept = async (diff: FieldDiff, service: string) => {
    try {
      const receipt = await ipc.acceptVerificationValue(referenceId, diff.field);
      setAccepted({ receipt, service });
      toast({
        title: t('verify.accepted', { field: fieldName(diff.field), service }),
      });
      onReferenceChanged();
      await load();
    } catch (error) {
      setProblem(t('verify.accept_failed', { message: errorMessage(error) }));
    }
  };

  const undo = async () => {
    if (!accepted) return;
    try {
      await ipc.undoAcceptVerificationValue(accepted.receipt);
      setAccepted(null);
      onReferenceChanged();
      await load();
    } catch (error) {
      setProblem(t('verify.accept_failed', { message: errorMessage(error) }));
    }
  };

  const restore = async () => {
    if (!stored?.dismissalId) return;
    await ipc.undoVerificationDismissal(stored.dismissalId);
    await load();
  };

  if (!loaded) return null;

  const status: VerificationStatus | null = stored?.status ?? null;
  const found = stored?.details.found ?? null;
  const service = found?.source ?? '';

  return (
    <section
      className="flex flex-col gap-2"
      aria-labelledby={`verification-title-${referenceId}`}
      data-testid="verification-section"
    >
      <div className="flex items-center gap-2">
        <h3
          id={`verification-title-${referenceId}`}
          className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-secondary)]"
        >
          {t('verify.section_title')}
        </h3>
        <BetaMarker checkId="reference_verification" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <VerificationChip status={status} dismissed={stored?.dismissed ?? false} />
        {stored ? (
          <span className="text-[11px] text-[var(--text-secondary)]">
            {t('verify.checked_on', { date: when(stored.checkedAt) })}
          </span>
        ) : null}
      </div>

      {stored?.outOfDate ? (
        <p className="text-[11px] text-[var(--text-secondary)]" data-testid="verification-stale">
          {t('verify.out_of_date')}
        </p>
      ) : null}

      {stored ? (
        <details
          className="rounded border border-[var(--border)] px-2 py-1.5"
          open={status !== 'verified'}
        >
          <summary className="cursor-pointer text-[11px] font-medium text-[var(--text-primary)]">
            {t('verify.why')}
          </summary>
          <div className="mt-1.5 flex flex-col gap-2">
            <p className="text-xs text-[var(--text-primary)]" data-testid="verification-reason">
              {stored.summary}
            </p>

            {stored.details.fields.length > 0 ? (
              <table className="w-full text-[11px]" data-testid="verification-fields">
                <thead>
                  <tr className="text-left text-[var(--text-secondary)]">
                    <th scope="col" className="pr-2 font-medium">
                      {t('verify.col_field')}
                    </th>
                    <th scope="col" className="pr-2 font-medium">
                      {t('verify.col_yours')}
                    </th>
                    <th scope="col" className="pr-2 font-medium">
                      {t('verify.col_theirs', { service })}
                    </th>
                    <th scope="col" className="font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {stored.details.fields.map((diff) => (
                    <tr key={diff.field} className="align-top" data-field={diff.field}>
                      <th scope="row" className="pr-2 text-left font-medium">
                        {fieldName(diff.field)}
                      </th>
                      <td className="pr-2">{diff.yours ?? t('verify.empty_value')}</td>
                      <td className="pr-2">{diff.theirs ?? t('verify.empty_value')}</td>
                      <td>
                        <span className="mr-1">
                          {diff.outcome === 'same'
                            ? t('verify.same')
                            : diff.outcome === 'different'
                              ? t('verify.different')
                              : t('verify.not_compared')}
                        </span>
                        {diff.outcome === 'different' && ACCEPTABLE.includes(diff.field) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[11px]"
                            aria-label={t('verify.accept_label', {
                              service,
                              field: fieldName(diff.field),
                            })}
                            onClick={() => void accept(diff, service)}
                            data-testid={`verification-accept-${diff.field}`}
                          >
                            {t('verify.accept')}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}

            {stored.similarity !== null && stored.similarity !== undefined ? (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t('verify.similarity', { percent: Math.round(stored.similarity * 100) })}
              </p>
            ) : null}

            <div>
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('verify.services_asked')}
              </div>
              <ul className="list-disc pl-4 text-[11px] text-[var(--text-primary)]">
                {stored.details.asked.map((asked) => (
                  <li key={`${asked.service}-${asked.how}`}>
                    {SERVICE_NAME[asked.service] ?? asked.service}:{' '}
                    {t(`verify.answer_${asked.answer}` as MessageKey)}
                    {asked.fromCache ? ` (${t('verify.from_cache')})` : ''}
                  </li>
                ))}
              </ul>
            </div>

            {stored.details.unseen.length > 0 ? (
              <div>
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {t('verify.cannot_see')}
                </div>
                <ul className="list-disc pl-4 text-[11px] text-[var(--text-primary)]">
                  {stored.details.unseen.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {accepted ? (
        <p className="flex items-center gap-2 text-[11px] text-[var(--text-primary)]">
          {t('verify.accepted', {
            field: fieldName(accepted.receipt.field),
            service: accepted.service,
          })}
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-1.5 text-[11px]"
            onClick={() => void undo()}
            data-testid="verification-undo"
          >
            {t('verify.undo')}
          </Button>
        </p>
      ) : null}

      {problem ? (
        <p className="text-[11px] text-[var(--danger)]" data-testid="verification-problem">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={checking}
          onClick={() => void check()}
          data-testid="verification-check"
        >
          {checking
            ? t('verify.checking')
            : stored
              ? t('verify.check_again')
              : t('verify.check_now')}
        </Button>
        {stored && stored.status !== 'verified' && !stored.dismissed ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDismissing(true)}
            data-testid="verification-dismiss"
          >
            {t('verify.dismiss')}
          </Button>
        ) : null}
        {stored?.dismissed ? (
          <>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('verify.dismissed_note')}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void restore()}
              data-testid="verification-restore"
            >
              {t('verify.restore')}
            </Button>
          </>
        ) : null}
      </div>

      <DismissDialog
        open={dismissing}
        onOpenChange={setDismissing}
        referenceId={referenceId}
        onDismissed={async () => {
          toast({ title: t('verify.dismissed_toast') });
          await load();
        }}
      />
    </section>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AlertSource, NoticeNature, RetractionAlertView } from '@notebarn/core';
import { Badge, Button } from '@notebarn/ui';
import { OctagonAlert, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { announceRetractionChange, RETRACTION_CHANGED_EVENT } from '../../lib/retractionNotices';
import { DismissDialog } from './DismissDialog';
import { errorMessage } from './errorMessage';
import { BetaMarker } from './useMaturity';

const SOURCE: Record<AlertSource, MessageKey> = {
  retraction_watch: 'retraction.source_retraction_watch',
  crossref: 'retraction.source_crossref',
  openalex: 'retraction.source_openalex',
};

/** The notice as an icon and words, never colour alone. */
export function NoticeBadge({ nature }: { nature: NoticeNature }) {
  const serious = nature === 'retraction';
  const Icon = serious ? OctagonAlert : TriangleAlert;
  return (
    <Badge
      color={serious ? 'red' : nature === 'expression_of_concern' ? 'orange' : 'yellow'}
      className={serious ? undefined : 'text-[var(--text-primary)]'}
      data-testid="retraction-badge"
      data-nature={nature}
    >
      <span className="inline-flex items-center gap-1">
        <Icon className="h-3 w-3" aria-hidden="true" />
        {t(`retraction.chip_${nature}` as MessageKey)}
      </span>
    </Badge>
  );
}

/**
 * What a list or a service says about one reference: each open notice with its source, date and
 * reasons, the pages that cite the paper, "Dismiss" and "Check this paper now". It states what is
 * listed and never why a paper is wrong.
 */
export function RetractionBanner({
  referenceId,
  onChanged,
  compact = false,
}: {
  referenceId: string;
  onChanged?: () => void;
  /** In a narrow preview that already has its own padding. */
  compact?: boolean;
}) {
  const [alerts, setAlerts] = React.useState<RetractionAlertView[]>([]);
  const [dismissing, setDismissing] = React.useState<RetractionAlertView | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setAlerts(await ipc.listRetractionAlerts(referenceId));
    } catch (error) {
      setNote(errorMessage(error));
    }
  }, [referenceId]);

  React.useEffect(() => {
    void load();
    void ipc.markRetractionAlertsSeen(referenceId).catch(() => undefined);
    const again = () => void load();
    window.addEventListener(RETRACTION_CHANGED_EVENT, again);
    return () => window.removeEventListener(RETRACTION_CHANGED_EVENT, again);
  }, [load, referenceId]);

  const changed = async () => {
    announceRetractionChange();
    onChanged?.();
    await load();
  };

  const checkNow = async () => {
    setChecking(true);
    setNote(null);
    try {
      const result = await ipc.checkPaperForRetraction(referenceId);
      const reached = [result.crossref, result.openalex].filter((a) => a === 'answered').length;
      const asked = [result.crossref, result.openalex].filter((a) => a !== 'off').length;
      if (asked > 0 && reached === 0) setNote(t('retraction.check_failed'));
      else if (reached < asked)
        setNote(t('retraction.check_partial', { found: result.noticesFound }));
      else if (result.noticesFound === 0) setNote(t('retraction.check_none'));
      else
        setNote(
          t('retraction.check_found', { found: result.noticesFound, fresh: result.newAlerts }),
        );
      await changed();
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setChecking(false);
    }
  };

  const undo = async (alert: RetractionAlertView) => {
    try {
      await ipc.undoRetractionDismissal(alert.id);
      await changed();
    } catch (error) {
      setNote(errorMessage(error));
    }
  };

  return (
    <section
      className={`space-y-2 border-t border-border ${compact ? 'pt-3' : 'px-4 py-3'}`}
      aria-labelledby="retraction-section-title"
      data-testid="retraction-section"
    >
      <h4
        id="retraction-section-title"
        className="flex items-center gap-2 text-xs font-medium text-text-primary"
      >
        {t('retraction.title')}
        <BetaMarker checkId="retraction" />
      </h4>

      {alerts.map((alert) => {
        const dismissed = alert.state === 'dismissed';
        const source = t(SOURCE[alert.source]);
        return (
          <div
            key={alert.id}
            role="group"
            aria-label={t(`retraction.chip_${alert.nature}` as MessageKey)}
            className="space-y-1 rounded border border-border p-2 text-xs"
            data-testid="retraction-alert"
            data-nature={alert.nature}
            data-state={alert.state}
          >
            <div className="flex flex-wrap items-center gap-2">
              <NoticeBadge nature={alert.nature} />
              {dismissed ? (
                <span className="text-text-secondary">{t('retraction.dismissed')}</span>
              ) : null}
            </div>
            <p className="text-text-primary">
              {t(`retraction.banner_${alert.nature}` as MessageKey, { source })}{' '}
              {t('retraction.check_notice')}
            </p>
            {alert.noticeDoi || alert.noticeDate ? (
              <p className="text-text-secondary">
                {alert.noticeDoi ? t('retraction.notice_doi', { doi: alert.noticeDoi }) : ''}
                {alert.noticeDoi && alert.noticeDate ? ' · ' : ''}
                {alert.noticeDate ? t('retraction.notice_date', { date: alert.noticeDate }) : ''}
              </p>
            ) : null}
            {alert.reasonsText ? (
              <p className="text-text-secondary">
                {t('retraction.reasons', { reasons: alert.reasonsText })}
              </p>
            ) : null}
            {alert.pages.length > 0 ? (
              <p className="text-text-secondary" data-testid="retraction-pages">
                {t('retraction.cited_on', { pages: alert.pages.map((p) => p.title).join(', ') })}
              </p>
            ) : null}
            <p className="text-text-secondary">{t('retraction.not_a_verdict')}</p>
            <div className="flex gap-2 pt-1">
              {dismissed ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void undo(alert)}
                  data-testid="retraction-show-again"
                >
                  {t('retraction.show_again')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDismissing(alert)}
                  data-testid="retraction-dismiss"
                >
                  {t('retraction.dismiss')}
                </Button>
              )}
            </div>
          </div>
        );
      })}

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={checking}
          onClick={() => void checkNow()}
          data-testid="retraction-check-now"
        >
          {checking ? t('retraction.checking') : t('retraction.check_now')}
        </Button>
      </div>
      {note ? (
        <p className="text-xs text-text-secondary" data-testid="retraction-check-note">
          {note}
        </p>
      ) : null}

      <DismissDialog
        open={dismissing !== null}
        onOpenChange={(open) => {
          if (!open) setDismissing(null);
        }}
        referenceId={referenceId}
        help={t('retraction.dismiss_help')}
        onConfirm={(reason, text) =>
          dismissing
            ? ipc.dismissRetractionAlert(dismissing.id, reason, text)
            : Promise.resolve(null)
        }
        onDismissed={changed}
      />
    </section>
  );
}

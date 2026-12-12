// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { StoredVerification } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { emitTourSignal } from '../../lib/tour/signals';
import { DismissDialog } from './DismissDialog';
import { BetaMarker } from './useMaturity';
import { VerificationChip } from './VerificationChip';

/**
 * Every reference that needs a look, worst first, each with the reason. Dismissed flags are hidden
 * unless asked for.
 */
export function VerificationResultsDialog({
  open,
  onOpenChange,
  workspaceId,
  onOpenReference,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  onOpenReference?: (referenceId: string) => void;
}) {
  const [results, setResults] = React.useState<StoredVerification[] | null>(null);
  const [titles, setTitles] = React.useState<Map<string, string>>(new Map());
  const [showDismissed, setShowDismissed] = React.useState(false);
  const [dismissing, setDismissing] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [all, items] = await Promise.all([
        ipc.listVerifications(workspaceId),
        ipc.listItems(workspaceId),
      ]);
      setResults(all);
      setTitles(new Map(items.map((item) => [item.id, item.title])));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [workspaceId]);

  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Seeing the results is what the first-run tour waits for.
  const shown = open && results !== null && results.length > 0;
  React.useEffect(() => {
    if (shown) emitTourSignal('result-read');
  }, [shown]);

  const flagged = (results ?? []).filter(
    (r) => r.status !== 'verified' && (showDismissed || !r.dismissed),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[85vh] overflow-y-auto"
        data-testid="verification-results"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t('verify.results_title')}
            <BetaMarker checkId="reference_verification" />
          </DialogTitle>
          <DialogDescription>{t('verify.results_intro')}</DialogDescription>
        </DialogHeader>

        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={showDismissed}
            onChange={(event) => setShowDismissed(event.target.checked)}
            data-testid="verification-show-dismissed"
          />
          {t('verify.results_show_dismissed')}
        </label>

        {failed ? <p className="text-xs">{t('verify.results_load_failed')}</p> : null}
        {results && flagged.length === 0 ? (
          <p className="text-xs text-text-secondary" data-testid="verification-results-empty">
            {t('verify.results_empty')}
          </p>
        ) : null}

        <ul className="space-y-2">
          {flagged.map((result) => (
            <li
              key={result.referenceId}
              className="rounded-md border border-border-subtle p-3 space-y-1.5"
              data-testid="verification-result"
              data-status={result.status}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-text-primary">
                  {titles.get(result.referenceId) ?? result.referenceId}
                </span>
                <VerificationChip status={result.status} dismissed={result.dismissed} />
              </div>
              <p className="text-[11px] text-text-secondary">{result.summary}</p>
              <div className="flex gap-2">
                {onOpenReference ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenReference(result.referenceId);
                    }}
                  >
                    {t('verify.open_reference')}
                  </Button>
                ) : null}
                {result.dismissed ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (result.dismissalId) {
                        void ipc.undoVerificationDismissal(result.dismissalId).then(load);
                      }
                    }}
                  >
                    {t('verify.restore')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDismissing(result.referenceId)}
                    data-testid="verification-result-dismiss"
                  >
                    {t('verify.dismiss')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>

        <DismissDialog
          open={dismissing !== null}
          onOpenChange={(next) => {
            if (!next) setDismissing(null);
          }}
          referenceId={dismissing ?? ''}
          onDismissed={load}
        />
      </DialogContent>
    </Dialog>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { SampleDataSummary } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { hideSampleBanner, sampleBannerHidden } from '../../lib/onboarding';
import { ClearSampleDataDialog } from './ClearSampleDataDialog';

export const SAMPLE_CLEARED_EVENT = 'notebarn:sample-cleared';

const total = (s: SampleDataSummary) => s.pages + s.references + s.collections + s.rows;

/** The current sample data of a workspace, kept up to date as things change. */
export function useSampleData(workspaceId: string) {
  const [summary, setSummary] = React.useState<SampleDataSummary | null>(null);
  const load = React.useCallback(() => {
    ipc
      .getSampleDataSummary(workspaceId)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [workspaceId]);
  React.useEffect(() => {
    load();
    window.addEventListener('notebarn:database-changed', load);
    window.addEventListener('notebarn:references-changed', load);
    window.addEventListener('notebarn:sample-added', load);
    return () => {
      window.removeEventListener('notebarn:database-changed', load);
      window.removeEventListener('notebarn:references-changed', load);
      window.removeEventListener('notebarn:sample-added', load);
    };
  }, [load]);
  return { summary, reload: load };
}

/** Tells the app that sample data was removed, so it can refresh and close affected tabs. */
export function announceSampleCleared(): void {
  window.dispatchEvent(new CustomEvent(SAMPLE_CLEARED_EVENT));
}

/** A strip above the page: you are looking at sample data, and how to remove it. */
export function SampleDataBanner({ workspaceId }: { workspaceId: string }) {
  const { summary, reload } = useSampleData(workspaceId);
  const [hidden, setHidden] = React.useState(sampleBannerHidden);
  const [confirming, setConfirming] = React.useState(false);

  if (!summary || total(summary) === 0 || hidden) return null;
  return (
    <>
      <div
        role="region"
        aria-label={t('sampleDataBanner.sample_data')}
        data-testid="sample-banner"
        className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar px-4 py-2 text-xs"
      >
        <span className="text-text-secondary">
          {t('sampleDataBanner.you_are_looking_at_sample_data')}
        </span>
        <span className="flex shrink-0 gap-2">
          <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
            {t('sampleDataBanner.clear_sample_data')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              hideSampleBanner();
              setHidden(true);
            }}
          >
            {t('sampleDataBanner.hide')}
          </Button>
        </span>
      </div>
      <ClearSampleDataDialog
        isOpen={confirming}
        workspaceId={workspaceId}
        summary={summary}
        onClose={() => setConfirming(false)}
        onCleared={() => {
          reload();
          announceSampleCleared();
        }}
      />
    </>
  );
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface TourOfferCardProps {
  /** The second and last time the offer is made: there is no "Remind me later". */
  last: boolean;
  busy: boolean;
  problem: string | null;
  onStart: () => void;
  onSkip: () => void;
  onLater: () => void;
}

/**
 * "Take a 3 minute tour?" It sits in a corner and blocks nothing: the app behind it works, and
 * Skip is one click or the Esc key.
 */
export function TourOfferCard({
  last,
  busy,
  problem,
  onStart,
  onSkip,
  onLater,
}: TourOfferCardProps) {
  const start = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    start.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-offer-title"
      aria-describedby="tour-offer-body"
      data-tour-card=""
      data-testid="tour-offer"
      className="fixed bottom-4 right-4 z-[70] flex w-[360px] max-w-[calc(100vw-24px)] flex-col gap-3 rounded-[var(--r-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-sm text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
    >
      <h2 id="tour-offer-title" className="text-base font-semibold">
        {t('guide.offer.title')}
      </h2>
      <p id="tour-offer-body" className="text-text-secondary">
        {t('guide.offer.body')} {last ? t('guide.offer.last_time') : ''}
      </p>
      {problem ? (
        <p role="alert" className="text-[var(--danger)]">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onSkip}>
          {t('guide.offer.skip')}
        </Button>
        {last ? null : (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onLater}>
            {t('guide.offer.later')}
          </Button>
        )}
        <Button ref={start} size="sm" variant="primary" disabled={busy} onClick={onStart}>
          {busy ? t('tour.setting_up') : t('guide.offer.start')}
        </Button>
      </div>
    </section>
  );
}

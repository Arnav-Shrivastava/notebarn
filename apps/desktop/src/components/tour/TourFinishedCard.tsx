// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface TourFinishedCardProps {
  canReturn: boolean;
  onGuide: () => void;
  onShortcuts: () => void;
  onReturn: () => void;
  onDeleteSample: () => void;
  onDone: () => void;
}

/** The last card: "You're set", with the guide, the shortcuts and the way back to your own work. */
export function TourFinishedCard({
  canReturn,
  onGuide,
  onShortcuts,
  onReturn,
  onDeleteSample,
  onDone,
}: TourFinishedCardProps) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-done-title"
      aria-describedby="tour-done-body"
      data-tour-card=""
      data-testid="tour-finished"
      className="fixed bottom-4 right-4 z-[70] flex w-[360px] max-w-[calc(100vw-24px)] flex-col gap-3 rounded-[var(--r-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-sm text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
    >
      <h2 id="tour-done-title" ref={heading} tabIndex={-1} className="text-base font-semibold">
        {t('guide.done.title')}
      </h2>
      <p id="tour-done-body" className="text-text-secondary">
        {t('guide.done.body')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onGuide}>
          {t('guide.done.guide')}
        </Button>
        <Button size="sm" variant="secondary" onClick={onShortcuts}>
          {t('guide.done.shortcuts')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDeleteSample}>
          {t('tour.delete_sample')}
        </Button>
        {canReturn ? (
          <Button size="sm" variant="secondary" onClick={onReturn}>
            {t('tour.back_to_mine')}
          </Button>
        ) : null}
        <Button size="sm" variant="primary" onClick={onDone}>
          {t('tour.done_close')}
        </Button>
      </div>
    </section>
  );
}

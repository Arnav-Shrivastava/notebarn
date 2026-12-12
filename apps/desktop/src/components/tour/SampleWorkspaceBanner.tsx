// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@notebarn/ui';
import { t } from '../../lib/i18n';
import { tourController } from '../../lib/tour/controller';

/** Says, above every page, that this is the tour's sample workspace and not the person's own. */
export function SampleWorkspaceBanner({
  canReturn,
  onReturn,
}: {
  canReturn: boolean;
  onReturn: () => void;
}) {
  return (
    <div
      role="region"
      aria-label={t('tour.banner_label')}
      data-testid="tour-sample-banner"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-sidebar px-4 py-2 text-xs"
    >
      <span className="text-text-secondary">{t('guide.sample.banner')}</span>
      <span className="flex shrink-0 gap-2">
        {canReturn ? (
          <Button size="sm" variant="secondary" onClick={onReturn}>
            {t('tour.back_to_mine')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => tourController.deleteSample()}>
          {t('tour.delete_sample')}
        </Button>
      </span>
    </div>
  );
}

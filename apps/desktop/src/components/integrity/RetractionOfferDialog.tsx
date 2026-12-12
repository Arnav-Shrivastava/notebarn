// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

/**
 * The one-time offer to check for retractions on a schedule. It appears the first time a person
 * runs a reference check or downloads the list, and never again once answered either way.
 */
export function RetractionOfferDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const choose = async (interval: 'weekly' | 'daily' | null) => {
    try {
      if (interval) await ipc.setRetractionSchedule(interval, false);
      else await ipc.declineRetractionOffer();
    } finally {
      onOpenChange(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" data-testid="retraction-offer">
        <DialogHeader>
          <DialogTitle>{t('retraction.offer_title')}</DialogTitle>
          <DialogDescription>{t('retraction.offer_body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => void choose(null)} data-testid="offer-no">
            {t('retraction.offer_no')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void choose('daily')}
            data-testid="offer-daily"
          >
            {t('retraction.offer_daily')}
          </Button>
          <Button onClick={() => void choose('weekly')} data-testid="offer-weekly">
            {t('retraction.offer_weekly')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Whether the offer has not been answered yet. A failed read counts as answered: it never nags. */
export async function retractionOfferIsDue(): Promise<boolean> {
  try {
    return !(await ipc.getRetractionStatus()).schedule.offered;
  } catch {
    return false;
  }
}

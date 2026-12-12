// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { MaturityView } from '@notebarn/core';
import { Badge } from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

let cached: Promise<MaturityView[]> | null = null;

/** How far each check can be trusted, read once from the registry in the app. */
function readMaturity(): Promise<MaturityView[]> {
  cached ??= ipc.getIntegrityMaturity().catch(() => {
    cached = null;
    return [];
  });
  return cached;
}

/**
 * The maturity of a check. Every place that shows a check goes through this, so the "Beta" marker
 * comes from the registry (`integrity/maturity.rs`) and nowhere else. While the registry has not
 * answered, the check counts as Beta.
 */
export function useMaturity(checkId: string): MaturityView {
  const [view, setView] = React.useState<MaturityView>({
    checkId,
    beta: true,
    precision: null,
    recall: null,
    n: null,
    date: null,
  });
  React.useEffect(() => {
    let live = true;
    void readMaturity().then((all) => {
      const found = all.find((m) => m.checkId === checkId);
      if (live && found) setView(found);
    });
    return () => {
      live = false;
    };
  }, [checkId]);
  return view;
}

/** The "Beta" marker for a check, or nothing once the check has been measured. */
export function BetaMarker({ checkId }: { checkId: string }) {
  const maturity = useMaturity(checkId);
  if (!maturity.beta) return null;
  return (
    <Badge color="purple" title={t('verify.beta_help')} data-testid={`beta-marker-${checkId}`}>
      {t('verify.beta')}
    </Badge>
  );
}

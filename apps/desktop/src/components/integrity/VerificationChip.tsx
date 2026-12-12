// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { VerificationStatus } from '@notebarn/core';
import { Badge, type BadgeColor } from '@notebarn/ui';
import { CheckCircle2, CircleDashed, CircleHelp, CircleSlash, TriangleAlert } from 'lucide-react';
import { t } from '../../lib/i18n';

const LOOK: Record<
  VerificationStatus | 'none',
  { color: BadgeColor; icon: typeof CheckCircle2; label: () => string; strongText?: boolean }
> = {
  verified: { color: 'green', icon: CheckCircle2, label: () => t('verify.status_verified') },
  details_differ: {
    color: 'yellow',
    strongText: true,
    icon: TriangleAlert,
    label: () => t('verify.status_details_differ'),
  },
  not_found: {
    color: 'orange',
    strongText: true,
    icon: CircleSlash,
    label: () => t('verify.status_not_found'),
  },
  possibly_hallucinated: {
    color: 'red',
    icon: TriangleAlert,
    label: () => t('verify.status_possibly_hallucinated'),
  },
  could_not_check: {
    color: 'gray',
    icon: CircleHelp,
    label: () => t('verify.status_could_not_check'),
  },
  none: { color: 'default', icon: CircleDashed, label: () => t('verify.status_none') },
};

/**
 * The result of a check as an icon and words, never colour alone. "Not checked yet" is the absence
 * of a result, shown when `status` is null.
 */
export function VerificationChip({
  status,
  dismissed = false,
}: {
  status: VerificationStatus | null;
  dismissed?: boolean;
}) {
  const look = LOOK[status ?? 'none'];
  const Icon = look.icon;
  return (
    <Badge
      color={look.color}
      className={`leading-tight ${look.strongText ? 'text-[var(--text-primary)]' : ''}`}
      data-testid="verification-chip"
      data-status={status ?? 'none'}
    >
      <span className="inline-flex items-center gap-1">
        <Icon className="h-3 w-3" aria-hidden="true" />
        {look.label()}
        {dismissed ? ` · ${t('verify.status_dismissed')}` : ''}
      </span>
    </Badge>
  );
}

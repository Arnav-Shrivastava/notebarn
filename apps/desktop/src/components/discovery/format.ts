// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DiscoveryPlan, DiscoveryWork } from '@notebarn/core';
import { t } from '../../lib/i18n';

/** "0.7 %" for a share of the day's allowance. Never shows "0 %" for a request that costs something. */
export function sharePercent(share: number): string {
  const percent = share * 100;
  if (percent <= 0) return '0 %';
  if (percent < 0.1) return '<0.1 %';
  return `${percent < 10 ? percent.toFixed(1) : Math.round(percent)} %`;
}

export function whenText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function dayText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

/** Authors for a row: up to three names, then "and N more". */
export function authorsText(work: DiscoveryWork): string {
  const names = work.authors.map((a) => a.name).filter(Boolean);
  if (names.length <= 3) return names.join(', ');
  return t('format.and_more', { value: names.slice(0, 3).join(', '), value2: names.length - 3 });
}

export function doiUrl(doi: string): string {
  return `https://doi.org/${doi.replace(/^https?:\/\/doi\.org\//i, '')}`;
}

/** The share of the day's allowance a plan costs, as text. */
export function planShare(plan: DiscoveryPlan): string {
  return sharePercent(plan.shareOfAllowance);
}

export function sameWork(a: DiscoveryWork, b: DiscoveryWork): boolean {
  return a.openalexId === b.openalexId;
}

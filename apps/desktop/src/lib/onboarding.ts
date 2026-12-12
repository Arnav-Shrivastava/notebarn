// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ipc } from './ipc';

const DONE_KEY = 'notebarn_onboarding_done';
const BANNER_HIDDEN_KEY = 'notebarn_sample_banner_hidden';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable; the welcome would then be offered again next time.
  }
}

export function markOnboardingDone(): void {
  write(DONE_KEY, '1');
}

/**
 * A first run is a workspace with no pages and no references, on a computer where the welcome
 * has not been answered. Anyone with data already (an update from an earlier version) is never
 * welcomed, and is remembered as done.
 */
export async function isFirstRun(workspaceId: string): Promise<boolean> {
  if (read(DONE_KEY)) return false;
  const references = await ipc.listItems(workspaceId);
  if (references.length > 0) {
    markOnboardingDone();
    return false;
  }
  return true;
}

export function sampleBannerHidden(): boolean {
  return read(BANNER_HIDDEN_KEY) === '1';
}

export function hideSampleBanner(): void {
  write(BANNER_HIDDEN_KEY, '1');
}

/** Show the banner again when sample data is added again. */
export function showSampleBanner(): void {
  write(BANNER_HIDDEN_KEY, null);
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { UpdateOffer } from '@notebarn/core';
import { ipc } from './ipc';

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Looks for a new version a little after start and then once a day, only while the person has that
 * turned on. Finding one only tells the person; nothing is downloaded or installed here.
 */
export function startAutomaticUpdateChecks(onOffer: (offer: UpdateOffer) => void): () => void {
  let told: string | null = null;
  const look = async () => {
    const { settings } = await ipc.getUpdateStatus();
    if (!settings.checkAutomatically) return;
    const offer = await ipc.checkForUpdate();
    if (offer && offer.version !== told) {
      told = offer.version;
      onOffer(offer);
    }
  };
  // Being offline is ordinary: an automatic check that fails says nothing.
  const quietly = () => void look().catch((error) => console.warn('Update check failed:', error));
  const first = window.setTimeout(quietly, FIRST_CHECK_MS);
  const daily = window.setInterval(quietly, EVERY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(daily);
  };
}

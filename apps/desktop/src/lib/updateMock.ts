// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Stands in for the update commands in the browser tests. A test says what a check finds through
// `window.__notebarnMockUpdate`; with checks off it refuses, as the Rust side does.

import type { UpdateNotice, UpdateOffer, UpdateSettings, UpdateStatus } from '@notebarn/core';

const KEY = 'notebarn_mock_update_settings';

interface MockUpdate {
  offer?: UpdateOffer | null;
  notice?: UpdateNotice | null;
  checks?: number;
  installs?: number;
}

declare global {
  interface Window {
    __notebarnMockUpdate?: MockUpdate;
  }
}

function mock(): MockUpdate {
  window.__notebarnMockUpdate ??= {};
  return window.__notebarnMockUpdate;
}

function settings(): UpdateSettings {
  const saved = localStorage.getItem(KEY);
  return saved
    ? (JSON.parse(saved) as UpdateSettings)
    : { checkAutomatically: false, channel: 'stable' };
}

export function status(): UpdateStatus {
  return {
    settings: settings(),
    mode: mock().offer?.mode ?? 'notifyOnly',
    currentVersion: '0.7.0',
    releasesPage: 'https://github.com/Arnav-Shrivastava/notebarn/releases',
  };
}

export function save(next: UpdateSettings): void {
  localStorage.setItem(KEY, JSON.stringify(next));
}

export function check(): UpdateOffer | null {
  if (!settings().checkAutomatically) {
    throw { code: 'UPDATE_CHECKS_OFF', message: 'Update checks are off.' };
  }
  mock().checks = (mock().checks ?? 0) + 1;
  return mock().offer ?? null;
}

export function install(): void {
  mock().installs = (mock().installs ?? 0) + 1;
}

export function takeNotice(): UpdateNotice | null {
  const notice = mock().notice ?? null;
  mock().notice = null;
  return notice;
}

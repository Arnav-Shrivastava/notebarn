// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  // One browser per processor core overloads the development server: tests then time out
  // while the app is still loading.
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:1420',
    trace: 'on-first-retry',
    // Every test starts as someone who has already answered the welcome, so it does not
    // cover the screen. The onboarding tests start from a blank browser instead.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://127.0.0.1:1420',
          localStorage: [{ name: 'notebarn_onboarding_done', value: '1' }],
        },
      ],
    },
  },
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:1420',
    reuseExistingServer: true,
    timeout: 30000,
  },
  // The speed limits are only meaningful with nothing else running, so tests tagged @speed are a
  // project of their own, run one at a time after the rest (see the `test` script).
  projects: [
    {
      name: 'chromium',
      grepInvert: /@speed/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'speed',
      grep: /@speed/,
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});

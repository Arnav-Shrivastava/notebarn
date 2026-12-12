// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { notebarnPreset } from '@notebarn/ui/tailwind-preset';
import type { Config } from 'tailwindcss';

const config: Config = {
  presets: [notebarnPreset as unknown as Config],
  content: ['./index.html', './src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
};

export default config;

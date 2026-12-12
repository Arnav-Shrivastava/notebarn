// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { notebarnPreset } from '../tailwind-preset';
import { getUiVersion, UI_PACKAGE_NAME } from './index';

describe('@notebarn/ui package', () => {
  it('returns ui package metadata', () => {
    expect(UI_PACKAGE_NAME).toBe('@notebarn/ui');
    expect(getUiVersion()).toBe('0.1.0');
  });

  it('exports valid tailwind preset mapping tokens to utilities', () => {
    expect(notebarnPreset).toBeDefined();
    expect(notebarnPreset.theme.extend.colors.page).toBe('var(--bg-page)');
    expect(notebarnPreset.theme.extend.colors.sidebar).toBe('var(--bg-sidebar)');
    expect(notebarnPreset.theme.extend.colors.accent.DEFAULT).toBe('var(--accent)');
    expect(notebarnPreset.theme.extend.borderRadius.md).toBe('var(--r-md)');
    expect(notebarnPreset.theme.extend.boxShadow.popover).toBe('var(--shadow-popover)');
    expect(notebarnPreset.theme.extend.colors.hl.yellow.bg).toBe('var(--hl-yellow-bg)');
  });

  it('provides tokens.css with required variables and font faces', () => {
    const tokensPath = path.resolve(__dirname, 'tokens.css');
    expect(fs.existsSync(tokensPath)).toBe(true);
    const content = fs.readFileSync(tokensPath, 'utf-8');

    // Check surfaces
    expect(content).toContain('--bg-page: #ffffff');
    expect(content).toContain('--bg-sidebar: #f7f6f3');
    expect(content).toContain('--accent: #b4372e');

    // Check dark mode
    expect(content).toContain('@media (prefers-color-scheme: dark)');
    expect(content).toContain(':root[data-theme="dark"]');
    expect(content).toContain(':root[data-theme="light"]');

    // Check 9 block colors
    const colors = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
    for (const c of colors) {
      expect(content).toContain(`--hl-${c}-bg`);
      expect(content).toContain(`--hl-${c}-text`);
    }

    // Check self-hosted fonts
    expect(content).toContain('font-family: "Inter"');
    expect(content).toContain('font-family: "Source Serif 4"');
    expect(content).toContain('font-family: "JetBrains Mono"');
  });

  it('contains self-hosted woff2 font files and OFL license files', () => {
    const fontsDir = path.resolve(__dirname, 'fonts');
    expect(fs.existsSync(path.join(fontsDir, 'inter-latin-wght-normal.woff2'))).toBe(true);
    expect(fs.existsSync(path.join(fontsDir, 'source-serif-4-latin-wght-normal.woff2'))).toBe(true);
    expect(fs.existsSync(path.join(fontsDir, 'jetbrains-mono-latin-wght-normal.woff2'))).toBe(true);
    expect(fs.existsSync(path.join(fontsDir, 'OFL-Inter.txt'))).toBe(true);
    expect(fs.existsSync(path.join(fontsDir, 'OFL-SourceSerif4.txt'))).toBe(true);
    expect(fs.existsSync(path.join(fontsDir, 'OFL-JetBrainsMono.txt'))).toBe(true);
  });
});

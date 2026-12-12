// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * NoteBarn Tailwind Preset
 * Maps tokens from docs/03-design-system.md to utility classes.
 */
export const notebarnPreset = {
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        page: 'var(--bg-page)',
        sidebar: 'var(--bg-sidebar)',
        elevated: 'var(--bg-elevated)',
        surface: 'var(--bg-elevated)',
        hover: 'var(--bg-hover)',
        active: 'var(--bg-active)',
        selected: 'var(--bg-selected)',
        text: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          tertiary: 'var(--text-tertiary)',
          'on-accent': 'var(--text-on-accent)',
        },
        border: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
        },
        'focus-ring': 'var(--focus-ring)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        danger: 'var(--danger)',
        info: 'var(--info)',
        hl: {
          gray: {
            bg: 'var(--hl-gray-bg)',
            text: 'var(--hl-gray-text)',
            pdf: 'var(--hl-gray-pdf)',
          },
          brown: {
            bg: 'var(--hl-brown-bg)',
            text: 'var(--hl-brown-text)',
            pdf: 'var(--hl-brown-pdf)',
          },
          orange: {
            bg: 'var(--hl-orange-bg)',
            text: 'var(--hl-orange-text)',
            pdf: 'var(--hl-orange-pdf)',
          },
          yellow: {
            bg: 'var(--hl-yellow-bg)',
            text: 'var(--hl-yellow-text)',
            pdf: 'var(--hl-yellow-pdf)',
          },
          green: {
            bg: 'var(--hl-green-bg)',
            text: 'var(--hl-green-text)',
            pdf: 'var(--hl-green-pdf)',
          },
          blue: {
            bg: 'var(--hl-blue-bg)',
            text: 'var(--hl-blue-text)',
            pdf: 'var(--hl-blue-pdf)',
          },
          purple: {
            bg: 'var(--hl-purple-bg)',
            text: 'var(--hl-purple-text)',
            pdf: 'var(--hl-purple-pdf)',
          },
          pink: {
            bg: 'var(--hl-pink-bg)',
            text: 'var(--hl-pink-text)',
            pdf: 'var(--hl-pink-pdf)',
          },
          red: {
            bg: 'var(--hl-red-bg)',
            text: 'var(--hl-red-text)',
            pdf: 'var(--hl-red-pdf)',
          },
        },
      },
      borderRadius: {
        sm: 'var(--r-sm)',
        md: 'var(--r-md)',
        lg: 'var(--r-lg)',
        full: 'var(--r-full)',
      },
      boxShadow: {
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)',
      },
      spacing: {
        '0.5': 'var(--space-1)',
        '1': 'var(--space-2)',
        '1.5': 'var(--space-3)',
        '2': 'var(--space-4)',
        '3': 'var(--space-6)',
        '4': 'var(--space-8)',
        '6': 'var(--space-12)',
        '8': 'var(--space-16)',
        '12': 'var(--space-24)',
        '16': 'var(--space-32)',
      },
      fontFamily: {
        sans: ['var(--font-ui)'],
        serif: ['var(--font-serif)'],
        mono: ['var(--font-mono)'],
      },
      transitionDuration: {
        fast: 'var(--duration-fast)',
        normal: 'var(--duration-normal)',
        slow: 'var(--duration-slow)',
      },
      transitionTimingFunction: {
        notebarn: 'var(--ease-default)',
      },
    },
  },
};

export default notebarnPreset;

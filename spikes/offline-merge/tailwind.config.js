// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        notebarn: {
          50: '#fbfbfa',
          100: '#f7f6f3',
          200: '#e9e8e4',
          300: '#dedcd5',
          700: '#37352f',
          800: '#2f2d28',
          900: '#191919',
        },
      },
    },
  },
  plugins: [],
};


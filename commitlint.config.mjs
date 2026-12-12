// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'style',
        'refactor',
        'perf',
        'test',
        'build',
        'ci',
        'chore',
        'revert',
      ],
    ],
    'scope-enum': [
      2,
      'always',
      [
        'landing',
        'desktop',
        'core',
        'ui',
        'editor',
        'db',
        'reader',
        'library',
        'search',
        'canvas',
        'sync',
        'ai',
        'ext',
        'addin',
        'docs',
        'prompts',
        'spikes',
        'ci',
        'deps',
      ],
    ],
  },
};

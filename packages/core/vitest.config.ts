// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { configDefaults, defineConfig } from 'vitest/config';

// The build writes compiled copies of the tests to dist; only the sources are tests.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'dist/**'] },
});

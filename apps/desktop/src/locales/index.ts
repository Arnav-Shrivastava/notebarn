// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { MessageKey } from '../lib/i18n';

/** A translation. It may be partial: what it leaves out is shown in English. */
export type Catalogue = Partial<Record<MessageKey | `${string}_${Intl.LDMLPluralRule}`, string>>;

/**
 * The translations beside English, by language tag (`fr`, `pt-BR`). Add a language by adding its
 * file here; docs/translating.md has the steps.
 */
export const LOCALES: Record<string, Catalogue> = {};

/** For each language, the backend sentences (`backend.en.json`) and what they become. */
export const BACKEND_LOCALES: Record<string, Record<string, string>> = {};

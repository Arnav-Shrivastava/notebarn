// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The words on screen. English is in `locales/en.ts`; other languages are listed in
 * `locales/index.ts`. The language is chosen once, when the app starts: the system's, if there is a
 * translation for it, and English otherwise.
 */

import { type Catalogue, LOCALES } from '../locales';
import { en } from '../locales/en';

/** A made-up language that brackets every translated message, to find text that is not. */
export const PSEUDO_LANGUAGE = 'en-XA';

const LANGUAGE_KEY = 'notebarn_language';

function chooseLanguage(): string {
  let wanted: string[] = [];
  try {
    const stored = localStorage.getItem(LANGUAGE_KEY);
    if (stored) wanted = [stored];
  } catch {
    // Without storage the system language decides.
  }
  if (wanted.length === 0) wanted = [...(globalThis.navigator?.languages ?? [])];
  for (const tag of wanted) {
    if (tag === PSEUDO_LANGUAGE) return tag;
    const found = [tag, tag.split('-')[0] ?? ''].find((name) => name === 'en' || name in LOCALES);
    if (found) return found;
  }
  return 'en';
}

export const language = chooseLanguage();
const catalogue: Catalogue = LOCALES[language] ?? {};
const plurals = new Intl.PluralRules(language === PSEUDO_LANGUAGE ? 'en' : language);

type English = keyof typeof en;
/** A key written as `_one` and `_other` is asked for without the ending, with a `count`. */
export type MessageKey = English | (English extends infer K ? PluralBase<K> : never);
type PluralBase<K> = K extends `${infer Base}_other` ? Base : never;

/** The first of the keys the chosen language has, and failing that the first English has. */
function lookUp(keys: string[]): string | undefined {
  for (const messages of [catalogue, en] as Record<string, string>[]) {
    for (const key of keys) if (messages[key] !== undefined) return messages[key];
  }
  return undefined;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const count = params?.count;
  const forms =
    typeof count === 'number' ? [`${key}_${plurals.select(count)}`, `${key}_other`] : [];
  let text = lookUp([...forms, key]) ?? key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return language === PSEUDO_LANGUAGE ? `⟦${text}⟧` : text;
}

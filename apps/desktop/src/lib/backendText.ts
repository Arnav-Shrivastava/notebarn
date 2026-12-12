// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BACKEND_LOCALES } from '../locales';
import { language, PSEUDO_LANGUAGE } from './i18n';
import { matchTemplate } from './messageTemplate';

/**
 * The sentences the Rust side sends are English. A translation lists each one it covers, from
 * `locales/backend.en.json`, and this swaps them in as they arrive.
 */
const table = BACKEND_LOCALES[language] ?? {};
const patterns = Object.entries(table).filter(([english]) => english.includes('{'));

/** The fields of a reply that hold a sentence meant for a person. */
const SENTENCE_FIELDS = new Set([
  'message',
  'suggestion',
  'warnings',
  'warning',
  'reason',
  'reasons',
  'problem',
  'problems',
  'explanation',
  'hint',
  'host',
]);

export function translateBackend(sentence: string): string {
  if (language === PSEUDO_LANGUAGE) return `⟦${sentence}⟧`;
  const exact = table[sentence];
  if (exact !== undefined) return exact;
  for (const [english, translation] of patterns) {
    const filled = matchTemplate(english, translation, sentence);
    if (filled !== null) return filled;
  }
  return sentence;
}

/** A reply or an error from the backend, in the language on screen. English is left as it is. */
export function translateReply<T>(value: T, field = ''): T {
  if (language === 'en') return value;
  if (typeof value === 'string') {
    return (SENTENCE_FIELDS.has(field) ? translateBackend(value) : value) as T;
  }
  if (Array.isArray(value)) return value.map((item) => translateReply(item, field)) as T;
  if (value === null || typeof value !== 'object') return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, translateReply(item, key)]),
  ) as T;
}

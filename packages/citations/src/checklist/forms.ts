// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * One journal written in several ways, and dates written in several ways, across the references a
 * document cites.
 */

const STOP_WORDS = new Set(['the', 'of', 'and', 'for', 'in', 'on', 'de', 'der', 'des', 'la', 'le']);

interface Name {
  raw: string;
  words: string[];
}

function words(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP_WORDS.has(w));
}

/** A single letter abbreviates only "journal"; elsewhere it is a series letter ("Review A"). */
function shortens(short: string, long: string): boolean {
  if (short === long) return true;
  if (short.length === 1) return short === 'j' && long === 'journal';
  return long.startsWith(short);
}

/** Whether two names are one journal written in full and abbreviated, or differing in small ways. */
export function sameJournal(a: string, b: string): boolean {
  const one = words(a);
  const two = words(b);
  if (one.length === 0 || one.length !== two.length) return false;
  if (one.join(' ') === two.join(' ')) return true;
  const abbreviates = (short: string[], long: string[]) =>
    short.every((word, i) => shortens(word, long[i] ?? ''));
  const [shorter, raw] = one.join('').length <= two.join('').length ? [one, a] : [two, b];
  const longer = shorter === one ? two : one;
  // One word with no full stop may be another journal altogether ("Cell" and "Cells").
  if (shorter.length === 1 && !raw.trim().endsWith('.')) return false;
  return abbreviates(shorter, longer);
}

/** Groups of different spellings that look like one journal. Each group has two or more. */
export function journalForms(names: string[]): string[][] {
  const distinct: Name[] = [...new Set(names.map((n) => n.trim()).filter(Boolean))].map((raw) => ({
    raw,
    words: words(raw),
  }));
  const group = distinct.map((_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (group[at] !== at) at = group[at] ?? at;
    return at;
  };
  // Only names with the same number of words can match, so only those are compared.
  const byLength = new Map<number, number[]>();
  distinct.forEach((name, i) => {
    const same = byLength.get(name.words.length) ?? [];
    for (const j of same) {
      if (sameJournal(name.raw, distinct[j]?.raw ?? '')) group[root(i)] = root(j);
    }
    same.push(i);
    byLength.set(name.words.length, same);
  });
  const forms = new Map<number, string[]>();
  distinct.forEach((name, i) => {
    const key = root(i);
    forms.set(key, [...(forms.get(key) ?? []), name.raw]);
  });
  return [...forms.values()].filter((g) => g.length > 1).map((g) => g.sort());
}

export type DateForm = 'numbers' | 'words' | 'slashes';

/** How a date is written. A year on its own fits every way, so it has no form. */
export function dateForm(date: string): DateForm | null {
  const text = date.trim();
  if (/^\d{4}-\d{2}(-\d{2})?(T.*)?$/.test(text)) return 'numbers';
  if (/^(\d{1,2}[/.])?\d{1,2}[/.]\d{4}$|^\d{4}\/\d{1,2}(\/\d{1,2})?$/.test(text)) return 'slashes';
  if (/\p{L}{3,}/u.test(text) && /\d{4}/.test(text)) return 'words';
  return null;
}

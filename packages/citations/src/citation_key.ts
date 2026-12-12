// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export const STOP_WORDS = new Set([
  'a',
  'about',
  'above',
  'after',
  'again',
  'against',
  'all',
  'am',
  'an',
  'and',
  'any',
  'are',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'being',
  'below',
  'between',
  'both',
  'but',
  'by',
  'can',
  'did',
  'do',
  'does',
  'doing',
  'down',
  'during',
  'each',
  'few',
  'for',
  'from',
  'further',
  'had',
  'has',
  'have',
  'having',
  'he',
  'her',
  'here',
  'hers',
  'herself',
  'him',
  'himself',
  'his',
  'how',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'itself',
  'just',
  'me',
  'more',
  'most',
  'my',
  'myself',
  'no',
  'nor',
  'not',
  'now',
  'of',
  'off',
  'on',
  'once',
  'only',
  'or',
  'other',
  'our',
  'ours',
  'ourselves',
  'out',
  'over',
  'own',
  'same',
  'she',
  'should',
  'so',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'theirs',
  'them',
  'themselves',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'too',
  'under',
  'until',
  'up',
  'very',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'whom',
  'why',
  'with',
  'would',
  'you',
  'your',
  'yours',
  'yourself',
  'yourselves',
]);

export interface CreatorLike {
  firstName?: string | null;
  lastName?: string | null;
  literalName?: string | null;
}

export function extractYear(dateStr?: string | null): string {
  if (!dateStr) return 'nodate';
  const match = dateStr.match(/\b(1[89]\d{2}|20\d{2})\b/);
  return match?.[1] ? match[1] : 'nodate';
}

export function extractAuthor(creators: CreatorLike[]): string {
  for (const c of creators) {
    if (c.lastName) {
      const clean = c.lastName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (clean) return clean;
    }
    if (c.literalName) {
      const firstWord = c.literalName.trim().split(/\s+/)[0] || '';
      const clean = firstWord.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (clean) return clean;
    }
  }
  return 'unknown';
}

export function extractTitleword(title: string): string {
  const words = title.split(/[^a-zA-Z0-9]/);
  for (const word of words) {
    const lower = word.toLowerCase();
    if (lower && !STOP_WORDS.has(lower) && lower.length >= 3) {
      return lower;
    }
  }
  for (const word of words) {
    const lower = word.toLowerCase();
    if (lower) return lower;
  }
  return 'item';
}

export function generateBaseKey(
  pattern: string,
  creators: CreatorLike[],
  date?: string | null,
  title = '',
): string {
  const author = extractAuthor(creators);
  const year = extractYear(date);
  const titleword = extractTitleword(title);

  switch (pattern) {
    case 'authorYYYY':
      return `${author}${year}`;
    case 'authorTitleYYYY':
      return `${author}${titleword}${year}`;
    default:
      return `${author}${year}${titleword}`;
  }
}

function disambiguationSuffix(initialIdx: number): string {
  let idx = initialIdx;
  let s = '';
  while (true) {
    const rem = idx % 26;
    s = String.fromCharCode(97 + rem) + s;
    if (idx < 26) {
      break;
    }
    idx = Math.floor(idx / 26) - 1;
  }
  return s;
}

export function generateCollisionSafeCitationKey(
  pattern: string,
  creators: CreatorLike[],
  date?: string | null,
  title = '',
  existingKeys: Set<string> = new Set(),
): string {
  const base = generateBaseKey(pattern, creators, date, title);
  if (!existingKeys.has(base)) {
    return base;
  }

  let suffixIdx = 0;
  while (true) {
    const suffix = disambiguationSuffix(suffixIdx);
    const candidate = `${base}${suffix}`;
    if (!existingKeys.has(candidate)) {
      return candidate;
    }
    suffixIdx++;
  }
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Creator, CreatorRole } from '../types';

export function parseAuthorString(raw: string, role: CreatorRole = 'author'): Creator {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { name: '', role };
  }

  // If already in "Last, First" format
  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((p) => p.trim());
    if (parts.length >= 2) {
      return {
        lastName: parts[0],
        firstName: parts.slice(1).join(' '),
        name: `${parts.slice(1).join(' ')} ${parts[0]}`,
        role,
      };
    }
  }

  // "First Middle Last" format
  const parts = trimmed.split(' ');
  if (parts.length === 1) {
    return {
      lastName: parts[0],
      name: parts[0],
      role,
    };
  }

  const lastName = parts[parts.length - 1];
  const firstName = parts.slice(0, parts.length - 1).join(' ');
  return {
    firstName,
    lastName,
    name: trimmed,
    role,
  };
}

export function parseMultipleAuthors(raw: string, role: CreatorRole = 'author'): Creator[] {
  if (!raw) return [];

  // Common delimiters: semicolon, " and ", " & "
  const splitBySemicolon = raw.split(/;\s*/);
  if (splitBySemicolon.length > 1) {
    return splitBySemicolon.map((a) => parseAuthorString(a, role)).filter((c) => !!c.name);
  }

  const splitByAnd = raw.split(/\s+(?:and|&)\s+/i);
  if (splitByAnd.length > 1) {
    return splitByAnd.map((a) => parseAuthorString(a, role)).filter((c) => !!c.name);
  }

  return [parseAuthorString(raw, role)].filter((c) => !!c.name);
}

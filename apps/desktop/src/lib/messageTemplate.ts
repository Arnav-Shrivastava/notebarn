// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Fills `translation` with the values found in `message`, when `message` is `english` with its
 * `{names}` filled in. `null` when it is some other sentence.
 */
export function matchTemplate(
  english: string,
  translation: string,
  message: string,
): string | null {
  const names: string[] = [];
  const pattern = english
    .split(/\{(\w+)\}/)
    .map((piece, i) => {
      if (i % 2 === 0) return piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(piece);
      return '([\\s\\S]*?)';
    })
    .join('');
  const found = new RegExp(`^${pattern}$`).exec(message);
  if (!found) return null;
  return names.reduce(
    (text, name, i) => text.split(`{${name}}`).join(found[i + 1] ?? ''),
    translation,
  );
}

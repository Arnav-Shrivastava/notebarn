// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface SnippetPart {
  text: string;
  /** Whether search marked this as the match. */
  match: boolean;
  /** Where the part starts in the snippet; unique, so it can key a list. */
  start: number;
}

/** Splits a search snippet at the `<b>` markers search adds. Everything else is plain text. */
export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let match = false;
  let start = 0;
  for (const piece of snippet.split(/(<b>|<\/b>)/)) {
    if (piece === '<b>') match = true;
    else if (piece === '</b>') match = false;
    else if (piece !== '') parts.push({ text: piece, match, start });
    start += piece.length;
  }
  return parts;
}

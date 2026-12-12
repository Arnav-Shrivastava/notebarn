// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Frontmatter at the top of a Markdown note, as Obsidian writes it:
 *
 *     ---
 *     title: Notes on attention
 *     tags: [ml, reading]
 *     aliases:
 *       - Transformers
 *     ---
 *
 * A small reader for the YAML people actually put there: `key: value`, quoted values, inline
 * lists and `- item` lists. Anything more elaborate (nested maps, multi-line blocks) is not
 * guessed at: its key is reported in `unparsed` and its text is kept as the value.
 */

export interface Frontmatter {
  data: Record<string, string | string[]>;
  /** The Markdown after the frontmatter. */
  body: string;
  /** Keys whose value was too complex to read; their raw text is kept. */
  unparsed: string[];
}

function unquote(value: string): string {
  const v = value.trim();
  if (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    return v.slice(1, -1);
  }
  return v;
}

function parseInlineList(value: string): string[] {
  const inner = value.trim().slice(1, -1);
  if (inner.trim() === '') return [];
  return inner
    .split(',')
    .map((item) => unquote(item))
    .filter((item) => item !== '');
}

export function splitFrontmatter(markdown: string): Frontmatter {
  const normalised = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const open = /^---[ \t]*\n/.exec(normalised);
  if (!open) return { data: {}, body: normalised, unparsed: [] };
  const rest = normalised.slice(open[0].length);
  const close = /^(---|\.\.\.)[ \t]*$/m.exec(rest);
  if (!close) return { data: {}, body: normalised, unparsed: [] };

  const block = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length).replace(/^\n/, '');
  const data: Record<string, string | string[]> = {};
  const unparsed: string[] = [];
  const lines = block.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const match = /^([^\s#:][^:]*?):(?:\s+(.*))?$/.exec(line);
    if (!match) {
      i += 1;
      continue;
    }
    const key = (match[1] ?? '').trim();
    const value = (match[2] ?? '').trim();
    i += 1;
    if (value === '') {
      // Either a `- item` list or a nested block.
      const items: string[] = [];
      const nested: string[] = [];
      while (i < lines.length && /^\s+\S/.test(lines[i] ?? '')) {
        const child = lines[i] ?? '';
        const item = /^\s+-\s+(.*)$/.exec(child);
        if (item) items.push(unquote(item[1] ?? ''));
        else nested.push(child.trim());
        i += 1;
      }
      if (nested.length > 0) {
        unparsed.push(key);
        data[key] = [...items, ...nested].join('\n');
      } else {
        data[key] = items.length > 0 ? items : '';
      }
    } else if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = parseInlineList(value);
    } else if (/^[|>][+-]?$/.test(value)) {
      // A multi-line block scalar: keep its lines as text.
      const block: string[] = [];
      while (i < lines.length && (/^\s+/.test(lines[i] ?? '') || (lines[i] ?? '') === '')) {
        block.push((lines[i] ?? '').trim());
        i += 1;
      }
      unparsed.push(key);
      data[key] = block.join('\n').trim();
    } else {
      data[key] = unquote(value);
    }
  }
  return { data, body, unparsed };
}

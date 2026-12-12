// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocMark, DocNode } from './links';

/**
 * Markdown to page documents, for importing Notion and Obsidian content.
 *
 * It reads the Markdown that those tools write (headings, lists, task lists, tables, quotes,
 * code, math, links, wikilinks, images, callouts) and produces nodes in the editor's own
 * format. It never fetches anything: links and images are turned into something by the
 * `resolve*` hooks, and anything the hooks do not know is reported through `onUnresolved`
 * and kept as plain text, so nothing is silently dropped.
 */

export interface LinkTarget {
  id: string;
  label: string;
}

export interface FileTarget {
  name: string;
  size: string;
  url: string;
}

export type UnresolvedKind = 'link' | 'wikilink' | 'image' | 'embed';

export interface MarkdownOptions {
  /** Turns a link destination or a wikilink target into a link to a page, or `null`. */
  resolvePage?: (target: string, kind: 'link' | 'wikilink') => LinkTarget | null;
  /** Turns an image destination into a source the page can show, or `null`. */
  resolveImage?: (src: string) => string | null;
  /** Turns a destination of a non-image file into an attachment block, or `null`. */
  resolveFile?: (src: string) => FileTarget | null;
  onUnresolved?: (kind: UnresolvedKind, target: string) => void;
}

const CALLOUT_ICONS: Record<string, string> = {
  note: 'ℹ️',
  info: 'ℹ️',
  tip: '💡',
  hint: '💡',
  important: '❗',
  warning: '⚠️',
  caution: '⚠️',
  danger: '🔥',
  error: '🔥',
  success: '✅',
  check: '✅',
  question: '❓',
  quote: '💬',
  example: '📋',
  bug: '🐛',
};

const text = (value: string, marks: DocMark[]): DocNode => ({
  type: 'text',
  text: value,
  ...(marks.length > 0 ? { marks } : {}),
});

const paragraphOf = (content: DocNode[]): DocNode =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };

const BLOCK_ONLY = new Set(['imageBlock', 'fileBlock']);

/**
 * Inline content can include images and attachments, which are blocks in the editor. They
 * cannot sit inside a paragraph, so the text before and after becomes its own paragraph.
 */
function inlineToBlocks(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  let run: DocNode[] = [];
  const flush = () => {
    if (run.length > 0) out.push(paragraphOf(run));
    run = [];
  };
  for (const node of nodes) {
    if (node.type && BLOCK_ONLY.has(node.type)) {
      flush();
      out.push(node);
    } else run.push(node);
  }
  flush();
  return out.length > 0 ? out : [paragraphOf([])];
}

/** For places that only allow inline content, such as headings: blocks are left out. */
const inlineOnly = (nodes: DocNode[]): DocNode[] =>
  nodes.filter((n) => !(n.type && BLOCK_ONLY.has(n.type)));

const sameMarks = (a: DocMark[] | undefined, b: DocMark[] | undefined) =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Joins neighbouring text with the same marks, so "a" + "b" is one node. */
function mergeText(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (
      node.type === 'text' &&
      last?.type === 'text' &&
      sameMarks(node.marks, last.marks) &&
      last.text !== undefined &&
      node.text !== undefined
    ) {
      last.text += node.text;
    } else if (node.type !== 'text' || (node.text ?? '') !== '') {
      out.push({ ...node });
    }
  }
  return out;
}

// Inline

const SAFE_URL = /^(https?:|mailto:)/i;

interface InlineMatch {
  index: number;
  length: number;
  produce: () => DocNode[];
}

function parseInline(source: string, options: MarkdownOptions, marks: DocMark[]): DocNode[] {
  const out: DocNode[] = [];
  let rest = source;

  const rules: { re: RegExp; build: (m: RegExpExecArray) => (() => DocNode[]) | null }[] = [
    {
      // Backslash escapes
      re: /\\([\\`*_{}[\]()#+\-.!|~$<>])/,
      build: (m) => () => [text(m[1] ?? '', marks)],
    },
    {
      re: /`([^`\n]+)`/,
      build: (m) => () => [text(m[1] ?? '', [...marks, { type: 'code' }])],
    },
    {
      // Embedded note or file: ![[name]]
      re: /!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/,
      build: (m) => () => {
        const target = (m[1] ?? '').trim();
        const image = options.resolveImage?.(target);
        if (image)
          return [
            { type: 'imageBlock', attrs: { src: image, alt: target, caption: '', width: '100%' } },
          ];
        const file = options.resolveFile?.(target);
        if (file) return [{ type: 'fileBlock', attrs: { ...file } }];
        options.onUnresolved?.('embed', target);
        return [text(`[[${target}]]`, marks)];
      },
    },
    {
      re: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,
      build: (m) => () => {
        const alt = m[1] ?? '';
        const src = m[2] ?? '';
        const image = options.resolveImage?.(src);
        if (image)
          return [{ type: 'imageBlock', attrs: { src: image, alt, caption: '', width: '100%' } }];
        options.onUnresolved?.('image', src);
        return alt ? [text(alt, marks)] : [];
      },
    },
    {
      // [[Page]], [[Page|label]], [[Page#Heading]]
      re: /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/,
      build: (m) => () => {
        const target = (m[1] ?? '').trim();
        const label = (m[2] ?? target).trim();
        const page = options.resolvePage?.(target, 'wikilink');
        if (page) {
          return [
            {
              type: 'wikilink',
              attrs: { targetId: page.id, targetType: 'page', label, variant: 'link' },
            },
          ];
        }
        options.onUnresolved?.('wikilink', target);
        return [text(label, marks)];
      },
    },
    {
      re: /\[((?:[^[\]]|\[[^\]]*\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,
      build: (m) => () => {
        const label = m[1] ?? '';
        const href = m[2] ?? '';
        const page = SAFE_URL.test(href) ? null : options.resolvePage?.(href, 'link');
        if (page) {
          return [
            {
              type: 'wikilink',
              attrs: {
                targetId: page.id,
                targetType: 'page',
                label: label || page.label,
                variant: 'link',
              },
            },
          ];
        }
        if (SAFE_URL.test(href)) {
          return parseInline(label || href, options, [...marks, { type: 'link', attrs: { href } }]);
        }
        const file = options.resolveFile?.(href);
        if (file) return [{ type: 'fileBlock', attrs: { ...file } }];
        options.onUnresolved?.('link', href);
        return parseInline(label, options, marks);
      },
    },
    {
      re: /<(https?:\/\/[^>\s]+)>/,
      build: (m) => () => [
        text(m[1] ?? '', [...marks, { type: 'link', attrs: { href: m[1] ?? '' } }]),
      ],
    },
    {
      re: /\*\*\*(?!\s)(.+?)(?<!\s)\*\*\*/,
      build: (m) => () =>
        parseInline(m[1] ?? '', options, [...marks, { type: 'bold' }, { type: 'italic' }]),
    },
    {
      re: /\*\*(?!\s)(.+?)(?<!\s)\*\*|__(?!\s)(.+?)(?<!\s)__/,
      build: (m) => () => parseInline(m[1] ?? m[2] ?? '', options, [...marks, { type: 'bold' }]),
    },
    {
      re: /~~(?!\s)(.+?)(?<!\s)~~/,
      build: (m) => () => parseInline(m[1] ?? '', options, [...marks, { type: 'strike' }]),
    },
    {
      re: /\*(?![\s*])(.+?)(?<![\s*])\*|(?<![\w])_(?![\s_])(.+?)(?<![\s_])_(?![\w])/,
      build: (m) => () => parseInline(m[1] ?? m[2] ?? '', options, [...marks, { type: 'italic' }]),
    },
    {
      re: /\$(?![\s$])([^$\n]+?)(?<![\s$])\$(?![\d])/,
      build: (m) => () => [{ type: 'mathInline', attrs: { latex: m[1] ?? '' } }],
    },
    {
      re: /\n/,
      build: () => () => [{ type: 'hardBreak' }],
    },
  ];

  while (rest.length > 0) {
    let best: InlineMatch | null = null;
    for (const rule of rules) {
      const m = rule.re.exec(rest);
      if (!m) continue;
      const produce = rule.build(m);
      if (!produce) continue;
      if (best === null || m.index < best.index) {
        best = { index: m.index, length: m[0].length, produce };
      }
    }
    if (!best) {
      out.push(text(rest, marks));
      break;
    }
    if (best.index > 0) out.push(text(rest.slice(0, best.index), marks));
    out.push(...best.produce());
    rest = rest.slice(best.index + best.length);
  }
  return mergeText(out);
}

// Blocks

const FENCE = /^(\s*)(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const isBlank = (line: string) => line.trim() === '';

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    /^\s*>/.test(line) ||
    LIST_ITEM.test(line) ||
    /^\s*\$\$/.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_SEPARATOR.test(next))
  );
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function indentOf(line: string): number {
  const match = /^[ \t]*/.exec(line)?.[0] ?? '';
  return match.replace(/\t/g, '    ').length;
}

function dedent(line: string, by: number): string {
  let removed = 0;
  let i = 0;
  while (i < line.length && removed < by && (line[i] === ' ' || line[i] === '\t')) {
    removed += line[i] === '\t' ? 4 : 1;
    i += 1;
  }
  return line.slice(i);
}

function parseTable(rows: string[], options: MarkdownOptions): DocNode {
  const [header = '', , ...body] = rows;
  const cell = (type: 'tableHeader' | 'tableCell', value: string): DocNode => ({
    type,
    content: inlineToBlocks(parseInline(value, options, [])),
  });
  const headCells = splitRow(header);
  const width = headCells.length;
  const toRow = (cells: string[], type: 'tableHeader' | 'tableCell'): DocNode => ({
    type: 'tableRow',
    content: Array.from({ length: width }, (_, i) => cell(type, cells[i] ?? '')),
  });
  return {
    type: 'table',
    content: [toRow(headCells, 'tableHeader'), ...body.map((r) => toRow(splitRow(r), 'tableCell'))],
  };
}

interface ListItem {
  kind: 'bullet' | 'ordered' | 'task';
  checked: boolean;
  first: string;
  children: string[];
}

function parseList(lines: string[], options: MarkdownOptions): DocNode[] {
  const baseIndent = indentOf(lines[0] ?? '');
  const items: ListItem[] = [];
  let current: ListItem | null = null;
  for (const line of lines) {
    const match = LIST_ITEM.exec(line);
    if (match && indentOf(line) <= baseIndent) {
      const marker = match[2] ?? '-';
      let body = match[3] ?? '';
      let kind: ListItem['kind'] = /\d/.test(marker) ? 'ordered' : 'bullet';
      let checked = false;
      const task = /^\[([ xX])\]\s+(.*)$/.exec(body);
      if (task && kind === 'bullet') {
        kind = 'task';
        checked = (task[1] ?? ' ').toLowerCase() === 'x';
        body = task[2] ?? '';
      }
      current = { kind, checked, first: body, children: [] };
      items.push(current);
    } else if (current) {
      current.children.push(isBlank(line) ? '' : dedent(line, baseIndent + 2));
    }
  }

  const nodes: DocNode[] = [];
  let group: { kind: ListItem['kind']; items: DocNode[] } | null = null;
  const flush = () => {
    if (!group) return;
    const type =
      group.kind === 'ordered' ? 'orderedList' : group.kind === 'task' ? 'taskList' : 'bulletList';
    nodes.push({ type, content: group.items });
    group = null;
  };
  for (const item of items) {
    if (!group || group.kind !== item.kind) {
      flush();
      group = { kind: item.kind, items: [] };
    }
    const nested = parseBlocks(item.children, options);
    const first = inlineToBlocks(parseInline(item.first, options, []));
    // A list item starts with a paragraph; an image alone gets an empty one before it.
    if (first[0]?.type !== 'paragraph') first.unshift(paragraphOf([]));
    group.items.push({
      type: item.kind === 'task' ? 'taskItem' : 'listItem',
      ...(item.kind === 'task' ? { attrs: { checked: item.checked } } : {}),
      content: [...first, ...nested],
    });
  }
  flush();
  return nodes;
}

/** A standalone image or embed on its own line becomes an image block rather than text. */
function blockFromParagraph(line: string, options: MarkdownOptions): DocNode[] | null {
  const trimmed = line.trim();
  if (
    /^!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)$/.test(trimmed) ||
    /^!\[\[[^\]]+\]\]$/.test(trimmed)
  ) {
    // Parsed without reporting: if this is not a block image, the paragraph path reports it once.
    const nodes = parseInline(trimmed, { ...options, onUnresolved: undefined }, []);
    if (nodes.length === 1 && (nodes[0]?.type === 'imageBlock' || nodes[0]?.type === 'fileBlock')) {
      return nodes;
    }
  }
  return null;
}

function parseBlocks(lines: string[], options: MarkdownOptions): DocNode[] {
  const out: DocNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const next = lines[i + 1];
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[2] ?? '```';
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith(marker.slice(0, 3))) {
        code.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      const body = code.join('\n');
      const language = fence[3] ? fence[3] : null;
      if (language === 'mermaid') {
        out.push({ type: 'mermaidBlock', attrs: { source: body } });
      } else {
        out.push({
          type: 'codeBlock',
          attrs: { language },
          ...(body ? { content: [{ type: 'text', text: body }] } : {}),
        });
      }
      continue;
    }

    if (/^\s*\$\$/.test(line)) {
      const first = line.trim().slice(2);
      const math: string[] = [];
      if (first.endsWith('$$') && first.length >= 2) {
        math.push(first.slice(0, -2));
        i += 1;
      } else {
        if (first) math.push(first);
        i += 1;
        while (i < lines.length && !(lines[i] ?? '').includes('$$')) {
          math.push(lines[i] ?? '');
          i += 1;
        }
        const closing = lines[i] ?? '';
        if (closing.includes('$$')) math.push(closing.slice(0, closing.indexOf('$$')));
        i += 1;
      }
      out.push({ type: 'mathBlock', attrs: { latex: math.join('\n').trim() } });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min((heading[1] ?? '#').length, 3);
      out.push({
        type: 'heading',
        attrs: { level },
        ...(heading[2] ? { content: inlineOnly(parseInline(heading[2], options, [])) } : {}),
      });
      i += 1;
      continue;
    }

    if (HR.test(line)) {
      out.push({ type: 'horizontalRule' });
      i += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? '')) {
        quoted.push((lines[i] ?? '').replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const callout = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(quoted[0] ?? '');
      if (callout) {
        const kind = (callout[1] ?? 'note').toLowerCase();
        const title = (callout[2] ?? '').trim();
        const body = parseBlocks(quoted.slice(1), options);
        const head: DocNode[] = title
          ? [paragraphOf(inlineOnly(parseInline(`**${title}**`, options, [])))]
          : [];
        const content = [...head, ...body];
        out.push({
          type: 'callout',
          attrs: { icon: CALLOUT_ICONS[kind] ?? '📌', color: 'blue' },
          content: content.length > 0 ? content : [paragraphOf([])],
        });
      } else {
        const content = parseBlocks(quoted, options);
        out.push({ type: 'blockquote', content: content.length > 0 ? content : [paragraphOf([])] });
      }
      continue;
    }

    if (line.includes('|') && next !== undefined && TABLE_SEPARATOR.test(next)) {
      const rows = [line, next];
      i += 2;
      while (i < lines.length && !isBlank(lines[i] ?? '') && (lines[i] ?? '').includes('|')) {
        rows.push(lines[i] ?? '');
        i += 1;
      }
      out.push(parseTable(rows, options));
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const block: string[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? '';
        if (isBlank(current)) {
          // A blank line continues the list only if more list or indented text follows.
          const following = lines[i + 1];
          if (following !== undefined && (LIST_ITEM.test(following) || indentOf(following) >= 2)) {
            block.push('');
            i += 1;
            continue;
          }
          break;
        }
        if (LIST_ITEM.test(current) || indentOf(current) >= 2) {
          block.push(current);
          i += 1;
          continue;
        }
        break;
      }
      out.push(...parseList(block, options));
      continue;
    }

    const standalone = blockFromParagraph(line, options);
    if (standalone) {
      out.push(...standalone);
      i += 1;
      continue;
    }

    const paragraph: string[] = [line.trimEnd()];
    i += 1;
    while (
      i < lines.length &&
      !isBlank(lines[i] ?? '') &&
      !startsBlock(lines[i] ?? '', lines[i + 1])
    ) {
      paragraph.push((lines[i] ?? '').trimEnd());
      i += 1;
    }
    out.push(...inlineToBlocks(parseInline(paragraph.join('\n').trim(), options, [])));
  }
  return out;
}

/** The page document for a piece of Markdown. Always valid: an empty input gives one empty paragraph. */
export function markdownToDoc(markdown: string, options: MarkdownOptions = {}): DocNode {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content = parseBlocks(lines, options);
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
}

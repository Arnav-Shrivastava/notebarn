// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode } from './links';

/**
 * Page documents to Markdown and to static HTML, for exporting.
 *
 * Both walk the same document the editor saves. Links to other pages and embedded files are
 * handed to hooks, so the caller decides where they point in the exported folder.
 */

export interface DocExportOptions {
  /** A heading for the page. Left out when empty. */
  title?: string;
  /** The path of another page relative to this one, or `null` when it is not in the export. */
  pageHref?: (pageId: string) => string | null;
  /** Where an image or file ends up in the export. Embedded `data:` sources should be written out. */
  assetHref?: (src: string, name: string) => string;
}

const asset = (options: DocExportOptions, src: string, name: string): string =>
  options.assetHref ? options.assetHref(src, name) : src.startsWith('data:') ? '' : src;

// Markdown

function mdInline(node: DocNode, options: DocExportOptions, footnotes: string[]): string {
  switch (node.type) {
    case 'hardBreak':
      return '  \n';
    case 'citation':
      return `(${String(node.attrs?.fallbackLabel ?? '')})`;
    case 'mathInline':
      return `$${String(node.attrs?.latex ?? '')}$`;
    case 'crossRef':
      return `@${String(node.attrs?.label ?? '')}`;
    case 'footnoteRef':
      footnotes.push(String(node.attrs?.text ?? ''));
      return `[^${footnotes.length}]`;
    case 'wikilink': {
      const label = String(node.attrs?.label ?? '');
      const href = options.pageHref?.(String(node.attrs?.targetId ?? ''));
      return href ? `[${label}](${encodeURI(href)})` : label;
    }
    default:
      break;
  }
  let text = node.text ?? '';
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') text = `**${text}**`;
    else if (mark.type === 'italic') text = `*${text}*`;
    else if (mark.type === 'strike') text = `~~${text}~~`;
    else if (mark.type === 'code') text = `\`${text}\``;
    else if (mark.type === 'link') text = `[${text}](${String(mark.attrs?.href ?? '')})`;
  }
  return text;
}

function mdBlock(
  node: DocNode,
  options: DocExportOptions,
  footnotes: string[],
  indent = '',
): string {
  const kids = node.content ?? [];
  const inline = () => kids.map((k) => mdInline(k, options, footnotes)).join('');
  const blocks = (sep = '\n\n') =>
    kids.map((k) => mdBlock(k, options, footnotes, indent)).join(sep);
  switch (node.type) {
    case 'doc':
      return blocks();
    case 'paragraph':
      return inline();
    case 'heading':
      return `${'#'.repeat(Number(node.attrs?.level) || 1)} ${inline()}`;
    case 'blockquote':
      return blocks()
        .split('\n')
        .map((l) => `> ${l}`.trimEnd())
        .join('\n');
    case 'horizontalRule':
      return '---';
    case 'codeBlock':
      return `\`\`\`${String(node.attrs?.language ?? '')}\n${kids.map((c) => c.text ?? '').join('')}\n\`\`\``;
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return kids
        .map((item, i) => {
          const marker =
            node.type === 'orderedList'
              ? `${i + 1}. `
              : node.type === 'taskList'
                ? `- [${item.attrs?.checked ? 'x' : ' '}] `
                : '- ';
          const pad = ' '.repeat(marker.length);
          const parts = (item.content ?? []).map((c) => mdBlock(c, options, footnotes));
          const [head = '', ...rest] = parts;
          const nested = rest.map((r) =>
            r
              .split('\n')
              .map((l) => (l ? `${pad}${l}` : l))
              .join('\n'),
          );
          return `${marker}${head}${nested.length > 0 ? `\n${nested.join('\n')}` : ''}`;
        })
        .join('\n');
    case 'callout': {
      const icon = node.attrs?.icon ? `${String(node.attrs.icon)} ` : '💡 ';
      return `> ${icon}${blocks().split('\n').join('\n> ')}`;
    }
    case 'toggle':
      return `<details><summary>${String(node.attrs?.title ?? 'Toggle')}</summary>\n\n${blocks()}\n</details>`;
    case 'mathBlock':
      return `$$\n${String(node.attrs?.latex ?? '')}\n$$`;
    case 'quoteBlock': {
      const page = node.attrs?.pageNumber ? ` (p. ${String(node.attrs.pageNumber)})` : '';
      return `> “${String(node.attrs?.quote ?? '')}”${page}`;
    }
    case 'theoremBlock': {
      const kind = String(node.attrs?.kind ?? 'theorem');
      const title = node.attrs?.title ? ` (${String(node.attrs.title)})` : '';
      return `**${kind.charAt(0).toUpperCase()}${kind.slice(1)}${title}.** ${blocks()}`;
    }
    case 'imageBlock': {
      const alt = String(node.attrs?.alt ?? '');
      const href = asset(options, String(node.attrs?.src ?? ''), alt || 'image');
      const caption = node.attrs?.caption ? `\n\n*${String(node.attrs.caption)}*` : '';
      return href
        ? `![${alt}](${encodeURI(href)})${caption}`
        : `*[Image: ${alt || 'not exported'}]*`;
    }
    case 'figureBlock': {
      const caption = kids.map((k) => mdInline(k, options, footnotes)).join('');
      const src = String(node.attrs?.src ?? '');
      const href = src ? asset(options, src, caption || 'figure') : '';
      return `${href ? `![${caption}](${encodeURI(href)})\n\n` : ''}*Figure: ${caption}*`;
    }
    case 'fileBlock': {
      const name = String(node.attrs?.name ?? 'attachment');
      const href = asset(options, String(node.attrs?.url ?? ''), name);
      return href ? `[${name}](${encodeURI(href)})` : `*[File: ${name}]*`;
    }
    case 'bookmarkBlock':
    case 'embedBlock': {
      const url = String(node.attrs?.url ?? node.attrs?.src ?? '');
      return url ? `<${url}>` : '';
    }
    case 'mermaidBlock':
      return `\`\`\`mermaid\n${String(node.attrs?.source ?? '')}\n\`\`\``;
    case 'tocBlock':
      return '[Table of contents]';
    case 'databaseBlock':
      return '[Database]';
    case 'bibliographyBlock':
      return '[Bibliography]';
    case 'drawingBlock':
      return '[Drawing]';
    case 'table': {
      const rows = kids.map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((c) => mdBlock(c, options, footnotes))
            .join(' ')
            .replace(/\|/g, '\\|')
            .replace(/\n/g, ' ')
            .trim(),
        ),
      );
      if (rows.length === 0) return '';
      const [head = [], ...body] = rows;
      const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
      return [line(head), line(head.map(() => '---')), ...body.map(line)].join('\n');
    }
    default:
      return kids.length > 0 ? blocks('\n') : '';
  }
}

export function docToMarkdown(doc: DocNode, options: DocExportOptions = {}): string {
  const footnotes: string[] = [];
  const body = mdBlock(doc, options, footnotes);
  const lines: string[] = [];
  if (options.title) lines.push(`# ${options.title}`, '');
  lines.push(body);
  if (footnotes.length > 0) lines.push('', ...footnotes.map((text, i) => `[^${i + 1}]: ${text}`));
  return `${lines.join('\n').trimEnd()}\n`;
}

// HTML

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const safeHref = (href: string): string =>
  /^(https?:|mailto:|#|[\w./%~-]+$)/i.test(href) ? href : '#';

function htmlInline(node: DocNode, options: DocExportOptions, footnotes: string[]): string {
  switch (node.type) {
    case 'hardBreak':
      return '<br>';
    case 'citation':
      return `<span class="citation">(${escapeHtml(String(node.attrs?.fallbackLabel ?? ''))})</span>`;
    case 'mathInline':
      return `<code class="math">${escapeHtml(String(node.attrs?.latex ?? ''))}</code>`;
    case 'crossRef':
      return `@${escapeHtml(String(node.attrs?.label ?? ''))}`;
    case 'footnoteRef':
      footnotes.push(String(node.attrs?.text ?? ''));
      return `<sup><a href="#fn${footnotes.length}" id="fnref${footnotes.length}">${footnotes.length}</a></sup>`;
    case 'wikilink': {
      const label = escapeHtml(String(node.attrs?.label ?? ''));
      const href = options.pageHref?.(String(node.attrs?.targetId ?? ''));
      return href ? `<a href="${escapeHtml(safeHref(encodeURI(href)))}">${label}</a>` : label;
    }
    default:
      break;
  }
  let html = escapeHtml(node.text ?? '');
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') html = `<strong>${html}</strong>`;
    else if (mark.type === 'italic') html = `<em>${html}</em>`;
    else if (mark.type === 'strike') html = `<s>${html}</s>`;
    else if (mark.type === 'code') html = `<code>${html}</code>`;
    else if (mark.type === 'link') {
      html = `<a href="${escapeHtml(safeHref(String(mark.attrs?.href ?? '')))}">${html}</a>`;
    }
  }
  return html;
}

function htmlBlock(node: DocNode, options: DocExportOptions, footnotes: string[]): string {
  const kids = node.content ?? [];
  const inline = () => kids.map((k) => htmlInline(k, options, footnotes)).join('');
  const blocks = () => kids.map((k) => htmlBlock(k, options, footnotes)).join('\n');
  switch (node.type) {
    case 'doc':
      return blocks();
    case 'paragraph':
      return `<p>${inline()}</p>`;
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 6);
      return `<h${level}>${inline()}</h${level}>`;
    }
    case 'blockquote':
      return `<blockquote>\n${blocks()}\n</blockquote>`;
    case 'horizontalRule':
      return '<hr>';
    case 'codeBlock':
      return `<pre><code>${escapeHtml(kids.map((c) => c.text ?? '').join(''))}</code></pre>`;
    case 'bulletList':
      return `<ul>\n${blocks()}\n</ul>`;
    case 'orderedList':
      return `<ol>\n${blocks()}\n</ol>`;
    case 'taskList':
      return `<ul class="tasks">\n${blocks()}\n</ul>`;
    case 'listItem':
      return `<li>${blocks()}</li>`;
    case 'taskItem':
      return `<li><input type="checkbox" disabled${node.attrs?.checked ? ' checked' : ''}> ${blocks()}</li>`;
    case 'callout':
      return `<aside class="callout"><span aria-hidden="true">${escapeHtml(String(node.attrs?.icon ?? '💡'))}</span>\n${blocks()}\n</aside>`;
    case 'toggle':
      return `<details><summary>${escapeHtml(String(node.attrs?.title ?? 'Toggle'))}</summary>\n${blocks()}\n</details>`;
    case 'mathBlock':
      return `<pre class="math">${escapeHtml(String(node.attrs?.latex ?? ''))}</pre>`;
    case 'quoteBlock':
      return `<blockquote>“${escapeHtml(String(node.attrs?.quote ?? ''))}”${node.attrs?.pageNumber ? ` (p. ${escapeHtml(String(node.attrs.pageNumber))})` : ''}</blockquote>`;
    case 'theoremBlock': {
      const kind = String(node.attrs?.kind ?? 'theorem');
      const title = node.attrs?.title ? ` (${String(node.attrs.title)})` : '';
      return `<div class="theorem"><strong>${escapeHtml(`${kind.charAt(0).toUpperCase()}${kind.slice(1)}${title}.`)}</strong>\n${blocks()}\n</div>`;
    }
    case 'imageBlock': {
      const alt = String(node.attrs?.alt ?? '');
      const href = asset(options, String(node.attrs?.src ?? ''), alt || 'image');
      const caption = node.attrs?.caption
        ? `<figcaption>${escapeHtml(String(node.attrs.caption))}</figcaption>`
        : '';
      return href
        ? `<figure><img src="${escapeHtml(safeHref(encodeURI(href)))}" alt="${escapeHtml(alt)}">${caption}</figure>`
        : `<p><em>[Image: ${escapeHtml(alt || 'not exported')}]</em></p>`;
    }
    case 'figureBlock': {
      const caption = inline();
      const src = String(node.attrs?.src ?? '');
      const href = src ? asset(options, src, caption || 'figure') : '';
      return `<figure>${href ? `<img src="${escapeHtml(safeHref(encodeURI(href)))}" alt="">` : ''}<figcaption>${caption}</figcaption></figure>`;
    }
    case 'fileBlock': {
      const name = String(node.attrs?.name ?? 'attachment');
      const href = asset(options, String(node.attrs?.url ?? ''), name);
      return href
        ? `<p><a href="${escapeHtml(safeHref(encodeURI(href)))}">${escapeHtml(name)}</a></p>`
        : `<p><em>[File: ${escapeHtml(name)}]</em></p>`;
    }
    case 'bookmarkBlock':
    case 'embedBlock': {
      const url = String(node.attrs?.url ?? node.attrs?.src ?? '');
      return url ? `<p><a href="${escapeHtml(safeHref(url))}">${escapeHtml(url)}</a></p>` : '';
    }
    case 'mermaidBlock':
      return `<pre class="diagram">${escapeHtml(String(node.attrs?.source ?? ''))}</pre>`;
    case 'tocBlock':
    case 'databaseBlock':
    case 'bibliographyBlock':
    case 'drawingBlock':
      return `<p><em>[${{ tocBlock: 'Table of contents', databaseBlock: 'Database', bibliographyBlock: 'Bibliography', drawingBlock: 'Drawing' }[node.type]}]</em></p>`;
    case 'table': {
      const rows = kids.map((row, r) => {
        const cells = (row.content ?? []).map((cell) => {
          const tag = r === 0 || cell.type === 'tableHeader' ? 'th' : 'td';
          return `<${tag}>${(cell.content ?? []).map((c) => (c.type === 'paragraph' ? (c.content ?? []).map((k) => htmlInline(k, options, footnotes)).join('') : htmlBlock(c, options, footnotes))).join('<br>')}</${tag}>`;
        });
        return `<tr>${cells.join('')}</tr>`;
      });
      return `<table>\n${rows.join('\n')}\n</table>`;
    }
    default:
      return kids.length > 0 ? blocks() : '';
  }
}

const STYLE = `body{font:16px/1.6 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#2b2a27}
a{color:#b4372e}pre{background:#f7f6f3;padding:.75rem;overflow:auto}code{font-family:ui-monospace,Consolas,monospace}
table{border-collapse:collapse}th,td{border:1px solid #ddd;padding:.3rem .6rem}img{max-width:100%}
.callout{background:#f7f6f3;padding:.6rem .9rem;border-radius:6px}blockquote{border-left:3px solid #ddd;margin-left:0;padding-left:1rem}
ul.tasks{list-style:none;padding-left:0}`;

/** A complete, self-contained HTML page for one document. */
export function docToHtml(doc: DocNode, options: DocExportOptions = {}): string {
  const footnotes: string[] = [];
  const body = htmlBlock(doc, options, footnotes);
  const notes =
    footnotes.length > 0
      ? `<hr>\n<ol class="footnotes">\n${footnotes.map((t, i) => `<li id="fn${i + 1}">${escapeHtml(t)} <a href="#fnref${i + 1}">↩</a></li>`).join('\n')}\n</ol>`
      : '';
  const title = escapeHtml(options.title ?? '');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title || 'Notebarn page'}</title>\n<style>${STYLE}</style>\n</head>\n<body>\n<main>\n${title ? `<h1>${title}</h1>\n` : ''}${body}\n${notes}\n</main>\n</body>\n</html>\n`;
}

/** The index page of an HTML export: a list of links. */
export function htmlIndex(
  title: string,
  entries: { href: string; label: string; depth: number }[],
): string {
  const items = entries
    .map(
      (e) =>
        `<li style="margin-left:${e.depth * 1.25}rem"><a href="${escapeHtml(safeHref(encodeURI(e.href)))}">${escapeHtml(e.label)}</a></li>`,
    )
    .join('\n');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>${STYLE}li{list-style:none}</style>\n</head>\n<body>\n<main>\n<h1>${escapeHtml(title)}</h1>\n<ul>\n${items}\n</ul>\n</main>\n</body>\n</html>\n`;
}

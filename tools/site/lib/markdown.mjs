// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Reads a part of a Markdown file of the repository (README.md, INSTALL.md) and turns it into
// HTML, so a page of the website says exactly what the file says. The pages never copy the words.

import fs from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import { ROOT } from '../config.mjs';
import { slug } from './html.mjs';

/** Splits a document into its sections by heading: `{ level, title, body }` in order. */
export function sectionsOf(markdown) {
  const lines = markdown.split('\n');
  const sections = [];
  let current = null;
  let inFence = false;
  for (const line of lines) {
    if (/^```/.test(line)) inFence = !inFence;
    const heading = !inFence && /^(#{1,6}) +(.*)$/.exec(line);
    if (heading) {
      current = { level: heading[1].length, title: heading[2].trim(), body: [] };
      sections.push(current);
    } else if (current) {
      current.body.push(line);
    }
  }
  return sections.map((s) => ({ ...s, body: s.body.join('\n').trim() }));
}

/**
 * The text under a heading, up to the next heading of the same or a higher level, with the
 * deeper headings it contains. Throws if the heading is missing, so a renamed heading in the
 * source file fails the build instead of dropping text from the site.
 */
export function readSection(file, title, { withHeading = false } = {}) {
  const sections = sectionsOf(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const start = sections.findIndex((s) => s.title === title);
  if (start < 0) throw new Error(`${file} has no heading "${title}"`);
  const level = sections[start].level;
  let end = start + 1;
  while (end < sections.length && sections[end].level > level) end += 1;
  return sections
    .slice(start, end)
    .map((s, i) => {
      const heading = i === 0 && !withHeading ? '' : `${'#'.repeat(s.level)} ${s.title}\n\n`;
      return `${heading}${s.body}`;
    })
    .join('\n\n')
    .trim();
}

/** Where a link in INSTALL.md or README.md points once the text is on the website. */
function fixLink(href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  return `https://github.com/__REPO__/blob/main/${href.replace(/^\.\//, '')}`;
}

/** Markdown to HTML. Relative links to repository files become links to the file on GitHub. */
export function render(markdown, { repoUrl, headingOffset = 0 } = {}) {
  const renderer = new marked.Renderer();
  renderer.link = ({ href, title, tokens }) => {
    const text = renderer.parser.parseInline(tokens);
    let target = fixLink(href);
    if (target.includes('__REPO__')) {
      target = target.replace(`https://github.com/__REPO__`, repoUrl);
    }
    const external = /^https?:/.test(target);
    const t = title ? ` title="${title}"` : '';
    return `<a href="${target}"${t}${external ? ' rel="noopener"' : ''}>${text}</a>`;
  };
  renderer.heading = ({ tokens, depth }) => {
    const text = renderer.parser.parseInline(tokens);
    const level = Math.min(6, depth + headingOffset);
    const plain = text.replace(/<[^>]+>/g, '');
    return `<h${level} id="${slug(plain)}">${text}</h${level}>\n`;
  };
  return marked.parse(markdown, { renderer, gfm: true, async: false });
}

/** Only the text directly under a heading, without the sections below it. */
export function readBody(file, title) {
  const sections = sectionsOf(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const found = sections.find((s) => s.title === title);
  if (!found) throw new Error(`${file} has no heading "${title}"`);
  return found.body;
}

/** The whole file below its first heading. */
export function readWithoutTitle(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return text.replace(/^# .*\n+/, '').trim();
}

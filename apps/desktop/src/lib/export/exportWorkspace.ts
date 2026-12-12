// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DocNode, docToHtml, docToMarkdown, htmlIndex, type Page } from '@notebarn/core';
import { strToU8, zipSync } from 'fflate';
import { t } from '../i18n';
import { ipc } from '../ipc';
import { readPageDocument } from '../pageDocument';

export type ExportFormat = 'markdown' | 'html';

export interface ExportSummary {
  pages: number;
  databases: number;
  assets: number;
  filename: string;
}

interface Built {
  /** A zip, or a single file for one page with no images. */
  bytes: Uint8Array;
  mime: string;
  summary: ExportSummary;
}

const FORBIDDEN = /[<>:"/\\|?*]/g;

/** A name that is safe as a file or folder name on Windows, macOS and Linux. */
export function safeName(title: string, fallback = t('exportWorkspace.untitled_2')): string {
  // Control characters are not allowed in file names either.
  const printable = [...title].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('');
  const cleaned = printable
    .replace(FORBIDDEN, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return (cleaned || fallback).slice(0, 80);
}

const MIME_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
};

function decodeDataUrl(src: string): { bytes: Uint8Array; extension: string } | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src);
  if (!match) return null;
  const mime = match[1] ?? 'application/octet-stream';
  const payload = match[3] ?? '';
  try {
    const binary = match[2] ? atob(payload) : decodeURIComponent(payload);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return { bytes, extension: MIME_EXTENSION[mime] ?? 'bin' };
  } catch {
    return null;
  }
}

/** The path from the folder of one file to another file, both relative to the export root. */
export function relativePath(fromFile: string, toFile: string): string {
  const from = fromFile.split('/').slice(0, -1);
  const to = toFile.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/');
}

interface PageEntry {
  page: Page;
  /** Path of the page's file inside the export, without the extension. */
  stem: string;
  doc: DocNode;
}

/** Lays pages out as a tree: a page with sub-pages gets a folder of the same name. */
function layout(pages: Page[], usedPaths: Set<string>, root: string): Map<string, string> {
  const children = new Map<string | null, Page[]>();
  const ids = new Set(pages.map((p) => p.id));
  for (const page of pages) {
    const parent = page.parentPageId && ids.has(page.parentPageId) ? page.parentPageId : null;
    children.set(parent, [...(children.get(parent) ?? []), page]);
  }
  const stems = new Map<string, string>();
  const walk = (parent: string | null, directory: string) => {
    const list = (children.get(parent) ?? [])
      .slice()
      .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    for (const page of list) {
      let name = safeName(page.title);
      let stem = directory ? `${directory}/${name}` : name;
      for (let n = 2; usedPaths.has(stem.toLowerCase()); n++) {
        name = `${safeName(page.title)} (${n})`;
        stem = directory ? `${directory}/${name}` : name;
      }
      usedPaths.add(stem.toLowerCase());
      stems.set(page.id, stem);
      walk(page.id, stem);
    }
  };
  walk(null, root);
  return stems;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function cellText(value: unknown, options: Map<string, string>): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map((v) => options.get(String(v)) ?? String(v)).join(', ');
  if (typeof value === 'object') {
    const d = value as { start?: string; end?: string | null; name?: string };
    if (typeof d.start === 'string') return d.end ? `${d.start} → ${d.end}` : d.start;
    return JSON.stringify(value);
  }
  if (typeof value === 'boolean') return value ? t('exportWorkspace.yes') : t('exportWorkspace.no');
  return options.get(String(value)) ?? String(value);
}

async function databaseCsv(
  databaseId: string,
): Promise<{ csv: string; rowPages: { rowId: string; pageId: string; title: string }[] }> {
  const properties = (await ipc.listProperties(databaseId)).filter(
    (p) => p.propertyType !== 'rollup' && p.propertyType !== 'formula',
  );
  const optionNames = new Map<string, string>();
  for (const p of properties) {
    try {
      const config = p.config
        ? (JSON.parse(p.config) as { options?: { id: string; name: string }[] })
        : null;
      for (const o of config?.options ?? []) optionNames.set(o.id, o.name);
    } catch {
      // A property with unreadable settings is exported with its raw values.
    }
  }
  const lines = [properties.map((p) => csvCell(p.name)).join(',')];
  const titleProperty = properties.find((p) => p.propertyType === 'title');
  const rowPages: { rowId: string; pageId: string; title: string }[] = [];
  let offset = 0;
  for (;;) {
    const result = await ipc.queryDatabaseRows(databaseId, {
      sorts: [],
      aggregates: [],
      limit: 500,
      offset,
    });
    for (const row of result.rows) {
      const values = JSON.parse(row.valuesJson) as Record<string, unknown>;
      lines.push(properties.map((p) => csvCell(cellText(values[p.id], optionNames))).join(','));
      if (row.pageId && titleProperty) {
        rowPages.push({
          rowId: row.id,
          pageId: row.pageId,
          title: String(values[titleProperty.id] ?? t('exportWorkspace.untitled_2')),
        });
      }
    }
    offset += result.rows.length;
    if (result.rows.length === 0 || offset >= Number(result.total)) break;
  }
  return { csv: `${lines.join('\n')}\n`, rowPages };
}

/**
 * Builds an export of a whole workspace as Markdown or static HTML, with embedded images
 * written to an `assets` folder. The library of references has its own export in the Library.
 */
export async function buildWorkspaceExport(
  workspaceId: string,
  format: ExportFormat,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<Built> {
  const extension = format === 'markdown' ? 'md' : 'html';
  const pages = await ipc.listPages(workspaceId);
  const databases = (await ipc.listDatabases(workspaceId)).filter(
    (d) => !d.isBuiltin || d.name === 'Projects' || d.name === 'Tasks',
  );

  const files: Record<string, Uint8Array> = {};
  const usedPaths = new Set<string>();
  const stems = layout(pages, usedPaths, '');

  // Database tables, and the pages of their rows.
  const rowEntries: PageEntry[] = [];
  const databasePaths: string[] = [];
  const csvJobs: { db: (typeof databases)[number]; stem: string }[] = [];
  for (const db of databases) {
    const name = safeName(db.name, t('exportWorkspace.database'));
    let stem = `databases/${name}`;
    for (let n = 2; usedPaths.has(stem.toLowerCase()); n++) stem = `databases/${name} (${n})`;
    usedPaths.add(stem.toLowerCase());
    csvJobs.push({ db, stem });
  }
  const total = pages.length + csvJobs.length;
  let done = 0;

  for (const { db, stem } of csvJobs) {
    const { csv, rowPages } = await databaseCsv(db.id);
    files[`${stem}.csv`] = strToU8(csv);
    databasePaths.push(`${stem}.csv`);
    for (const row of rowPages) {
      let rowStem = `${stem}/${safeName(row.title)}`;
      for (let n = 2; usedPaths.has(rowStem.toLowerCase()); n++)
        rowStem = `${stem}/${safeName(row.title)} (${n})`;
      usedPaths.add(rowStem.toLowerCase());
      rowEntries.push({
        page: { id: row.pageId, title: row.title } as Page,
        stem: rowStem,
        doc: await readPageDocument(row.pageId),
      });
    }
    done += 1;
    onProgress(done, total);
  }

  const entries: PageEntry[] = [];
  for (const page of pages) {
    entries.push({
      page,
      stem: stems.get(page.id) ?? safeName(page.title),
      doc: await readPageDocument(page.id),
    });
    done += 1;
    onProgress(done, total);
  }
  entries.push(...rowEntries);

  const stemById = new Map(entries.map((e) => [e.page.id, e.stem]));
  const assetBySource = new Map<string, string>();
  let assetCount = 0;

  const render = (entry: PageEntry): string => {
    const here = `${entry.stem}.${extension}`;
    const options = {
      title: entry.page.title,
      pageHref: (id: string) => {
        const target = stemById.get(id);
        return target ? relativePath(here, `${target}.${extension}`) : null;
      },
      assetHref: (src: string, name: string) => {
        if (!src.startsWith('data:')) return src;
        let path = assetBySource.get(src);
        if (!path) {
          const decoded = decodeDataUrl(src);
          if (!decoded) return '';
          assetCount += 1;
          path = `assets/${String(assetCount).padStart(3, '0')}-${safeName(name, 'file')}.${decoded.extension}`;
          files[path] = decoded.bytes;
          assetBySource.set(src, path);
        }
        return relativePath(here, path);
      },
    };
    return format === 'markdown'
      ? docToMarkdown(entry.doc, options)
      : docToHtml(entry.doc, options);
  };

  for (const entry of entries) files[`${entry.stem}.${extension}`] = strToU8(render(entry));

  // An index so the export can be opened from one place.
  const sorted = [...entries].sort((a, b) => a.stem.localeCompare(b.stem));
  if (format === 'html') {
    files['index.html'] = strToU8(
      htmlIndex(
        t('exportWorkspace.notebarn_export'),
        sorted.map((e) => ({
          href: `${e.stem}.html`,
          label: e.page.title || t('exportWorkspace.untitled'),
          depth: e.stem.split('/').length - 1,
        })),
      ),
    );
  } else {
    files['index.md'] = strToU8(
      t('exportWorkspace.notebarn_export_2', {
        value: sorted
          .map(
            (e) =>
              `${'  '.repeat(e.stem.split('/').length - 1)}- [${e.page.title || t('exportWorkspace.untitled_2')}](${encodeURI(`${e.stem}.md`)})`,
          )
          .join('\n'),
        value2: databasePaths.length
          ? `\n## Databases\n\n${databasePaths.map((p) => `- [${p.slice(10, -4)}](${encodeURI(p)})`).join('\n')}\n`
          : '',
      }),
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `notebarn-${format === 'markdown' ? 'markdown' : 'html'}-export-${stamp}.zip`;
  return {
    bytes: zipSync(files, { level: 6 }),
    mime: 'application/zip',
    summary: { pages: entries.length, databases: csvJobs.length, assets: assetCount, filename },
  };
}

/** One page as a file, or as a zip with its images when it has any. */
export async function buildPageExport(
  page: Page,
  format: ExportFormat,
): Promise<Built & { downloadName: string }> {
  const extension = format === 'markdown' ? 'md' : 'html';
  const doc = await readPageDocument(page.id);
  const files: Record<string, Uint8Array> = {};
  let assets = 0;
  const here = `${safeName(page.title)}.${extension}`;
  const options = {
    title: page.title,
    assetHref: (src: string, name: string) => {
      if (!src.startsWith('data:')) return src;
      const decoded = decodeDataUrl(src);
      if (!decoded) return '';
      assets += 1;
      const path = `assets/${String(assets).padStart(3, '0')}-${safeName(name, 'file')}.${decoded.extension}`;
      files[path] = decoded.bytes;
      return path;
    },
  };
  const text = format === 'markdown' ? docToMarkdown(doc, options) : docToHtml(doc, options);
  const summary = { pages: 1, databases: 0, assets, filename: here };
  if (assets === 0) {
    return {
      bytes: strToU8(text),
      mime: format === 'markdown' ? 'text/markdown' : 'text/html',
      summary,
      downloadName: here,
    };
  }
  files[here] = strToU8(text);
  return {
    bytes: zipSync(files, { level: 6 }),
    mime: 'application/zip',
    summary,
    downloadName: `${safeName(page.title)}.zip`,
  };
}

/** Saves bytes as a file through the browser's download. */
export function downloadBytes(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

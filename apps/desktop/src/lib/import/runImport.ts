// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  type DocNode,
  type ImportPlan,
  type ImportSource,
  isImagePath,
  markdownToDoc,
  type PlanColumn,
  type PlanDatabase,
  type PlanPage,
  type PlanWarning,
  parseLooseDate,
  parseNumberCell,
  resolveAttachment,
  resolvePageKey,
  splitMulti,
} from '@notebarn/core';
import { t } from '../i18n';
import { ipc } from '../ipc';
import { writeNewPageDocument } from '../pageDocument';
import { inlineDatabase, table } from '../templates/docBuilder';

/** Attachments larger than this are not copied into pages; they are reported instead. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  pdf: 'application/pdf',
};

export interface ImportOutcome {
  /** The page everything was added under. */
  containerPageId: string;
  pages: number;
  databases: number;
  rows: number;
  attachmentsCopied: number;
  /** Links and files that could not be matched, so people can see what to fix. */
  unresolved: { kind: string; target: string; page: string }[];
  warnings: PlanWarning[];
  milliseconds: number;
}

export interface ImportProgress {
  done: number;
  total: number;
  label: string;
}

const extensionOf = (path: string): string => {
  const dot = path.lastIndexOf('.');
  return dot < 0 ? '' : path.slice(dot + 1).toLowerCase();
};

function dataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;
const URL_VALUE = /^https?:\/\/[^\s/]+/i;

/** The Markdown references in a page that might point at an attachment. */
function referencedFiles(markdown: string): string[] {
  const found = new Set<string>();
  for (const m of markdown.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (m[1] && !/^[a-z]+:/i.test(m[1])) found.add(m[1]);
  }
  for (const m of markdown.matchAll(/!\[\[([^\]|#]+)/g)) if (m[1]) found.add(m[1].trim());
  return [...found];
}

/**
 * The column type to actually create. Types the engine validates strictly fall back to text
 * if any value would be refused, so a stray bad cell never costs a whole column.
 */
function usableType(column: PlanColumn, db: PlanDatabase): PlanColumn['type'] {
  const values = db.rows.map((r) => (r.cells[column.name] ?? '').trim()).filter((v) => v !== '');
  if (column.type === 'url' && !values.every((v) => URL_VALUE.test(v))) return 'text';
  if (column.type === 'email' && !values.every((v) => EMAIL.test(v))) return 'text';
  if (column.type === 'multi_select' || column.type === 'select') {
    if (column.options.length > 190) return 'text';
  }
  return column.type;
}

const optionId = (index: number) => `opt-${index + 1}`;

interface Counters {
  pages: number;
  databases: number;
  rows: number;
  attachments: number;
}

/**
 * Turns an import plan into pages, databases and rows. Everything lands under one new page, so
 * the import can be removed by deleting that page, and a failure part-way takes back what was
 * made. Nothing existing is changed.
 */
export async function runImport(
  plan: ImportPlan,
  source: ImportSource,
  workspaceId: string,
  onProgress: (progress: ImportProgress) => void = () => undefined,
): Promise<ImportOutcome> {
  const started = performance.now();
  const label = plan.source === 'notion' ? 'Notion' : 'Obsidian';
  const created = { databases: [] as string[], container: '' };
  const counters: Counters = { pages: 0, databases: 0, rows: 0, attachments: 0 };
  const unresolved: ImportOutcome['unresolved'] = [];
  const warnings: PlanWarning[] = [...plan.warnings];
  const total =
    plan.pages.length +
    plan.databases.length +
    plan.databases.reduce((n, d) => n + d.rows.length, 0);
  let done = 0;
  // Let the screen repaint and other work run every so often, so a long import never freezes
  // the window and the progress bar keeps moving.
  const tick = async (what: string) => {
    done += 1;
    onProgress({ done, total, label: what });
    if (done % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  };

  try {
    const container = await ipc.createPage({
      workspaceId,
      parentPageId: null,
      title: t('runImport.imported_from', {
        label,
        value: new Date().toLocaleDateString(undefined, { dateStyle: 'medium' }),
      }),
      icon: '📥',
      coverUrl: null,
      position: null,
    });
    created.container = container.id;
    await writeNewPageDocument(
      workspaceId,
      container.id,
      markdownToDoc(t('runImport.everything_from_your_import_is_under', { label })),
    );

    // Pages and databases get their ids first, so links between them can be resolved.
    const idByKey = new Map<string, string>();
    const databaseKeys = new Set(plan.databases.map((d) => d.key));
    const rowPageKeys = new Set(
      plan.pages.filter((p) => p.parentKey && databaseKeys.has(p.parentKey)).map((p) => p.key),
    );
    const pageByKey = new Map(plan.pages.map((p) => [p.key, p]));

    const makePage = async (page: PlanPage, parentId: string): Promise<void> => {
      const made = await ipc.createPage({
        workspaceId,
        parentPageId: parentId,
        title: page.title,
        icon: page.kind === 'folder' ? '📁' : null,
        coverUrl: null,
        position: null,
      });
      idByKey.set(page.key, made.id);
      counters.pages += 1;
      await tick(page.title);
    };

    // Parents before children, whatever order the files came in.
    const pending = plan.pages.filter((p) => !rowPageKeys.has(p.key));
    let guard = pending.length + 1;
    while (pending.length > 0 && guard > 0) {
      guard -= 1;
      for (let i = pending.length - 1; i >= 0; i--) {
        const page = pending[i];
        if (!page) continue;
        const parent = page.parentKey;
        const parentId = parent === null ? container.id : idByKey.get(parent);
        if (parentId !== undefined) {
          await makePage(page, parentId);
          pending.splice(i, 1);
        }
      }
    }
    for (const page of pending) {
      warnings.push({
        message: t('runImport.had_a_missing_parent_and_was', { title: page.title }),
        path: page.sourcePath,
      });
      await makePage(page, container.id);
    }

    // Databases: a page holding the table, the typed properties and the rows.
    const rowPageIdByKey = new Map<string, string>();
    const databaseJobs: {
      db: PlanDatabase;
      pageId: string;
      databaseId: string;
      rows: { rowId: string; pageKey: string | null }[];
    }[] = [];
    for (const db of plan.databases) {
      const parentId = db.parentKey ? (idByKey.get(db.parentKey) ?? container.id) : container.id;
      const database = await ipc.createDatabase({
        workspaceId,
        name: db.title,
        description: null,
        icon: null,
        pageId: null,
      });
      created.databases.push(database.id);
      counters.databases += 1;
      const properties = await ipc.listProperties(database.id);
      const titleProperty = properties.find((p) => p.propertyType === 'title');
      const titleColumn = db.columns[0];
      const columnIds = new Map<string, string>();
      if (titleProperty && titleColumn) {
        const renamed = titleColumn.name.trim() || t('runImport.name');
        await ipc.updateProperty(titleProperty.id, { name: renamed });
        columnIds.set(titleColumn.name, titleProperty.id);
      }
      const usedNames = new Set([titleColumn?.name.trim() || t('runImport.name')]);
      for (const column of db.columns.slice(1)) {
        const type = usableType(column, db);
        let name = column.name.trim() || t('runImport.column');
        for (let n = 2; usedNames.has(name); n++)
          name = `${column.name.trim() || t('runImport.column')} (${n})`;
        usedNames.add(name);
        const config =
          type === 'select' || type === 'multi_select'
            ? JSON.stringify({
                options: column.options.map((o, i) => ({
                  id: optionId(i),
                  name: o,
                  color: 'default',
                })),
              })
            : null;
        const property = await ipc.createProperty({
          databaseId: database.id,
          name,
          propertyType: type,
          config,
          description: column.note ?? null,
        });
        columnIds.set(column.name, property.id);
      }

      const rows: { rowId: string; pageKey: string | null }[] = [];
      for (const row of db.rows) {
        const values: Record<string, unknown> = {};
        for (const column of db.columns) {
          const raw = (row.cells[column.name] ?? '').trim();
          const id = columnIds.get(column.name);
          if (raw === '' || !id) continue;
          if (id === titleProperty?.id) {
            values[id] = raw;
            continue;
          }
          const type = usableType(column, db);
          if (type === 'number') {
            const n = parseNumberCell(raw);
            if (n !== null) values[id] = n;
          } else if (type === 'checkbox') values[id] = ['yes', 'true'].includes(raw.toLowerCase());
          else if (type === 'date') {
            const [start, end] = raw.split(/\s+→\s+/);
            const s = parseLooseDate(start ?? '');
            const e = end ? parseLooseDate(end) : null;
            if (s) values[id] = e ? { start: s, end: e } : { start: s };
          } else if (type === 'select') {
            const at = column.options.indexOf(raw);
            if (at >= 0) values[id] = optionId(at);
          } else if (type === 'multi_select') {
            values[id] = splitMulti(raw)
              .map((v) => column.options.indexOf(v))
              .filter((at) => at >= 0)
              .map(optionId);
          } else values[id] = raw;
        }
        if (titleProperty && values[titleProperty.id] === undefined)
          values[titleProperty.id] = row.title;
        const made = await ipc.createRow({ databaseId: database.id, values });
        counters.rows += 1;
        rows.push({ rowId: made.id, pageKey: row.pageKey });
        if (row.pageKey) {
          const rowPage = await ipc.ensureRowPage(made.id);
          rowPageIdByKey.set(row.pageKey, rowPage.id);
          idByKey.set(row.pageKey, rowPage.id);
        }
        await tick(row.title);
      }

      const page = await ipc.createPage({
        workspaceId,
        parentPageId: parentId,
        title: db.title,
        icon: '🗂️',
        coverUrl: null,
        position: null,
      });
      idByKey.set(db.key, page.id);
      counters.pages += 1;
      databaseJobs.push({ db, pageId: page.id, databaseId: database.id, rows });
      await tick(db.title);
    }

    // Attachments are read once, when a page mentions them, and kept as data in the page.
    const dataByPath = new Map<string, { url: string; size: number } | null>();
    const loadAttachment = async (path: string): Promise<{ url: string; size: number } | null> => {
      if (dataByPath.has(path)) return dataByPath.get(path) ?? null;
      const entry = plan.attachments.find((a) => a.path === path);
      let result: { url: string; size: number } | null = null;
      if (entry && entry.size <= MAX_ATTACHMENT_BYTES) {
        const bytes = await source.readBytes(`${plan.sourcePrefix}${path}`);
        result = {
          url: dataUrl(bytes, MIME[extensionOf(path)] ?? 'application/octet-stream'),
          size: bytes.length,
        };
        counters.attachments += 1;
      } else if (entry) {
        warnings.push({
          message: t('runImport.is_more_than_the_limit_so', {
            name: entry.name,
            value: formatSize(entry.size),
            value2: formatSize(MAX_ATTACHMENT_BYTES),
          }),
          path,
        });
      }
      dataByPath.set(path, result);
      return result;
    };

    // Convert every page's Markdown, now that all ids exist.
    const writePage = async (page: PlanPage, pageId: string) => {
      const fromPath = page.sourcePath;
      const files = new Map<string, { url: string; size: number }>();
      for (const ref of referencedFiles(page.markdown)) {
        const attachment = resolveAttachment(plan, fromPath, ref);
        if (!attachment) continue;
        const loaded = await loadAttachment(attachment.path);
        if (loaded) files.set(ref, loaded);
      }
      const attachmentFor = (ref: string) => files.get(ref) ?? null;
      const doc: DocNode = markdownToDoc(page.markdown, {
        resolvePage: (target, kind) => {
          const key = resolvePageKey(plan, fromPath, target, kind);
          const id = key ? idByKey.get(key) : undefined;
          const found = key
            ? (pageByKey.get(key) ?? plan.databases.find((d) => d.key === key))
            : undefined;
          return id && found ? { id, label: found.title } : null;
        },
        resolveImage: (src) => {
          const attachment = resolveAttachment(plan, fromPath, src);
          return attachment && isImagePath(attachment.path)
            ? (attachmentFor(src)?.url ?? null)
            : null;
        },
        resolveFile: (src) => {
          const attachment = resolveAttachment(plan, fromPath, src);
          const loaded = attachment ? attachmentFor(src) : null;
          return attachment && loaded
            ? { name: attachment.name, size: formatSize(loaded.size), url: loaded.url }
            : null;
        },
        onUnresolved: (kind, target) => unresolved.push({ kind, target, page: page.title }),
      });
      const properties = Object.entries(page.properties);
      if (plan.source === 'obsidian' && properties.length > 0) {
        doc.content = [
          table(
            [t('runImport.property'), t('runImport.value')],
            properties.map(([key, value]) => [
              key,
              Array.isArray(value) ? value.join(', ') : value,
            ]),
          ),
          ...(doc.content ?? []),
        ];
      }
      await writeNewPageDocument(workspaceId, pageId, doc);
    };

    for (const page of plan.pages) {
      const pageId = idByKey.get(page.key);
      if (
        !pageId ||
        page.kind === 'folder' ||
        (page.markdown.trim() === '' && Object.keys(page.properties).length === 0)
      )
        continue;
      await writePage(page, pageId);
    }
    for (const job of databaseJobs) {
      await writeNewPageDocument(workspaceId, job.pageId, {
        type: 'doc',
        content: [inlineDatabase(job.databaseId)],
      });
    }

    return {
      containerPageId: container.id,
      pages: counters.pages,
      databases: counters.databases,
      rows: counters.rows,
      attachmentsCopied: counters.attachments,
      unresolved,
      warnings,
      milliseconds: performance.now() - started,
    };
  } catch (error) {
    // Take back what was made: the container page (and so its children) goes to the Trash, and
    // the databases are removed.
    if (created.container) await ipc.deletePage(created.container).catch(() => undefined);
    for (const id of created.databases) await ipc.deleteDatabase(id).catch(() => undefined);
    throw new Error(
      `The import stopped and what it had added was taken back. Nothing else was changed. ${
        error instanceof Error ? error.message : ''
      }`.trim(),
    );
  }
}

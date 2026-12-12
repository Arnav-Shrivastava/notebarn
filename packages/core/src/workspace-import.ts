// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { parseCsv } from './csv';
import { splitFrontmatter } from './frontmatter';

/**
 * Reading a Notion export or an Obsidian vault into an import plan.
 *
 * Both parsers work on an abstract file source and write nothing: they produce a plan (pages,
 * databases, attachments, and what could not be mapped) that the wizard shows before anything
 * is created. Turning the plan into pages is done by the app.
 */

/** The warnings a person reads. English by default; the app replaces them with its own. */
export const importMessages = {
  emptyTable: (title: string) => `The table "${title}" is empty.`,
  unreadProperties: (title: string, names: string) =>
    `Some properties of "${title}" were too complex to read (${names}); their text was kept.`,
  unmatchedPages: (count: number, title: string) =>
    `${count} page${count === 1 ? '' : 's'} in "${title}" matched no table row and will be imported as plain pages.`,
};

export interface ImportFile {
  /** Path inside the export, with `/` separators. */
  path: string;
  size: number;
}

export interface ImportSource {
  files: ImportFile[];
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
}

export type ColumnType =
  | 'text'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'url'
  | 'email'
  | 'select'
  | 'multi_select';

export interface PlanColumn {
  name: string;
  type: ColumnType;
  /** The distinct values of a select or multi-select column. */
  options: string[];
  /** Why the column was kept as text, when it was. */
  note?: string;
}

export interface PlanPage {
  key: string;
  parentKey: string | null;
  title: string;
  /** `folder` is a container made from a directory that had no note of its own. */
  kind: 'page' | 'folder';
  sourcePath: string;
  /** The Markdown body, without frontmatter or the property lines Notion adds to rows. */
  markdown: string;
  /** Frontmatter, or the properties Notion printed on a row page. */
  properties: Record<string, string | string[]>;
}

export interface PlanRow {
  title: string;
  /** Cell text by column name, as exported. */
  cells: Record<string, string>;
  /** The page of this row, when the export has one. */
  pageKey: string | null;
}

export interface PlanDatabase {
  key: string;
  parentKey: string | null;
  title: string;
  sourcePath: string;
  columns: PlanColumn[];
  rows: PlanRow[];
}

export interface PlanAttachment {
  path: string;
  name: string;
  size: number;
  isImage: boolean;
}

export interface PlanWarning {
  message: string;
  path?: string;
}

export interface ImportPlan {
  source: 'notion' | 'obsidian';
  /** The top folder removed from every path in the plan. Add it back to read a file from the source. */
  sourcePrefix: string;
  pages: PlanPage[];
  databases: PlanDatabase[];
  attachments: PlanAttachment[];
  warnings: PlanWarning[];
  /** Things in the export that have no home in Notebarn, in words. */
  unmapped: string[];
  /** How to find a page from a path, a Notion id or a title (all lower case). */
  lookup: {
    byPath: Record<string, string>;
    byNotionId: Record<string, string>;
    byTitle: Record<string, string[]>;
  };
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

export const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

export const isImagePath = (path: string): boolean => IMAGE_EXTENSIONS.has(extensionOf(path));

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const dirName = (path: string): string => {
  const at = path.lastIndexOf('/');
  return at < 0 ? '' : path.slice(0, at);
};
const stripExtension = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Resolves `../x` and `./x` against a directory, without leaving the export. */
export function joinPath(directory: string, relative: string): string {
  const parts = directory ? directory.split('/') : [];
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

/** If every file sits under one top-level folder, drop it. */
function stripCommonRoot(files: ImportFile[]): { files: ImportFile[]; prefix: string } {
  if (files.length === 0) return { files, prefix: '' };
  const first = files[0]?.path.split('/')[0] ?? '';
  const shared = files.every((f) => f.path.includes('/') && f.path.split('/')[0] === first);
  if (!shared) return { files, prefix: '' };
  return {
    files: files.map((f) => ({ ...f, path: f.path.slice(first.length + 1) })),
    prefix: `${first}/`,
  };
}

// Column types

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** A Notion date as `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, or null if the text is not a date. */
export function parseLooseDate(raw: string): string | null {
  const value = raw.trim();
  const iso = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(value);
  if (iso) {
    const date = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return iso[4] ? `${date}T${iso[4]}:${iso[5]}` : date;
  }
  const long = /^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM)?)?$/i.exec(
    value,
  );
  if (long) {
    const month = MONTHS.indexOf((long[1] ?? '').toLowerCase());
    if (month < 0) return null;
    const day = String(Number(long[2])).padStart(2, '0');
    const date = `${long[3]}-${String(month + 1).padStart(2, '0')}-${day}`;
    if (!long[4]) return date;
    let hour = Number(long[4]);
    const meridiem = (long[6] ?? '').toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    return `${date}T${String(hour).padStart(2, '0')}:${long[5]}`;
  }
  return null;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const NUMBER_COMMAS = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/;
const URL_VALUE = /^https?:\/\/\S+$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;
const CHECKED = new Set(['yes', 'no', 'true', 'false']);

export function parseNumberCell(raw: string): number | null {
  const value = raw.trim();
  if (NUMBER.test(value)) return Number(value);
  if (NUMBER_COMMAS.test(value)) return Number(value.replace(/,/g, ''));
  return null;
}

/** Splits a multi-select cell ("a, b, c") into its values. */
export const splitMulti = (raw: string): string[] =>
  raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v !== '');

/** Works out the type of each column of an exported table from what is in it. */
export function inferColumns(headers: string[], rows: Record<string, string>[]): PlanColumn[] {
  return headers.map((name, index) => {
    if (index === 0) return { name, type: 'text', options: [] };
    const values = rows.map((r) => (r[name] ?? '').trim()).filter((v) => v !== '');
    if (values.length === 0) return { name, type: 'text', options: [] };
    if (values.some((v) => /\.md\)|notion\.so\//i.test(v))) {
      return { name, type: 'text', options: [], note: 'Notion relation, kept as text' };
    }
    if (values.every((v) => parseNumberCell(v) !== null))
      return { name, type: 'number', options: [] };
    if (values.every((v) => CHECKED.has(v.toLowerCase())))
      return { name, type: 'checkbox', options: [] };
    if (
      values.every((v) => {
        const [start, end] = v.split(/\s+→\s+/);
        return (
          parseLooseDate(start ?? '') !== null &&
          (end === undefined || parseLooseDate(end) !== null)
        );
      })
    ) {
      return { name, type: 'date', options: [] };
    }
    if (values.every((v) => URL_VALUE.test(v))) return { name, type: 'url', options: [] };
    if (values.every((v) => EMAIL.test(v))) return { name, type: 'email', options: [] };

    const tokens = values.flatMap(splitMulti);
    const distinctTokens = [...new Set(tokens)];
    const looksMulti =
      values.some((v) => v.includes(', ')) &&
      distinctTokens.length <= 30 &&
      // Tags repeat across rows; free text with commas rarely does.
      distinctTokens.length < tokens.length &&
      distinctTokens.every((t) => t.length <= 40);
    if (looksMulti) return { name, type: 'multi_select', options: distinctTokens };
    const distinct = [...new Set(values)];
    if (distinct.length <= 12 && distinct.length <= Math.max(3, values.length * 0.5)) {
      return { name, type: 'select', options: distinct };
    }
    return { name, type: 'text', options: [] };
  });
}

// Notion

const NOTION_NAME = /^(.*?)\s+([0-9a-f]{32})$/i;

function splitNotionName(name: string): { title: string; id: string | null } {
  const match = NOTION_NAME.exec(name);
  return match
    ? { title: (match[1] ?? '').trim(), id: (match[2] ?? '').toLowerCase() }
    : { title: name.trim(), id: null };
}

/** The `Key: value` lines Notion prints under a row page's title, and where they end. */
function readNotionProperties(
  lines: string[],
  from: number,
): { properties: Record<string, string>; end: number } {
  const properties: Record<string, string> = {};
  let i = from;
  while (i < lines.length && lines[i]?.trim() === '') i += 1;
  let end = from;
  let sawAny = false;
  while (i < lines.length) {
    const match = /^([^:\n]{1,80}):\s+(.*)$/.exec(lines[i] ?? '');
    if (!match) break;
    properties[(match[1] ?? '').trim()] = (match[2] ?? '').trim();
    sawAny = true;
    i += 1;
    end = i;
  }
  return sawAny ? { properties, end } : { properties: {}, end: from };
}

function emptyPlan(source: ImportPlan['source']): ImportPlan {
  return {
    source,
    sourcePrefix: '',
    pages: [],
    databases: [],
    attachments: [],
    warnings: [],
    unmapped: [],
    lookup: { byPath: {}, byNotionId: {}, byTitle: {} },
  };
}

/** Records another title a page can be found by (a note title or an alias). */
function addTitle(plan: ImportPlan, title: string, key: string) {
  const t = title.toLowerCase();
  const existing = plan.lookup.byTitle[t];
  if (existing) existing.push(key);
  else plan.lookup.byTitle[t] = [key];
}

function addLookup(plan: ImportPlan, key: string, title: string, path: string, id: string | null) {
  plan.lookup.byPath[path.toLowerCase()] = key;
  if (id) plan.lookup.byNotionId[id] = key;
  addTitle(plan, title, key);
}

export async function parseNotionExport(source: ImportSource): Promise<ImportPlan> {
  const plan = emptyPlan('notion');
  const { files, prefix } = stripCommonRoot(source.files);
  plan.sourcePrefix = prefix;
  const fileByPath = new Map(files.map((f, i) => [f.path, source.files[i]?.path ?? f.path]));
  const read = (path: string) => source.readText(fileByPath.get(path) ?? path);

  const mdFiles = files.filter((f) => extensionOf(f.path) === 'md');
  const csvFiles = files.filter((f) => extensionOf(f.path) === 'csv');

  // A node is "Name <id>" at some directory. Pages, databases and folders all have one.
  interface Node {
    key: string;
    kind: 'page' | 'database' | 'folder';
  }
  const nodes = new Map<string, Node>(); // by `dir/Name <id>` (no extension)
  let counter = 0;
  const newKey = (prefix: string) => {
    counter += 1;
    return `${prefix}-${counter}`;
  };

  // Databases first: prefer the "_all" export, which has every column and row.
  const csvByBase = new Map<string, string>();
  for (const f of csvFiles) {
    const dir = dirName(f.path);
    const name = stripExtension(baseName(f.path));
    const isAll = name.endsWith('_all');
    const base = isAll ? name.slice(0, -4) : name;
    const id = joinPath(dir, base);
    if (isAll || !csvByBase.has(id)) csvByBase.set(id, f.path);
  }
  for (const [id, path] of csvByBase) {
    const { title, id: notionId } = splitNotionName(baseName(id));
    const key = newKey('db');
    nodes.set(id, { key, kind: 'database' });
    plan.databases.push({
      key,
      parentKey: null,
      title: title || 'Database',
      sourcePath: path,
      columns: [],
      rows: [],
    });
    if (notionId) plan.lookup.byNotionId[notionId] = key;
  }

  // Pages
  const pageNodes: { file: ImportFile; id: string; key: string }[] = [];
  for (const f of mdFiles) {
    const id = stripExtension(f.path);
    const key = newKey('page');
    nodes.set(id, { key, kind: 'page' });
    pageNodes.push({ file: f, id, key });
  }

  // Folders: a directory that is neither a page's nor a database's home but holds content.
  const ensureFolder = (directory: string): string | null => {
    if (directory === '') return null;
    const existing = nodes.get(directory);
    if (existing) return existing.key;
    const { title } = splitNotionName(baseName(directory));
    const key = newKey('folder');
    nodes.set(directory, { key, kind: 'folder' });
    plan.pages.push({
      key,
      parentKey: ensureFolder(dirName(directory)),
      title: title || 'Folder',
      kind: 'folder',
      sourcePath: directory,
      markdown: '',
      properties: {},
    });
    return key;
  };
  const parentOf = (path: string): { key: string | null; database: boolean } => {
    const directory = dirName(path);
    if (directory === '') return { key: null, database: false };
    const node = nodes.get(directory);
    if (node) return { key: node.key, database: node.kind === 'database' };
    return { key: ensureFolder(directory), database: false };
  };

  for (const { file, id, key } of pageNodes) {
    const markdown = await read(file.path);
    const { title: nameTitle, id: notionId } = splitNotionName(baseName(id));
    const parent = parentOf(file.path);
    const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
    let start = 0;
    let title = nameTitle;
    const heading = /^#\s+(.*)$/.exec(lines[0] ?? '');
    if (heading) {
      title = (heading[1] ?? '').trim() || nameTitle;
      start = 1;
    }
    let properties: Record<string, string> = {};
    if (parent.database) {
      const read = readNotionProperties(lines, start);
      properties = read.properties;
      start = read.end;
    }
    const body = lines.slice(start).join('\n').replace(/^\n+/, '');
    plan.pages.push({
      key,
      parentKey: parent.key,
      title: title || 'Untitled',
      kind: 'page',
      sourcePath: file.path,
      markdown: body,
      properties,
    });
    addLookup(plan, key, title || nameTitle, file.path, notionId);
  }

  // Database tables: columns, rows, and the row pages that belong to them.
  for (const db of plan.databases) {
    const csvId = [...csvByBase.entries()].find(([, p]) => p === db.sourcePath)?.[0] ?? '';
    db.parentKey = parentOf(`${csvId}.csv`).key;
    const records = parseCsv(await read(db.sourcePath));
    const headers = (records[0] ?? []).map((h) => h.trim());
    if (headers.length === 0) {
      plan.warnings.push({ message: importMessages.emptyTable(db.title), path: db.sourcePath });
      continue;
    }
    const rows = records
      .slice(1)
      .map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ''])));
    db.columns = inferColumns(headers, rows);
    const titleColumn = headers[0] ?? '';
    const rowPages = plan.pages.filter((p) => p.parentKey === db.key);
    const used = new Set<string>();
    for (const row of rows) {
      const title = (row[titleColumn] ?? '').trim();
      const page = rowPages.find((p) => !used.has(p.key) && p.title === title);
      if (page) used.add(page.key);
      db.rows.push({ title: title || 'Untitled', cells: row, pageKey: page?.key ?? null });
    }
    for (const c of db.columns) {
      if (c.note)
        plan.unmapped.push(`${db.title}: column "${c.name}" is a ${c.note.toLowerCase()}.`);
    }
    const orphans = rowPages.filter((p) => !used.has(p.key));
    if (orphans.length > 0) {
      plan.warnings.push({
        message: importMessages.unmatchedPages(orphans.length, db.title),
        path: db.sourcePath,
      });
      for (const page of orphans) page.parentKey = db.parentKey;
    }
  }

  // Everything else is an attachment (images, PDFs, ...), unless it is a table.
  for (const f of files) {
    const ext = extensionOf(f.path);
    if (ext === 'md' || ext === 'csv') continue;
    plan.attachments.push({
      path: f.path,
      name: baseName(f.path),
      size: f.size,
      isImage: isImagePath(f.path),
    });
  }
  return plan;
}

// Obsidian

export async function parseObsidianVault(source: ImportSource): Promise<ImportPlan> {
  const plan = emptyPlan('obsidian');
  const files = source.files.filter((f) => !f.path.split('/').some((seg) => seg.startsWith('.')));
  const { files: relativeFiles, prefix } = stripCommonRoot(files);
  plan.sourcePrefix = prefix;
  const toSource = new Map(relativeFiles.map((f, i) => [f.path, files[i]?.path ?? f.path]));
  const read = (path: string) => source.readText(toSource.get(path) ?? path);

  const notes = relativeFiles.filter((f) => extensionOf(f.path) === 'md');
  const noteDirs = new Set(notes.map((n) => dirName(n.path)));
  let counter = 0;
  const newKey = (prefix: string) => {
    counter += 1;
    return `${prefix}-${counter}`;
  };

  const folderKeys = new Map<string, string>();
  const noteKeyByStem = new Map<string, string>(); // "dir/name" -> page key, for folder notes
  const noteKeys = new Map<string, string>();
  for (const n of notes) {
    const key = newKey('page');
    noteKeys.set(n.path, key);
    noteKeyByStem.set(stripExtension(n.path), key);
  }

  // A folder with a note of the same name ("Projects/Projects.md") is that note's children.
  const ensureFolder = (directory: string): string | null => {
    if (directory === '') return null;
    const existing = folderKeys.get(directory);
    if (existing) return existing;
    const folderNote = noteKeyByStem.get(`${directory}/${baseName(directory)}`);
    if (folderNote) {
      folderKeys.set(directory, folderNote);
      return folderNote;
    }
    const key = newKey('folder');
    folderKeys.set(directory, key);
    plan.pages.push({
      key,
      parentKey: ensureFolder(dirName(directory)),
      title: baseName(directory),
      kind: 'folder',
      sourcePath: directory,
      markdown: '',
      properties: {},
    });
    return key;
  };

  const sorted = [...notes].sort((a, b) => a.path.localeCompare(b.path));
  for (const n of sorted) {
    const key = noteKeys.get(n.path) ?? newKey('page');
    const raw = await read(n.path);
    const { data, body, unparsed } = splitFrontmatter(raw);
    const title = stripExtension(baseName(n.path));
    const isFolderNote =
      noteKeyByStem.get(`${dirName(n.path)}/${baseName(dirName(n.path))}`) === key;
    // A folder note is the home of its folder, so its parent is the folder's parent.
    const directory = isFolderNote ? dirName(dirName(n.path)) : dirName(n.path);
    plan.pages.push({
      key,
      parentKey: ensureFolder(directory),
      title,
      kind: 'page',
      sourcePath: n.path,
      markdown: body,
      properties: data,
    });
    addLookup(plan, key, title, n.path, null);
    const aliases = data.aliases ?? data.alias;
    for (const alias of Array.isArray(aliases) ? aliases : aliases ? [aliases] : []) {
      addTitle(plan, alias, key);
    }
    if (unparsed.length > 0) {
      plan.warnings.push({
        message: importMessages.unreadProperties(title, unparsed.join(', ')),
        path: n.path,
      });
    }
  }
  void noteDirs;

  for (const f of relativeFiles) {
    const ext = extensionOf(f.path);
    if (ext === 'md') continue;
    if (ext === 'canvas' || ext === 'base') {
      plan.unmapped.push(
        `${f.path}: Obsidian ${ext === 'canvas' ? 'canvases' : 'bases'} are not imported.`,
      );
      continue;
    }
    plan.attachments.push({
      path: f.path,
      name: baseName(f.path),
      size: f.size,
      isImage: isImagePath(f.path),
    });
  }
  return plan;
}

// Resolving links

/**
 * Finds the page a link or wikilink points at: by path relative to the page, by Notion id, or
 * by title. For titles that more than one page has, the one nearest the linking page wins.
 */
export function resolvePageKey(
  plan: ImportPlan,
  fromPath: string,
  target: string,
  kind: 'link' | 'wikilink',
): string | null {
  const wanted = safeDecode(target).split('#')[0]?.trim() ?? '';
  if (wanted === '') return null;
  const { byPath, byNotionId, byTitle } = plan.lookup;
  if (kind === 'link') {
    const direct = byPath[joinPath(dirName(fromPath), wanted).toLowerCase()];
    if (direct) return direct;
    const id = /([0-9a-f]{32})(?:\.md)?$/i.exec(wanted.replace(/-/g, ''))?.[1];
    if (id && byNotionId[id.toLowerCase()]) return byNotionId[id.toLowerCase()] ?? null;
    const name = stripExtension(baseName(wanted));
    const { title } = splitNotionName(name);
    const matches = byTitle[title.toLowerCase()];
    return matches?.length === 1 ? (matches[0] ?? null) : null;
  }
  // Wikilinks: [[Folder/Note]] or [[Note]], matched by title, nearest first.
  const stem = stripExtension(wanted);
  const byFullPath = byPath[`${stem}.md`.toLowerCase()];
  if (byFullPath) return byFullPath;
  const title = baseName(stem).toLowerCase();
  const candidates = byTitle[title];
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0] ?? null;
  const here = dirName(fromPath);
  const pathOf = (key: string) => Object.entries(byPath).find(([, k]) => k === key)?.[0] ?? '';
  const distance = (key: string) => {
    const other = dirName(pathOf(key));
    let shared = 0;
    const a = here.toLowerCase().split('/');
    const b = other.split('/');
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared += 1;
    return a.length - shared + (b.length - shared);
  };
  return [...candidates].sort((x, y) => distance(x) - distance(y))[0] ?? null;
}

/** Finds the attachment a Markdown reference points at, by path or by file name. */
export function resolveAttachment(
  plan: ImportPlan,
  fromPath: string,
  target: string,
): PlanAttachment | null {
  const wanted = safeDecode(target).split('#')[0]?.split('|')[0]?.trim() ?? '';
  if (wanted === '') return null;
  const lower = (p: string) => p.toLowerCase();
  const relative = lower(joinPath(dirName(fromPath), wanted));
  const rooted = lower(joinPath('', wanted));
  const byPath = plan.attachments.find(
    (a) => lower(a.path) === relative || lower(a.path) === rooted,
  );
  if (byPath) return byPath;
  const name = lower(baseName(wanted));
  return plan.attachments.find((a) => lower(a.name) === name) ?? null;
}

/** An import source held in memory: for tests, and for exports that were already unpacked. */
export function memoryImportSource(contents: Record<string, string | Uint8Array>): ImportSource {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytesOf = (value: string | Uint8Array) =>
    typeof value === 'string' ? encoder.encode(value) : value;
  return {
    files: Object.entries(contents).map(([path, value]) => ({ path, size: bytesOf(value).length })),
    async readText(path) {
      const value = contents[path];
      if (value === undefined) throw new Error(`No such file in the export: ${path}`);
      return typeof value === 'string' ? value : decoder.decode(value);
    },
    async readBytes(path) {
      const value = contents[path];
      if (value === undefined) throw new Error(`No such file in the export: ${path}`);
      return bytesOf(value);
    },
  };
}

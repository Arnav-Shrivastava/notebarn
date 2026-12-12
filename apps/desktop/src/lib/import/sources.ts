// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type ImportSource, memoryImportSource } from '@notebarn/core';
import { unzipSync } from 'fflate';
import { t } from '../i18n';

const MAX_NESTED_ZIPS = 2;

/** Everything in a zip, with the contents of zips inside it merged in (Notion splits big exports). */
function unpack(bytes: Uint8Array, depth: number, into: Record<string, Uint8Array>): void {
  const entries = unzipSync(bytes);
  for (const [path, data] of Object.entries(entries)) {
    if (path.endsWith('/')) continue; // a folder entry
    if (/\.zip$/i.test(path) && depth < MAX_NESTED_ZIPS) {
      unpack(data, depth + 1, into);
    } else {
      into[path.split('\\').join('/')] = data;
    }
  }
}

/** Opens a zip archive (a Notion export). Reads it into memory, so very large archives are slow. */
export async function sourceFromZip(file: File): Promise<ImportSource> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contents: Record<string, Uint8Array> = {};
  try {
    unpack(bytes, 0, contents);
  } catch {
    throw new Error(t('sources.that_file_could_not_be_opened'));
  }
  return memoryImportSource(contents);
}

/** Opens a folder chosen with a directory picker (an Obsidian vault). Files are read as needed. */
export function sourceFromFolder(files: File[]): ImportSource {
  const byPath = new Map<string, File>();
  for (const file of files) {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    byPath.set(path.split('\\').join('/'), file);
  }
  const need = (path: string): File => {
    const file = byPath.get(path);
    if (!file) throw new Error(t('sources.no_such_file_in_the_folder', { path }));
    return file;
  };
  return {
    files: [...byPath.entries()].map(([path, file]) => ({ path, size: file.size })),
    readText: (path) => need(path).text(),
    readBytes: async (path) => new Uint8Array(await need(path).arrayBuffer()),
  };
}

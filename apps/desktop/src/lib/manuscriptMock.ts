// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The browser stand-in for manuscript settings and export. The app writes the files in Rust; this
 * keeps the settings in memory and reports what an export would hold, so the panel can be used and
 * tested in a browser. No file is written.
 */
import type { DocNode, ExportOutcome, ExportRequest, ManuscriptSettings } from '@notebarn/core';
import { citedIds } from './manuscriptDocument';

const EXTENSION = { docx: 'docx', pdf: 'pdf', markdown: 'md' } as const;

export function createManuscriptMock() {
  const settings = new Map<string, ManuscriptSettings>();
  const exports: ExportRequest[] = [];
  // Browser tests read what the panel asked for.
  if (typeof window !== 'undefined') {
    (
      window as unknown as { __notebarn_manuscript_mock: ExportRequest[] }
    ).__notebarn_manuscript_mock = exports;
  }

  return {
    get: (pageId: string): ManuscriptSettings | null => settings.get(pageId) ?? null,
    save(pageId: string, manuscript: ManuscriptSettings): void {
      settings.set(pageId, structuredClone(manuscript));
    },
    export(request: ExportRequest, inLibrary: (id: string) => boolean): ExportOutcome {
      exports.push(structuredClone(request));
      const cited = request.sections.flatMap((s) => citedIds(s.doc as DocNode));
      const found = new Set(cited.filter(inLibrary));
      const missing = cited.length - cited.filter(inLibrary).length;
      return {
        path: `Downloads/${request.title || 'Manuscript'}.${EXTENSION[request.kind]}`,
        citations: cited.length,
        references: found.size,
        pages: 0,
        warnings:
          missing > 0
            ? [
                'A cited reference is no longer in your library. It is marked in the text and left out of the bibliography.',
              ]
            : [],
      };
    },
  };
}

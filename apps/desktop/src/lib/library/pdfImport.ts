// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Checks for a PDF chosen in the add dialog. The library runs the same checks when it stores the
// file (src-tauri/src/db/pdf_import.rs); these let the dialog answer before reading a large file.

/** The largest PDF the library takes. */
import { t } from '../i18n';
export const MAX_PDF_BYTES = 100 * 1024 * 1024;

const PDF_MARKER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const PDF_MARKER_WINDOW = 1024;

export interface ImportPdfInput {
  workspaceId: string;
  /** The title people typed. When empty, the file name without its extension is used. */
  title: string;
  filename: string;
  bytes: Uint8Array;
}

/** Why a file of this name and size cannot be added, or null when it can be read. */
export function checkPdfFile(file: { name: string; size: number; type: string }): string | null {
  const looksLikePdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!looksLikePdf) return t('pdfImport.this_file_is_not_a_pdf');
  if (file.size === 0) return t('pdfImport.this_file_is_empty_choose_a');
  if (file.size > MAX_PDF_BYTES) return t('pdfImport.this_pdf_is_larger_than_100');
  return null;
}

/** Why these bytes are not a PDF the library takes, or null when they are. */
export function checkPdfBytes(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return t('pdfImport.this_file_is_empty_choose_a');
  if (bytes.length > MAX_PDF_BYTES) return t('pdfImport.this_pdf_is_larger_than_100');
  const end = Math.min(bytes.length, PDF_MARKER_WINDOW) - PDF_MARKER.length;
  for (let i = 0; i <= end; i++) {
    if (PDF_MARKER.every((b, j) => bytes[i + j] === b)) return null;
  }
  return t('pdfImport.this_file_is_not_a_pdf');
}

/** The file name without its folder or extension, used as the title when none is typed. */
export function titleFromFilename(filename: string): string {
  const last = filename.split(/[\\/]/).pop()?.trim() ?? '';
  const stem = last.replace(/\.[^.]+$/, '').trim();
  return stem || t('pdfImport.untitled_pdf');
}

/** The message a failed import shows: the library's own message when it sent one. */
export function importErrorMessage(err: unknown): string {
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return t('pdfImport.the_pdf_could_not_be_added');
}

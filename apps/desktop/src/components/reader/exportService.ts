// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Annotation } from '@notebarn/core';
import { PDFDocument, rgb } from 'pdf-lib';
import { t } from '../../lib/i18n';
import { ANNOTATION_COLORS, type AnnotationColor, parsePositionData } from './types';

/**
 * Generate Markdown report from annotations
 */
export function exportAnnotationsToMarkdown(
  documentTitle: string,
  annotations: Annotation[],
): string {
  const activeAnnotations = annotations.filter((a) => !a.deletedAt);
  const sorted = [...activeAnnotations].sort(
    (a, b) => a.pageNumber - b.pageNumber || a.createdAt.localeCompare(b.createdAt),
  );

  let md = t('exportService.annotations', { documentTitle });
  md += t('exportService.exported_from_notebarn_on_annotations', {
    value: new Date().toLocaleDateString(),
    count: sorted.length,
  });

  let currentPage = -1;
  for (const a of sorted) {
    if (a.pageNumber !== currentPage) {
      currentPage = a.pageNumber;
      md += t('exportService.page', { currentPage });
    }

    const colorKey = (a.color as AnnotationColor) || 'yellow';
    const colorName = ANNOTATION_COLORS[colorKey]?.name || t('exportService.yellow');

    if (a.text) {
      md += `> "${a.text}"\n>\n> — *Page ${a.pageNumber} (${colorName} ${a.annotationType})*\n\n`;
    } else if (a.annotationType === 'area') {
      md += t('exportService.figure_area_capture_page', { pageNumber: a.pageNumber });
    } else if (a.annotationType === 'ink') {
      md += t('exportService.ink_sketch_page', { pageNumber: a.pageNumber });
    } else {
      md += t('exportService.sticky_note_page', { pageNumber: a.pageNumber });
    }

    if (a.comment) {
      md += t('exportService.note', { comment: a.comment });
    }
  }

  return md;
}

/**
 * Trigger browser file download
 */
export function triggerDownload(
  content: Uint8Array | string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const PDF_COLOR_RGB: Record<AnnotationColor, { r: number; g: number; b: number }> = {
  yellow: { r: 0.98, g: 0.8, b: 0.08 },
  green: { r: 0.13, g: 0.77, b: 0.37 },
  blue: { r: 0.23, g: 0.51, b: 0.96 },
  purple: { r: 0.66, g: 0.33, b: 0.97 },
  red: { r: 0.94, g: 0.27, b: 0.27 },
};

/**
 * Burn annotations into a copy of the PDF using pdf-lib, leaving original file untouched.
 */
export async function createBurnedPdf(
  originalPdfBytes: Uint8Array,
  annotations: Annotation[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes);
  const totalPages = pdfDoc.getPageCount();

  const activeAnnotations = annotations.filter((a) => !a.deletedAt);

  for (const a of activeAnnotations) {
    if (a.pageNumber < 1 || a.pageNumber > totalPages) continue;
    const pageIndex = a.pageNumber - 1;
    const page = pdfDoc.getPage(pageIndex);
    const { width: pageWidth, height: pageHeight } = page.getSize();

    const colorKey = (a.color as AnnotationColor) || 'yellow';
    const c = PDF_COLOR_RGB[colorKey] ?? PDF_COLOR_RGB.yellow;
    const pos = parsePositionData(a.positionData);

    // 1. Text Highlights & Underlines
    if (a.annotationType === 'highlight' || a.annotationType === 'underline') {
      const rects = pos.normalizedRects || [];
      const isUnderline = a.annotationType === 'underline';

      for (const rect of rects) {
        const x = rect.x * pageWidth;
        const width = rect.width * pageWidth;
        // In PDF coordinates, origin (0, 0) is at bottom-left
        const y = pageHeight - (rect.y + rect.height) * pageHeight;
        const height = rect.height * pageHeight;

        if (isUnderline) {
          page.drawLine({
            start: { x, y },
            end: { x: x + width, y },
            thickness: 2,
            color: rgb(c.r, c.g, c.b),
            opacity: 0.9,
          });
        } else {
          page.drawRectangle({
            x,
            y,
            width,
            height,
            color: rgb(c.r, c.g, c.b),
            opacity: 0.35,
          });
        }
      }
    }

    // 2. Area / Figure Capture
    if (a.annotationType === 'area') {
      const rect = pos.boundingRect || pos.normalizedRects?.[0];
      if (rect) {
        const x = rect.x * pageWidth;
        const width = rect.width * pageWidth;
        const y = pageHeight - (rect.y + rect.height) * pageHeight;
        const height = rect.height * pageHeight;

        page.drawRectangle({
          x,
          y,
          width,
          height,
          borderColor: rgb(c.r, c.g, c.b),
          borderWidth: 2,
          color: rgb(c.r, c.g, c.b),
          opacity: 0.12,
        });
      }
    }

    // 3. Freehand Ink
    if (a.annotationType === 'ink' && pos.strokes) {
      for (const stroke of pos.strokes) {
        for (let i = 0; i < stroke.points.length - 1; i++) {
          const pt1 = stroke.points[i];
          const pt2 = stroke.points[i + 1];
          if (!pt1 || !pt2) continue;

          page.drawLine({
            start: { x: pt1.x * pageWidth, y: pageHeight - pt1.y * pageHeight },
            end: { x: pt2.x * pageWidth, y: pageHeight - pt2.y * pageHeight },
            thickness: stroke.width || 2.5,
            color: rgb(c.r, c.g, c.b),
            opacity: 0.85,
          });
        }
      }
    }

    // 4. Sticky Notes Marker
    if (a.annotationType === 'note') {
      const pt = pos.notePosition || pos.normalizedRects?.[0] || { x: 0.1, y: 0.1 };
      const x = pt.x * pageWidth;
      const y = pageHeight - pt.y * pageHeight;

      page.drawCircle({
        x,
        y,
        size: 7,
        color: rgb(c.r, c.g, c.b),
        opacity: 0.9,
      });
    }
  }

  return await pdfDoc.save();
}

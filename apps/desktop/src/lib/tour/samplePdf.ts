// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { PDFDocument, type PDFFont, rgb, StandardFonts } from 'pdf-lib';

/** A rectangle on a page as fractions of its width and height, measured from the top left. */
export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SamplePdf {
  bytes: Uint8Array;
  /** Where the quoted sentence is on page 1, one rectangle for each line it covers. */
  quoteRects: PageRect[];
  /** The words just before and after the quote, for finding it again. */
  prefix: string;
  suffix: string;
}

export interface SamplePdfText {
  notice: string;
  heading: string;
  first: string;
  second: string;
  quote: string;
}

const PAGE = { width: 612, height: 792 };
const MARGIN = 72;
const BODY_SIZE = 13;
const LEADING = 20;

/** The standard fonts cover Western European text only; anything else becomes a question mark. */
const plain = (text: string) =>
  Array.from(text, (c) => (c.charCodeAt(0) <= 0xff ? c : '?')).join('');

interface Line {
  text: string;
  /** Where this line starts in the paragraph it came from. */
  from: number;
}

function wrap(text: string, font: PDFFont, size: number, width: number): Line[] {
  const lines: Line[] = [];
  let current = '';
  let from = 0;
  let position = 0;
  for (const word of text.split(' ')) {
    const attempt = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(attempt, size) > width) {
      lines.push({ text: current, from });
      from = position;
      current = word;
    } else {
      current = attempt;
    }
    position += word.length + 1;
  }
  if (current) lines.push({ text: current, from });
  return lines;
}

/**
 * Makes the one-page paper the tour reads. It is drawn here, so the app knows where every line
 * is and can place a highlight on a sentence exactly, without reading the page back.
 */
export async function makeSamplePdf(input: SamplePdfText): Promise<SamplePdf> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const width = PAGE.width - MARGIN * 2;
  let y = PAGE.height - MARGIN;

  const notice = wrap(plain(input.notice), italic, 10, width);
  for (const line of notice) {
    page.drawText(line.text, {
      x: MARGIN,
      y,
      size: 10,
      font: italic,
      color: rgb(0.35, 0.35, 0.35),
    });
    y -= 14;
  }
  y -= 18;
  page.drawText(plain(input.heading), { x: MARGIN, y, size: 22, font: bold, color: rgb(0, 0, 0) });
  y -= 40;

  for (const paragraph of [input.first]) {
    for (const line of wrap(plain(paragraph), body, BODY_SIZE, width)) {
      page.drawText(line.text, { x: MARGIN, y, size: BODY_SIZE, font: body, color: rgb(0, 0, 0) });
      y -= LEADING;
    }
    y -= LEADING / 2;
  }

  const second = plain(input.second);
  const quote = plain(input.quote);
  const start = second.indexOf(quote);
  const quoteRects: PageRect[] = [];
  for (const line of wrap(second, body, BODY_SIZE, width)) {
    page.drawText(line.text, { x: MARGIN, y, size: BODY_SIZE, font: body, color: rgb(0, 0, 0) });
    if (start >= 0) {
      const a = Math.max(start, line.from);
      const b = Math.min(start + quote.length, line.from + line.text.length);
      if (b > a) {
        const left = MARGIN + body.widthOfTextAtSize(line.text.slice(0, a - line.from), BODY_SIZE);
        const right = MARGIN + body.widthOfTextAtSize(line.text.slice(0, b - line.from), BODY_SIZE);
        const top = y + BODY_SIZE * 0.95;
        quoteRects.push({
          x: left / PAGE.width,
          y: (PAGE.height - top) / PAGE.height,
          width: (right - left) / PAGE.width,
          height: (BODY_SIZE * 1.25) / PAGE.height,
        });
      }
    }
    y -= LEADING;
  }

  doc.setTitle(plain(input.heading));
  return {
    bytes: await doc.save(),
    quoteRects,
    prefix: second.slice(Math.max(0, start - 32), Math.max(0, start)),
    suffix: second.slice(start + quote.length, start + quote.length + 32),
  };
}

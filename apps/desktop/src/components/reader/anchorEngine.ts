// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { NormalizedRect, TextAnchor } from './types';

export function normalizeWhitespace(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Convert DOM ClientRects of a selection Range to normalized [0, 1] rects
 * relative to the target page container.
 */
export function getNormalizedRectsFromRange(
  range: Range,
  pageContainer: HTMLElement,
): NormalizedRect[] {
  const pageBounds = pageContainer.getBoundingClientRect();
  if (pageBounds.width === 0 || pageBounds.height === 0) {
    return [];
  }

  const rawRects = Array.from(range.getClientRects());
  const clientRects = rawRects.length > 0 ? rawRects : [range.getBoundingClientRect()];

  const normalized: NormalizedRect[] = [];

  for (const rect of clientRects) {
    if (rect.width < 1 || rect.height < 1) continue;

    const x = Math.max(0, Math.min(1, (rect.left - pageBounds.left) / pageBounds.width));
    const y = Math.max(0, Math.min(1, (rect.top - pageBounds.top) / pageBounds.height));
    const width = Math.min(1 - x, rect.width / pageBounds.width);
    const height = Math.min(1 - y, rect.height / pageBounds.height);

    normalized.push({
      x: Number(x.toFixed(6)),
      y: Number(y.toFixed(6)),
      width: Number(width.toFixed(6)),
      height: Number(height.toFixed(6)),
    });
  }

  return mergeContinuousLineRects(normalized);
}

/**
 * Merge adjacent bounding boxes that share the same baseline (same Y coordinate and height)
 */
export function mergeContinuousLineRects(rects: NormalizedRect[]): NormalizedRect[] {
  if (rects.length <= 1) return rects;

  const merged: NormalizedRect[] = [];
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);

  const first = sorted[0];
  if (!first) return rects;

  let current: NormalizedRect = {
    x: first.x,
    y: first.y,
    width: first.width,
    height: first.height,
  };

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    if (!next) continue;

    const sameLine =
      Math.abs(current.y - next.y) < 0.008 && Math.abs(current.height - next.height) < 0.008;
    const adjacentOrOverlap = next.x <= current.x + current.width + 0.02;

    if (sameLine && adjacentOrOverlap) {
      const newWidth = Math.max(current.x + current.width, next.x + next.width) - current.x;
      current.width = Number(newWidth.toFixed(6));
    } else {
      merged.push(current);
      current = {
        x: next.x,
        y: next.y,
        width: next.width,
        height: next.height,
      };
    }
  }
  merged.push(current);
  return merged;
}

/**
 * Extract full text stream and character mapping from a container's text nodes.
 * Accurately inserts word delimiters between absolutely positioned PDF.js spans and line breaks.
 */
export function extractTextStream(container: HTMLElement): {
  fullText: string;
  charMap: Array<{ node: Text; offset: number }>;
} {
  let fullText = '';
  const charMap: Array<{ node: Text; offset: number }> = [];

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_ALL);
  let currentNode = walker.nextNode();

  while (currentNode) {
    if (currentNode.nodeType === Node.TEXT_NODE) {
      const textNode = currentNode as Text;
      const nodeText = textNode.nodeValue || '';
      for (let i = 0; i < nodeText.length; i++) {
        charMap.push({ node: textNode, offset: i });
      }
      fullText += nodeText;

      // When exiting a text node inside an absolutely positioned SPAN,
      // append a space delimiter so adjacent spans across lines or columns don't fuse.
      if (textNode.parentElement && textNode.parentElement.tagName === 'SPAN') {
        fullText += ' ';
        charMap.push({ node: textNode, offset: nodeText.length });
      }
    } else if (currentNode.nodeName === 'BR') {
      if (charMap.length > 0) {
        fullText += ' ';
        const lastEntry = charMap[charMap.length - 1];
        if (lastEntry) {
          charMap.push({ node: lastEntry.node, offset: lastEntry.offset });
        }
      }
    }
    currentNode = walker.nextNode();
  }

  return { fullText, charMap };
}

/**
 * Extract structured text string from a DOM Range, inserting spaces between disparate spans.
 */
function extractRangeText(range: Range): string {
  const nativeStr = normalizeWhitespace(range.toString());

  const common = range.commonAncestorContainer;
  const root = common.nodeType === Node.TEXT_NODE ? common.parentElement || common : common;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let node = walker.nextNode();
  let inRange = false;

  while (node) {
    if (node === range.startContainer) inRange = true;
    if (inRange) {
      const text = node.nodeValue || '';
      const s = node === range.startContainer ? range.startOffset : 0;
      const e = node === range.endContainer ? range.endOffset : text.length;
      const slice = text.slice(s, e);
      if (slice.trim()) {
        parts.push(slice.trim());
      }
      if (node === range.endContainer) break;
    }
    node = walker.nextNode();
  }

  const structuredStr = parts.join(' ');
  return structuredStr.length >= nativeStr.length ? structuredStr : nativeStr;
}

/**
 * Create a W3C Web Annotation TextAnchor (exact, prefix, suffix) from a Range.
 */
export function createTextAnchor(range: Range, pageContainer: HTMLElement): TextAnchor {
  const exact = extractRangeText(range);
  const { fullText } = extractTextStream(pageContainer);

  const cleanFullText = fullText.replace(/\s+/g, ' ');
  const cleanExact = exact;

  let bestIndex = -1;

  const searchIdx = 0;
  while (searchIdx < cleanFullText.length) {
    const foundIdx = cleanFullText.toLowerCase().indexOf(cleanExact.toLowerCase(), searchIdx);
    if (foundIdx === -1) break;
    bestIndex = foundIdx;
    break;
  }

  if (bestIndex === -1) {
    return {
      exact,
      prefix: '',
      suffix: '',
    };
  }

  const prefixStart = Math.max(0, bestIndex - 32);
  const prefix = cleanFullText.slice(prefixStart, bestIndex);

  const suffixEnd = Math.min(cleanFullText.length, bestIndex + cleanExact.length + 32);
  const suffix = cleanFullText.slice(bestIndex + cleanExact.length, suffixEnd);

  return {
    exact,
    prefix: prefix.trim(),
    suffix: suffix.trim(),
  };
}

/**
 * Re-anchor a TextAnchor within a page container by searching text content with prefix/suffix context,
 * constructing a DOM Range, and deriving normalized rects.
 */
export function reanchorTarget(
  target: {
    textAnchor: TextAnchor;
    normalizedRects?: NormalizedRect[];
  },
  pageContainer: HTMLElement,
): NormalizedRect[] {
  const { fullText, charMap } = extractTextStream(pageContainer);
  const cleanFullText = fullText.replace(/\s+/g, ' ');
  const cleanExact = target.textAnchor.exact.replace(/\s+/g, ' ').trim();

  if (!cleanExact || charMap.length === 0) {
    return target.normalizedRects || [];
  }

  // Find candidate matches for exact text
  const candidates: number[] = [];
  let pos = 0;
  while (pos < cleanFullText.length) {
    const found = cleanFullText.toLowerCase().indexOf(cleanExact.toLowerCase(), pos);
    if (found === -1) break;
    candidates.push(found);
    pos = found + 1;
  }

  if (candidates.length === 0) {
    // Fallback to fuzzy match or existing normalized rects
    return target.normalizedRects || [];
  }

  const firstCandidate = candidates[0];
  if (firstCandidate === undefined) {
    return target.normalizedRects || [];
  }
  let bestPos = firstCandidate;

  if (candidates.length > 1) {
    let maxScore = -1;
    for (const cand of candidates) {
      let score = 0;
      if (target.textAnchor.prefix) {
        const prefixWindow = cleanFullText.slice(Math.max(0, cand - 40), cand).trim();
        if (prefixWindow.toLowerCase().includes(target.textAnchor.prefix.toLowerCase())) {
          score += 10;
        }
      }
      if (target.textAnchor.suffix) {
        const suffixWindow = cleanFullText
          .slice(cand + cleanExact.length, cand + cleanExact.length + 40)
          .trim();
        if (suffixWindow.toLowerCase().includes(target.textAnchor.suffix.toLowerCase())) {
          score += 10;
        }
      }
      if (score > maxScore) {
        maxScore = score;
        bestPos = cand;
      }
    }
  }

  let startCharIdx = 0;
  let cleanCount = 0;
  for (let i = 0; i < fullText.length; i++) {
    if (cleanCount === bestPos) {
      startCharIdx = i;
      break;
    }
    const ch = fullText[i] ?? '';
    const prevCh = i > 0 ? (fullText[i - 1] ?? '') : '';
    if (/\s/.test(ch)) {
      if (i === 0 || !/\s/.test(prevCh)) {
        cleanCount++;
      }
    } else {
      cleanCount++;
    }
  }

  let endCharIdx = startCharIdx;
  let matchedCount = 0;
  for (let i = startCharIdx; i < fullText.length; i++) {
    const ch = fullText[i] ?? '';
    const prevCh = i > 0 ? (fullText[i - 1] ?? '') : '';
    if (/\s/.test(ch)) {
      if (!/\s/.test(prevCh)) {
        matchedCount++;
      }
    } else {
      matchedCount++;
    }
    if (matchedCount >= cleanExact.length) {
      endCharIdx = i + 1;
      break;
    }
  }

  const startEntry = charMap[Math.min(startCharIdx, Math.max(0, charMap.length - 1))];
  const endEntry = charMap[Math.min(endCharIdx, Math.max(0, charMap.length - 1))];

  if (startEntry && endEntry) {
    try {
      const range = document.createRange();
      range.setStart(startEntry.node, Math.min(startEntry.offset, startEntry.node.length));
      range.setEnd(endEntry.node, Math.min(endEntry.offset, endEntry.node.length));

      const rects = getNormalizedRectsFromRange(range, pageContainer);
      if (rects.length > 0) {
        return rects;
      }
    } catch (err) {
      console.warn('Failed to build DOM range for re-anchoring:', err);
    }
  }

  return target.normalizedRects || [];
}

export function getCombinedBoundingBox(rects: NormalizedRect[]): NormalizedRect {
  const first = rects[0];
  if (!first) return { x: 0, y: 0, width: 0, height: 0 };

  let minX = first.x;
  let minY = first.y;
  let maxX = first.x + first.width;
  let maxY = first.y + first.height;

  for (let i = 1; i < rects.length; i++) {
    const r = rects[i];
    if (!r) continue;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

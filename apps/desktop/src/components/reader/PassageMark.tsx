// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { t } from '../../lib/i18n';
import { extractTextStream, getNormalizedRectsFromRange } from './anchorEngine';
import type { NormalizedRect } from './types';

/** How much of a passage is looked for first, then less when the page's text differs a little. */
const PROBE_LENGTHS = [400, 120, 60, 30];

/** Lower-case text with every run of spaces as one, and where each kept character came from. */
function squash(text: string): { text: string; origin: number[] } {
  let squashed = '';
  const origin: number[] = [];
  let lastWasSpace = true;
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (/\s/.test(char)) {
      if (lastWasSpace) continue;
      squashed += ' ';
      origin.push(i);
      lastWasSpace = true;
    } else {
      squashed += char.toLowerCase();
      origin.push(i);
      lastWasSpace = false;
    }
  }
  return { text: squashed.trimEnd(), origin };
}

/**
 * Where a passage sits on a page, as rectangles of the page. The page's words come from its text
 * layer; the passage is looked for whole, then by its opening words, because the layer's spacing
 * rarely matches the stored text exactly.
 */
export function findPassageRects(
  layer: HTMLElement,
  page: HTMLElement,
  passage: string,
): NormalizedRect[] {
  const { fullText, charMap } = extractTextStream(layer);
  const haystack = squash(fullText);
  const wanted = squash(passage).text;
  if (!wanted) return [];
  for (const length of PROBE_LENGTHS) {
    const probe = wanted.slice(0, Math.min(length, wanted.length));
    if (probe.length < 12 && probe.length < wanted.length) continue;
    const at = haystack.text.indexOf(probe);
    if (at === -1) continue;
    const last = Math.min(at + wanted.length, haystack.text.length) - 1;
    const startOrigin = haystack.origin[at];
    const endOrigin = haystack.origin[last];
    const start = startOrigin === undefined ? undefined : charMap[startOrigin];
    const end = endOrigin === undefined ? undefined : charMap[endOrigin];
    if (!start || !end) continue;
    try {
      const range = document.createRange();
      range.setStart(start.node, Math.min(start.offset, start.node.length));
      range.setEnd(end.node, Math.min(end.offset + 1, end.node.length));
      const rects = getNormalizedRectsFromRange(range, page);
      if (rects.length > 0) return rects;
    } catch {
      // The words moved while the page was drawing; try a shorter probe.
    }
  }
  return [];
}

/**
 * Marks the passage an answer pointed to, on the page the reader opened at. It waits for the page's
 * text to be drawn, then outlines and tints the words (the outline, so the mark never depends on
 * colour alone) and scrolls them into view.
 */
export const PassageMark: React.FC<{ quote: string }> = ({ quote }) => {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const [rects, setRects] = React.useState<NormalizedRect[]>([]);

  React.useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let tries = 0;
    const look = () => {
      const page = hostRef.current?.parentElement;
      const layer = page?.querySelector<HTMLElement>('.textLayer');
      if (page && layer?.querySelector('span')) {
        const found = findPassageRects(layer, page, quote);
        if (found.length > 0) {
          if (!cancelled) setRects(found);
          return;
        }
      }
      tries += 1;
      // The text is drawn a moment after the page appears.
      if (tries < 40 && !cancelled) timer = window.setTimeout(look, 150);
    };
    look();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [quote]);

  React.useEffect(() => {
    if (rects.length > 0) {
      hostRef.current?.firstElementChild?.scrollIntoView?.({ block: 'center' });
    }
  }, [rects]);

  return (
    <div
      ref={hostRef}
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: 25 }}
      role="note"
      aria-label={t('chat.reader_mark')}
      data-testid="passage-mark"
      data-found={rects.length > 0 ? 'true' : 'false'}
    >
      {rects.map((rect) => (
        <div
          key={`${rect.x}-${rect.y}-${rect.width}`}
          aria-hidden="true"
          className="absolute rounded-xs"
          style={{
            left: `${rect.x * 100}%`,
            top: `${rect.y * 100}%`,
            width: `${rect.width * 100}%`,
            height: `${rect.height * 100}%`,
            background: 'rgba(255, 214, 0, 0.35)',
            outline: '2px solid var(--accent)',
          }}
        />
      ))}
    </div>
  );
};
